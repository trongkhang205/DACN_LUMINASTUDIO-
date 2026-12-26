import base64
import io
import time
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np
from typing import Dict, Any, List, Optional

from detector import detect_bubbles, _load_cv_image
from manga_onnx_detector import is_credit_or_qr_page, is_promo_page_by_text
from sorter import sort_reading_order
from ocr import extract_text_from_bubbles
from translator import translate_bubbles_context, translate_batch_contact_sheet
from inpainter import inpaint_bubbles
from typesetter import typeset_image


class MangaLocalizationPipeline:
    """
    Quy trình Bản địa hóa Truyện Tranh Song Song V11 Studio-Grade ONNX (RTX 4060 DirectML + 95-99%):
    0. Credit / QR Code Fast-Skip (~15ms): phát hiện trang donate/QR -> giữ nguyên trang gốc sạch đẹp!
    1. Dual-ONNX Semantic Detector (`comic-text-detector` GPU ~88ms + `detector_int8` RT-DETR):
       bắt 95-99% chữ (kể cả font nghiêng & screentone) + khung bóng thoại thật + pixel-exact seg mask!
    2. CHẠY SONG SONG CÙNG LÚC:
       - Thread A: Set-of-Mark Cloud Vision Translator (Gemini 2.5 Flash-Lite -> OpenAI -> Groq -> Lazy RapidOCR + NMT)
       - Thread B: Hybrid Neural Inpainter (bóng phẳng 5ms + RTX 4060 LaMa-Manga ONNX ~69ms cho nền screentone!)
    3. Zero-Tofu Multi-Script Typesetter (~5ms, 0% ô vuông ☒, 0% đè chữ/lệch mặt!).
    """

    def __init__(self, mode: str = "manga", quality_mode: str = "fast"):
        self.mode = mode
        self.quality_mode = quality_mode

    def process_page(
        self,
        image_input,
        source_lang: str = "ja",
        target_lang: str = "vi",
        manual_bubbles: Optional[List[Dict[str, Any]]] = None,
        glossary: Optional[List[Dict[str, Any]]] = None,
        prev_context: Optional[str] = None,
        text_style: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        timings: Dict[str, int] = {}

        # 0. Kiểm tra nhanh trang Credit / Donate có mã QR (~15ms) -> giữ nguyên trang gốc sắc nét!
        if not manual_bubbles:
            cv_probe = _load_cv_image(image_input)
            if cv_probe is not None:
                is_credit, skip_reason = is_credit_or_qr_page(cv_probe)
                if is_credit:
                    ok_enc, enc_buf = cv2.imencode(".jpg", cv_probe, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
                    raw_b64 = base64.b64encode(enc_buf).decode("utf-8") if ok_enc else ""
                    timings["total_ms"] = int((time.perf_counter() - t0) * 1000)
                    return {
                        "status": "SUCCESS",
                        "mode": self.mode,
                        "quality_mode": self.quality_mode,
                        "skipped_reason": skip_reason,
                        "bubbles": [],
                        "timings": timings,
                        "final_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                        "inpainted_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                    }

        # 1. Phát hiện chữ (Dual-ONNX V11 GPU -> fallback RapidOCR -> Vision)
        s1 = time.perf_counter()
        if manual_bubbles and len(manual_bubbles) > 0:
            bubbles = manual_bubbles
        else:
            bubbles = detect_bubbles(image_input, source_lang=source_lang, quality_mode=self.quality_mode)
        timings["detect_ms"] = int((time.perf_counter() - s1) * 1000)

        # 2. Sắp xếp thứ tự đọc & đánh lại ID khớp 1-1 với nhãn Set-of-Mark (#1 == bubble_1)
        sorted_bubbles = sort_reading_order(bubbles, mode=self.mode)
        for idx, b in enumerate(sorted_bubbles, 1):
            b["id"] = f"bubble_{idx}"
            b["readingOrder"] = idx

        # 3. Hybrid OCR: chỉ bỏ qua với bubble từ V11-ONNX khi có sẵn Gemini Vision (Set-of-Mark đọc + dịch 1 lượt);
        # nếu chạy offline (AI_LOCAL_ONLY=1) hoặc hết key Gemini -> BẮT BUỘC chạy RapidOCR cục bộ để Ollama có chữ gốc mà dịch!
        s3 = time.perf_counter()
        from key_router import get_rotated_gemini_pairs, is_local_only_mode
        can_use_vision_som = (not is_local_only_mode()) and bool(get_rotated_gemini_pairs())
        all_v11 = bool(sorted_bubbles) and all(str(b.get("detector", "")).startswith("v11-onnx:") for b in sorted_bubbles)
        ocr_bubbles = sorted_bubbles if (all_v11 and can_use_vision_som) else extract_text_from_bubbles(image_input, sorted_bubbles, lang=source_lang)
        timings["ocr_ms"] = int((time.perf_counter() - s3) * 1000)

        # 4 & 5. CHẠY SONG SONG: Dịch ngữ cảnh (Cloud API) + Xóa chữ Inpaint (GPU RTX 4060 LaMa-Manga ONNX)
        s45 = time.perf_counter()
        trans_input = [{k: v for k, v in b.items() if not k.startswith("_")} for b in ocr_bubbles]
        inpaint_input = [dict(b) for b in ocr_bubbles]

        def _do_translate():
            ts = time.perf_counter()
            out = translate_bubbles_context(
                trans_input,
                source_lang=source_lang,
                target_lang=target_lang,
                glossary=glossary,
                prev_context=prev_context,
                quality_mode=self.quality_mode,
                image_input=image_input,
            )
            return out, int((time.perf_counter() - ts) * 1000)

        def _do_inpaint():
            ti = time.perf_counter()
            out_img = inpaint_bubbles(image_input, inpaint_input, quality_mode=self.quality_mode)
            return out_img, int((time.perf_counter() - ti) * 1000)

        with ThreadPoolExecutor(max_workers=2) as pool:
            f_trans = pool.submit(_do_translate)
            f_inpaint = pool.submit(_do_inpaint)
            translated_list, t_trans_ms = f_trans.result()
            inpainted_cv, t_inpaint_ms = f_inpaint.result()

        timings["translate_ms"] = t_trans_ms
        timings["inpaint_ms"] = t_inpaint_ms
        timings["parallel_stage_ms"] = int((time.perf_counter() - s45) * 1000)

        # Hợp nhất tọa độ đã cân giữa + bgColor + inBubble + bubbleBox từ Inpaint với bản dịch từ Translator
        # Nếu ô nào được Gemini xác nhận là SFX rỗng (`_isSfxEmpty=True`) -> khôi phục nét vẽ gốc, KHÔNG chừa vết trắng!
        cv_orig_restore = _load_cv_image(image_input)
        trans_by_id = {b["id"]: b for b in translated_list}
        merged_bubbles: List[Dict[str, Any]] = []
        for ib in inpaint_input:
            tb = trans_by_id.get(ib["id"], {})
            if tb.get("originalText"):
                ib["originalText"] = tb["originalText"]
            ib["translatedText"] = tb.get("translatedText", ib.get("originalText", ""))
            if tb.get("provider"):
                ib["provider"] = tb["provider"]
            is_sfx_empty = bool(tb.get("_isSfxEmpty")) or (
                not (ib.get("translatedText") or "").strip() and not ib.get("bubbleBox") and ib.get("inBubble") is False
            )
            ib.pop("polygons", None)
            ib.pop("_segCrop", None)
            ib.pop("_segOrigin", None)
            ib.pop("_isSfxEmpty", None)
            if is_sfx_empty:
                if cv_orig_restore is not None and inpainted_cv is not None:
                    h_o, w_o = cv_orig_restore.shape[:2]
                    rx1 = max(0, int(ib["x"]) - 8)
                    ry1 = max(0, int(ib["y"]) - 8)
                    rx2 = min(w_o, int(ib["x"]) + int(ib["width"]) + 8)
                    ry2 = min(h_o, int(ib["y"]) + int(ib["height"]) + 8)
                    if rx2 > rx1 and ry2 > ry1:
                        inpainted_cv[ry1:ry2, rx1:rx2] = cv_orig_restore[ry1:ry2, rx1:rx2]
                continue
            merged_bubbles.append(ib)

        # Nếu toàn trang là trang Promo Facebook / Donate dạng văn bản (không có QR, vd Ảnh 2 `www.fb.com/m1zuchi`) -> giữ nguyên trang gốc sắc nét!
        if not manual_bubbles:
            is_promo, promo_reason = is_promo_page_by_text(merged_bubbles)
            if is_promo:
                cv_orig = _load_cv_image(image_input)
                ok_enc, enc_buf = cv2.imencode(".jpg", cv_orig, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
                raw_b64 = base64.b64encode(enc_buf).decode("utf-8") if ok_enc else ""
                timings["total_ms"] = int((time.perf_counter() - t0) * 1000)
                return {
                    "status": "SUCCESS",
                    "mode": self.mode,
                    "quality_mode": self.quality_mode,
                    "skipped_reason": promo_reason,
                    "bubbles": [],
                    "timings": timings,
                    "final_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                    "inpainted_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                }

        # 6. Chèn chữ đa ngôn ngữ (trong bong bóng & ngoài bong bóng có viền stroke + tùy chỉnh người dùng)
        s6 = time.perf_counter()
        final_pil = typeset_image(inpainted_cv, merged_bubbles, target_lang=target_lang, text_style=text_style)
        timings["typeset_ms"] = int((time.perf_counter() - s6) * 1000)
        timings["total_ms"] = int((time.perf_counter() - t0) * 1000)

        buffered = io.BytesIO()
        final_pil.save(buffered, format="JPEG", quality=92)
        final_b64 = base64.b64encode(buffered.getvalue()).decode("utf-8")

        is_success, buffer = cv2.imencode(".jpg", inpainted_cv)
        inpainted_b64 = base64.b64encode(buffer).decode("utf-8") if is_success else ""

        return {
            "status": "SUCCESS",
            "mode": self.mode,
            "quality_mode": self.quality_mode,
            "bubbles": merged_bubbles,
            "timings": timings,
            "final_image_base64": f"data:image/jpeg;base64,{final_b64}",
            "inpainted_image_base64": f"data:image/jpeg;base64,{inpainted_b64}",
        }

    def process_batch(
        self,
        images: List[Any],
        source_lang: str = "auto",
        target_lang: str = "vi",
        glossary: Optional[List[Dict[str, Any]]] = None,
        prev_context: Optional[str] = None,
        text_style: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        V12 Contact-Sheet Batch Pipeline (4 trang / 1 lượt Gemini Vision):
        - Chạy Detection cho cả lô (CTD GPU || RT-DETR CPU).
        - CHẠY SONG SONG:
          * Thread A: 1 lượt Gemini Contact-Sheet 2x2 dịch liền mạch cả 4 trang theo đúng ngữ cảnh!
          * Thread B: Inpaint cả 4 trang bằng RTX 4060 LaMa Fixed-Bucket (~60ms/crop)!
        - Tự bỏ qua trang Credit/QR & trang Promo Facebook dạng văn bản.
        """
        t0 = time.perf_counter()
        n = len(images)
        results: List[Optional[Dict[str, Any]]] = [None] * n
        active_pages: List[Dict[str, Any]] = []

        # Bước 0 & 1: Kiểm tra Credit/QR & Detect song song cả lô trên CPU 32 luồng + GPU RTX 4060 (an toàn tuyệt đối qua GPU_DML_LOCK!)
        s_det = time.perf_counter()

        def _analyze_slot(idx: int, raw_img: Any):
            cv_img = _load_cv_image(raw_img)
            if cv_img is None:
                return idx, "error", {"status": "ERROR", "bubbles": [], "final_image_base64": "", "inpainted_image_base64": ""}

            is_credit, skip_reason = is_credit_or_qr_page(cv_img)
            if is_credit:
                ok_enc, enc_buf = cv2.imencode(".jpg", cv_img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
                raw_b64 = base64.b64encode(enc_buf).decode("utf-8") if ok_enc else ""
                return idx, "done", {
                    "status": "SUCCESS",
                    "skipped_reason": skip_reason,
                    "bubbles": [],
                    "final_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                    "inpainted_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                }

            try:
                bubbles = detect_bubbles(cv_img, source_lang=source_lang, quality_mode=self.quality_mode)
            except Exception:
                # A failed page is retriable. Never cache it as a confirmed silent page.
                return idx, "error", {"status": "ERROR", "error_code": "OCR_FAILED", "bubbles": []}
            sorted_b = sort_reading_order(bubbles, mode=self.mode)
            for bi, b in enumerate(sorted_b, 1):
                b["id"] = f"bubble_{bi}"
                b["readingOrder"] = bi

            if not sorted_b:
                ok_enc, enc_buf = cv2.imencode(".jpg", cv_img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
                raw_b64 = base64.b64encode(enc_buf).decode("utf-8") if ok_enc else ""
                return idx, "done", {
                    "status": "SUCCESS",
                    "skipped_reason": "no_dialogue",
                    "bubbles": [],
                    "final_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                    "inpainted_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                }

            return idx, "active", {
                "slot": idx,
                "img_cv": cv_img,
                "trans_bubbles": [{k: v for k, v in b.items() if not k.startswith("_")} for b in sorted_b],
                "inpaint_bubbles": [dict(b) for b in sorted_b],
            }

        if n > 1:
            with ThreadPoolExecutor(max_workers=min(6, n)) as det_pool:
                analyzed = list(det_pool.map(lambda pair: _analyze_slot(pair[0], pair[1]), enumerate(images)))
        else:
            analyzed = [_analyze_slot(0, images[0])] if n == 1 else []

        # Giữ nguyên chính xác thứ tự trang gốc (0..n-1) để Contact-Sheet giữ 100% mạch ngữ cảnh liên trang!
        analyzed.sort(key=lambda item: item[0])
        for idx, kind, payload in analyzed:
            if kind == "active":
                active_pages.append(payload)
            else:
                results[idx] = payload
        detect_ms = int((time.perf_counter() - s_det) * 1000)

        # Bước 2 & 3 SONG SONG: Contact-Sheet Vision Batch Translation || RTX 4060 Fixed-Bucket Inpainting
        s_par = time.perf_counter()
        if active_pages:
            def _do_batch_translate():
                ts = time.perf_counter()
                payload = [{"img_cv": p["img_cv"], "bubbles": p["trans_bubbles"]} for p in active_pages]
                translate_batch_contact_sheet(
                    payload,
                    source_lang=source_lang,
                    target_lang=target_lang,
                    glossary=glossary,
                    prev_context=prev_context,
                    quality_mode=self.quality_mode,
                )
                return int((time.perf_counter() - ts) * 1000)

            def _do_batch_inpaint():
                ti = time.perf_counter()
                # [V19-MangaSpeed] Chạy song song bước phân tích/tô bóng đơn sắc trên CPU nhiều luồng
                # (LaMa GPU vẫn tự đồng bộ an toàn tuyệt đối qua LAMA_GPU_LOCK bên trong)
                if len(active_pages) > 1:
                    with ThreadPoolExecutor(max_workers=min(4, len(active_pages))) as inp_pool:
                        out_imgs = list(
                            inp_pool.map(
                                lambda p: inpaint_bubbles(p["img_cv"], p["inpaint_bubbles"], quality_mode=self.quality_mode),
                                active_pages,
                            )
                        )
                else:
                    out_imgs = [
                        inpaint_bubbles(p["img_cv"], p["inpaint_bubbles"], quality_mode=self.quality_mode)
                        for p in active_pages
                    ]
                return out_imgs, int((time.perf_counter() - ti) * 1000)

            with ThreadPoolExecutor(max_workers=2) as pool:
                f_tr = pool.submit(_do_batch_translate)
                f_in = pool.submit(_do_batch_inpaint)
                trans_ms = f_tr.result()
                inpainted_list, inpaint_ms = f_in.result()

            # Bước 4: Hợp nhất + Lọc trang Promo FB dạng chữ + Typeset Zero-Tofu & nén JPEG song song trên CPU!
            def _finalize_slot(pair):
                p, inp_cv = pair
                slot = p["slot"]
                tr_by_id = {b["id"]: b for b in p["trans_bubbles"]}
                merged: List[Dict[str, Any]] = []
                orig_img = p["img_cv"]
                h_o, w_o = orig_img.shape[:2]
                sfx_to_restore: List[Dict[str, Any]] = []
                for ib in p["inpaint_bubbles"]:
                    tb = tr_by_id.get(ib["id"], {})
                    if tb.get("originalText"):
                        ib["originalText"] = tb["originalText"]
                    ib["translatedText"] = tb.get("translatedText", ib.get("originalText", ""))
                    if tb.get("provider"):
                        ib["provider"] = tb["provider"]
                    is_sfx_empty = bool(tb.get("_isSfxEmpty")) or (
                        not (ib.get("translatedText") or "").strip() and not ib.get("bubbleBox") and ib.get("inBubble") is False
                    )
                    ib.pop("polygons", None)
                    ib.pop("_segCrop", None)
                    ib.pop("_segOrigin", None)
                    ib.pop("_isSfxEmpty", None)
                    if is_sfx_empty:
                        sfx_to_restore.append(ib)
                        continue
                    merged.append(ib)

                # Khôi phục pixel ảnh gốc cho các ô SFX/watermark bị bỏ qua, NHƯNG bảo vệ tuyệt đối vùng của các bóng đã dịch!
                if sfx_to_restore:
                    protected_mask = np.zeros((h_o, w_o), dtype=np.uint8)
                    for mb in merged:
                        mx1 = max(0, int(mb["x"]) - 2)
                        my1 = max(0, int(mb["y"]) - 2)
                        mx2 = min(w_o, int(mb["x"]) + int(mb["width"]) + 2)
                        my2 = min(h_o, int(mb["y"]) + int(mb["height"]) + 2)
                        if mx2 > mx1 and my2 > my1:
                            protected_mask[my1:my2, mx1:mx2] = 255
                    for sb in sfx_to_restore:
                        rx1 = max(0, int(sb["x"]) - 10)
                        ry1 = max(0, int(sb["y"]) - 10)
                        rx2 = min(w_o, int(sb["x"]) + int(sb["width"]) + 10)
                        ry2 = min(h_o, int(sb["y"]) + int(sb["height"]) + 10)
                        if rx2 > rx1 and ry2 > ry1:
                            can_restore = protected_mask[ry1:ry2, rx1:rx2] == 0
                            inp_cv[ry1:ry2, rx1:rx2][can_restore] = orig_img[ry1:ry2, rx1:rx2][can_restore]

                is_promo, promo_reason = is_promo_page_by_text(merged)
                if is_promo:
                    ok_enc, enc_buf = cv2.imencode(".jpg", p["img_cv"], [int(cv2.IMWRITE_JPEG_QUALITY), 92])
                    raw_b64 = base64.b64encode(enc_buf).decode("utf-8") if ok_enc else ""
                    return slot, {
                        "status": "SUCCESS",
                        "skipped_reason": promo_reason,
                        "bubbles": [],
                        "final_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                        "inpainted_image_base64": f"data:image/jpeg;base64,{raw_b64}" if raw_b64 else "",
                    }

                final_pil = typeset_image(inp_cv, merged, target_lang=target_lang, text_style=text_style)
                buf = io.BytesIO()
                final_pil.save(buf, format="JPEG", quality=92)
                final_b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
                ok_in, in_buf = cv2.imencode(".jpg", inp_cv, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
                inp_b64 = base64.b64encode(in_buf).decode("utf-8") if ok_in else ""

                return slot, {
                    "status": "SUCCESS",
                    "bubbles": merged,
                    "final_image_base64": f"data:image/jpeg;base64,{final_b64}",
                    "inpainted_image_base64": f"data:image/jpeg;base64,{inp_b64}",
                }

            pairs = list(zip(active_pages, inpainted_list))
            if len(pairs) > 1:
                with ThreadPoolExecutor(max_workers=min(6, len(pairs))) as fin_pool:
                    for slot, res_obj in fin_pool.map(_finalize_slot, pairs):
                        results[slot] = res_obj
            elif pairs:
                slot, res_obj = _finalize_slot(pairs[0])
                results[slot] = res_obj
        else:
            trans_ms = 0
            inpaint_ms = 0

        total_ms = int((time.perf_counter() - t0) * 1000)
        return {
            "status": "SUCCESS",
            "pages": results,
            "timings": {
                "detect_ms": detect_ms,
                "translate_ms": trans_ms,
                "inpaint_ms": inpaint_ms,
                "parallel_stage_ms": int((time.perf_counter() - s_par) * 1000),
                "total_ms": total_ms,
            },
        }
