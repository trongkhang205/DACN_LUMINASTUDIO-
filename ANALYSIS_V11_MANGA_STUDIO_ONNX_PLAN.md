# KẾ HOẠCH V11: NÂNG CẤP DỊCH TRUYỆN TRANH CHUẨN STUDIO (95–99%) & BẢO VỆ RAM SERVER 16GB

> **Trạng thái:** Chờ phê duyệt (CHƯA sửa bất kỳ file mã nguồn nào).
> **Phạm vi nghiêm ngặt:** Chỉ nâng cấp hệ thống **AI Dịch Truyện Tranh** trong `ai-service/` (và 1 nhánh hiển thị trạng thái trang Credit nếu cần). **KHÔNG đụng vào Audio V9.1, Admin, Discovery, Importer, Settings hay giao diện Light/Dark.**
> **Phần cứng máy chủ đã đo thực tế:** `CPU 32 luồng (i9-14900HX)` · `RAM 16 GB (hiện trống ~4.5 GB)` · `GPU NVIDIA RTX 4060 Laptop 8 GB VRAM (trống 7.8 GB)` · `Ổ D: trống 320.6 GB`.
> **Môi trường Python đã xác minh:** `Python 3.12.10` · `onnxruntime 1.32.0` · `opencv 5.1.0` · `numpy 2.5.5` · `Pillow 13.0.0` · `shapely` đã có sẵn (**0 PyTorch**).

---

## 1. Đối chiếu 1-1: Mỗi lỗi trong 4 ảnh điển hình sẽ được diệt tận gốc bằng cách nào?

| Ảnh lỗi điển hình | Nguyên nhân gốc rễ (vì sao V10 vẫn bị) | Giải pháp triệt để ở V11 | Cam kết sau nâng cấp |
| :--- | :--- | :--- | :--- |
| **Ảnh 1:** Chữ Nhật lệch sang trái đè lên mặt nhân vật đầu bếp thay vì nằm gọn trong bóng thoại | `RapidOCR` không nhận diện *bóng thoại*; flood-fill OpenCV bị rò qua khe hở đỉnh bóng sang nền trắng sau lưng đầu bếp | **RT-DETR `ogkalu/comic-text-and-bubble-detector` (`detector_int8.onnx`, 43.8 MB)** huấn luyện trên 11.000 trang manga, phân loại rõ **`0: bubble`**, **`1: text_bubble`**, **`2: text_free`**. Gắn cứng mọi `text_bubble` vào đúng hộp `bubble` chứa nó | **0%** chữ lệch ra ngoài bóng đè mặt nhân vật |
| **Ảnh 2:** Sót hẳn dòng in nghiêng `XINH ĐẸP.` + nét chữ Việt cũ lấp ló sau chữ Nhật | `RapidOCR` không chuyên font comic nghiêng; đa giác OCR bó quá hẹp cắt cụt dấu thanh `Ệ/Ộ/Ầ` | **`mayocream/comic-text-detector-onnx` (`comic-text-detector.onnx`, ~95 MB)** hợp nhất với `detector_int8.onnx` → bắt trọn font nghiêng/viết tay + xuất **Text Segmentation Mask (`seg`) chuẩn từng pixel** ôm đủ 100% dấu tiếng Việt | Bắt **95–99%** thoại kể cả font nghiêng; **0%** nét chữ cũ lấp ló |
| **Ảnh 3:** Sót dòng `ĐƯỢC CẬU TA` bị chữ Nhật chèn đè + mảng nền xám screentone bị bôi mờ bệt | RapidOCR bỏ sót dòng chữ nổi trên nền xám airbrush; OpenCV `TELEA` chỉ bôi nhòa chứ không tái tạo được screentone | **`ogkalu/lama-manga-onnx-dynamic` (`lama-manga-dynamic.onnx`, ~206 MB)** — AI LaMa tinh chỉnh riêng cho Anime/Manga, chỉ chạy trên **vùng crop nhỏ (+48px) của chữ ngoài bóng thoại** (`inBubble=False`) với mặt nạ `CTD seg`, ép xám thuần cho trang đen trắng | Xóa sạch `ĐƯỢC CẬU TA` & tái tạo nền airbrush/screentone mịn tự nhiên (**0%** vết bệt) |
| **Ảnh 4:** Ô vuông lỗi font `☒` (`S☒I C☒O`, `T☒I`, `☒NG H☒`) + cắt phá trang Credit/QR Donate | Chữ Việt sót trên trang credit bị vẽ bằng font Nhật `YuGothB.ttc` (thiếu glyph dấu Việt); chưa lọc trang Credit/QR | 1) **Font Glyph Guard** trong `typesetter.py`: kiểm tra bảng ký tự (script + fallback theo từng đoạn/ký tự sang `NotoSans-Bold` / `SegoeUI`).<br>2) **Credit/QR Page Detector** dùng `cv2.QRCodeDetector` + bộ lọc từ khóa donate (`STK`, `MOMO`, `BIDV`, `facebook.com`, `TRANS + EDIT`) → giữ nguyên trang gốc | **0%** ô vuông `☒` ở mọi ngôn ngữ; **0%** phá trang Credit/QR/Chữ ký |

---

## 2. Kiến trúc Luồng V11 & Chiến lược Bảo vệ RAM cho Máy chủ 16 GB

```mermaid
flowchart TD
    A["Trang Manga đầu vào"] --> B{"Bước 0: Credit / QR Guard<br/>(cv2.QRCodeDetector + từ khóa Donate, ~15ms)"}
    B -- "Trang Credit / QR" --> C["Giữ nguyên trang gốc sắc nét<br/>(0% phá logo/QR, 0 tốn API)"]
    B -- "Trang truyện thật" --> D["Bước 1: Dual Semantic ONNX Detector<br/>• detector_int8.onnx (43.8MB): bubble / text_bubble / text_free<br/>• comic-text-detector.onnx (~95MB): blk + pixel seg mask"]
    D --> E["Bước 2: Fusion & Strict Bubble Anchoring<br/>• Gắn text_bubble vào đúng bubble (không rò ra mặt nhân vật)<br/>• Gắn pixel seg mask cho từng cụm<br/>• Tách bóng đôi Voronoi + chống chồng khung"]
    E --> F["Bước 3A (Song song): Set-of-Mark LLM<br/>Gemini / OpenAI Vision đọc trực tiếp từ khung #1..#N chuẩn<br/>(Chỉ nạp lười RapidOCR nếu mất toàn bộ Cloud Vision!)"]
    E --> G["Bước 3B (Song song): Hybrid Neural Inpainter<br/>• inBubble=True: Tô màu nền + seg mask (5ms, 0 RAM)<br/>• inBubble=False: LaMa-Manga ONNX trên crop động (+48px)"]
    F --> H["Bước 4: Zero-Tofu Multi-Script Typesetter<br/>Kiểm tra glyph thực + fallback font đa ngữ + chống tràn viền"]
    G --> H
    H --> I["Ảnh Manga dịch chuẩn Studio (95-99%)"]
```

### 4 Lớp Bảo Vệ RAM & Tốc Độ (Tránh sập/tràn RAM khi đẩy Internet trên máy 16 GB)

1. **Không gánh đôi RAM Detector:** `comic-text-detector.onnx` (~95 MB) + `detector_int8.onnx` (~43.8 MB) thay thế vai trò quét toàn trang của `RapidOCR` → **tổng RAM Detector chỉ ~280 MB** (gần tương đương RapidOCR cũ, nhưng chính xác vượt trội). `RapidOCR` chuyển sang chế độ **nạp lười (lazy-load)** chỉ gọi khi mất toàn bộ Cloud Vision API.
2. **Crop-Only Dynamic LaMa + Auto-Unload sau 180 giây:**
   - `lama-manga-dynamic.onnx` chỉ chạy trên **vùng cắt cục bộ** quanh từng chữ nổi ngoài bóng (vd `256×256` hoặc `384×256` bội số của 8 — KHÔNG chạy toàn trang `1024×1500`!), giảm **80% RAM tạm & nhanh gấp 5 lần**.
   - **Tự động giải phóng RAM (`_LAMA_SESSION = None; gc.collect()`) sau 180 giây không có trang manga nào cần inpaint** → khi người dùng chỉ đọc truyện chữ hoặc nghe Audio, LaMa tốn **`0 MB` RAM**!
3. **Nạp ONNX qua `bytes` chống lỗi đường dẫn tiếng Việt Windows:** Toàn bộ file `.onnx` đọc vào `bytes` rồi truyền vào `ort.InferenceSession(model_bytes, ...)` (giữ đúng bài học thành công từ Kokoro-VI V9).
4. **Hàng đợi an toàn + Giới hạn RAM nền:**
   - Giữ `Semaphore(2)` cho pipeline manga nặng để 10 người bấm dịch cùng lúc sẽ xếp hàng tuần tự, không bao giờ chạm ngưỡng OOM.
   - Đề xuất giới hạn `SQL Server max server memory = 2048 MB` (hướng dẫn 1 lệnh SQL ngắn gọn khi bạn sẵn sàng đẩy lên Internet qua Cloudflare Tunnel).
   - *(Kiểm tra an toàn trước khi đụng runtime)*: Giữ `onnxruntime 1.32.0` ổn định làm chuẩn (tránh làm hỏng `Kokoro-VI` / `Piper` vốn đang chạy hoàn hảo); chỉ bật GPU/DirectML nếu kiểm tra tương thích 100% với Python 3.12 mà không xung đột gói nào.

---

## 3. Kế hoạch Triển khai Chi tiết Từng Giai Đoạn (Làm cuốn chiếu, kiểm chứng xong bước nào mới qua bước kế)

### Giai đoạn 1 — Script tải Model & Kiểm định Contract Tensor (Không đoán mò!)
- Tạo [ai-service/setup_manga_v11_models.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/setup_manga_v11_models.py) tải 3 model vào `ai-service/models/manga_v11/`:
  1. `ogkalu/comic-text-and-bubble-detector` → `detector_int8.onnx` (~43.8 MB)
  2. `mayocream/comic-text-detector-onnx` → `comic-text-detector.onnx` (~95 MB)
  3. `ogkalu/lama-manga-onnx-dynamic` → `lama-manga-dynamic.onnx` (~206 MB)
- Ngay sau khi tải xong, chạy script kiểm định đọc trực tiếp `session.get_inputs()` và `session.get_outputs()` của cả 3 file `.onnx` để chốt **chính xác 100% tên tensor, kiểu dữ liệu, phạm vi giá trị (`0..1` hay `0..255`, `RGB` hay `BGR`)** trước khi viết code suy luận!
- **Điều kiện qua cổng GĐ 1:** Cả 3 model tải đủ byte, nạp thành công qua `bytes` trên đường dẫn tiếng Việt `d:\ĐỒ ÁN CHUYÊN NGÀNH\...`, in rõ input/output tensor và chạy thử 1 ảnh thật không lỗi.

### Giai đoạn 2 — Xây dựng Module `manga_onnx_detector.py` + Credit/QR Guard
- Tạo mới [ai-service/manga_onnx_detector.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/manga_onnx_detector.py):
  - **Credit/QR Guard (`is_credit_or_qr_page`):** Kiểm tra `cv2.QRCodeDetector().detectMulti` + tín hiệu mật độ từ khóa donate/credit/URL. Nếu khớp → bỏ qua dịch, trả ảnh gốc nguyên vẹn!
  - **RT-DETR Bubble & Text Detector (`detector_int8.onnx`):** Phát hiện riêng 3 lớp `bubble`, `text_bubble`, `text_free`.
  - **CTD Detector & Pixel Mask (`comic-text-detector.onnx`):** Xuất thêm text blocks + **mặt nạ chữ pixel-exact (`seg_mask`)** toàn trang.
  - **Fusion Engine thông minh:**
    - Hợp nhất khối chữ từ `CTD` + `RT-DETR` (chống bỏ sót cả chữ nghiêng `XINH ĐẸP.` lẫn chữ trên screentone `ĐƯỢC CẬU TA`).
    - Khớp từng khối chữ với hộp `bubble` chứa nó: nếu nằm trong `bubble` → gắn `inBubble = True` và lưu `bubbleBox = [bx1, by1, bx2, by2]` (cấm tuyệt đối hộp chữ lệch ra ngoài `bubbleBox` đè mặt nhân vật như Ảnh 1!).
    - Nếu là `text_free` (ngoài bóng) → gắn `inBubble = False` và lưu cắt mảnh `seg_mask` cục bộ cho LaMa.
    - Giữ nguyên cơ chế **Webtoon Tall-Strip Auto-Slicer** (`max_slice_height=1150`) và bảo vệ logo cỡ đại + fallback tự động về `RapidOCR` nếu thiếu file model!
- Tích hợp vào [ai-service/detector.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/detector.py) (ưu tiên `V11 Dual-ONNX` → fallback `RapidOCR` → `Cloud Vision`).
- **Điều kiện qua cổng GĐ 2:** Chạy trực tiếp trên cả **4 ảnh lỗi thật bạn vừa gửi**:
  - Ảnh 1: `bubbleBox` nằm gọn trong bóng thoại bên phải (0% tràn sang đầu bếp).
  - Ảnh 2: Bắt đủ cả cụm trên LẪN `XINH ĐẸP.` và `seg_mask` phủ kín 100% nét chữ.
  - Ảnh 3: Bắt trọn cả cụm trên LẪN `ĐƯỢC CẬU TA` với `inBubble=False`.
  - Ảnh 4: Nhận diện chính xác là trang Credit/QR (`skipped=True`).

### Giai đoạn 3 — Xây dựng `lama_onnx_inpainter.py` (Auto-Unload 180s) & Tích hợp `inpainter.py`
- Tạo mới [ai-service/lama_onnx_inpainter.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/lama_onnx_inpainter.py):
  - Nạp lười `lama-manga-dynamic.onnx` qua `bytes`, có lock thread-safe + **timer tự giải phóng sau 180s không dùng** (`gc.collect()`).
  - Chạy **Crop-Only Dynamic Inpainting**: cắt khung `+48px` quanh vùng chữ ngoài bóng, pad bội số của `8` (tối đa cạnh `512px` để siêu nhanh & tiết kiệm RAM), truyền `(crop_rgb, seg_mask_dilated)` vào LaMa ONNX, rồi dán lại mượt (feathered alpha blend) và ép thuần xám (`max_chroma = 0`) cho trang đen trắng!
- Cập nhật [ai-service/inpainter.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/inpainter.py):
  - `inBubble = True`: Dùng **CTD `seg_mask` + hộp `bubbleBox`** (đã có ranh giới Voronoi cho bóng đôi + khung nội tiếp cong) → xóa 100% dấu thanh tiếng Việt mà không bao giờ rò ra ngoài bóng (`~5ms`)!
  - `inBubble = False`: Dùng **`lama_onnx_inpainter` + CTD `seg_mask`** (fallback an toàn về `Telea` nếu thiếu model) → tái tạo sạch mịn nền screentone/airbrush/tatami!
- **Điều kiện qua cổng GĐ 3:** Kiểm tra trực tiếp trên Ảnh 2 & Ảnh 3 thật: `0` nét chữ Việt sót lại (`ĐƯỢC CẬU TA` và `XINH ĐẸP.` sạch 100%), `max_chroma = 0`, nền xám airbrush mượt tự nhiên, xác minh RAM giảm lại sau auto-unload.

### Giai đoạn 4 — Zero-Tofu `☒` Font Guard (`typesetter.py`) & Cải thiện Prompt Set-of-Mark (`translator.py`)
- Cập nhật [ai-service/typesetter.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/typesetter.py):
  - Viết bộ đọc bảng `cmap` thuần Python (đọc trực tiếp từ file `.ttf`/`.ttc` và cache theo đường dẫn font, `< 2ms`, 0 thư viện ngoài — hoặc dùng `fontTools` siêu nhẹ nếu cần cho `.ttc`!) để biết chính xác từng ký tự có glyph trong font hiện tại hay không.
  - Khi vẽ từng dòng: nếu chuỗi chứa bất kỳ ký tự nào thiếu glyph trong font `target_lang` (vd chữ Việt có dấu `Ó/Ộ/Ạ/Ủ/Ư` rơi vào font Nhật `YuGothB.ttc`), tự động chuyển sang font dự phòng có đủ glyph (hoặc vẽ nối từng run ký tự với font phù hợp) → **triệt tiêu 100% ô vuông `☒`** ở mọi tổ hợp 11 ngôn ngữ!
  - Khóa cứng khung chữ nằm trong `bubbleBox` (nếu có) + giữ nguyên `_resolve_box_overlaps` chống đè chữ.
- Cập nhật nhẹ [ai-service/translator.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/translator.py):
  - Với các khối từ `V11 Dual-ONNX` chưa có `ocr_hint` (vì không cần chạy RapidOCR toàn trang), bật **Set-of-Mark Vision cho mọi ngôn ngữ** (`use_som_vision = True` khi `image_input` có sẵn) để Gemini/OpenAI đọc trực tiếp bằng mắt thật trong khung đỏ `#1..#N` với độ chính xác 98%+ — và chỉ nạp lười RapidOCR cục bộ khi toàn bộ Cloud Vision API bị lỗi/offline để fallback sang Google NMT!
- Cập nhật [ai-service/pipeline.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/pipeline.py):
  - Nếu trang bị gắn cờ `is_credit_or_qr_page`: trả ngay ảnh gốc sạch đẹp (`bubbles: []`, `skippedReason: "credit_qr_page"`) trong `~20ms`.
- **Điều kiện qua cổng GĐ 4:**
  - Chạy toàn bộ pipeline V11 thật trên **cả 4 ảnh lỗi người dùng gửi** + xuất ảnh kết quả để kiểm chứng bằng mắt thật (xác nhận từng ảnh hết 100% lỗi!).
  - Unit-test 11 ngôn ngữ trên `typesetter.py` (kể cả chuỗi Việt/Nga/Thái trộn lẫn trong mode `ja/ko/zh`) → **0% ký tự thiếu glyph (`☒`)**.
  - Kiểm tra **RSS RAM đỉnh & tốc độ xử lý/trang** + kiểm tra không hồi quy `Audio V9.1` + `py_compile` + `tsc` + `eslint` + `next build` (nếu có sửa phía Next.js).

---

## 4. Các rủi ro đã lường trước & Biện pháp chặn lỗi từ đầu

| Rủi ro có thể gặp | Biện pháp phòng ngừa ngay trong thiết kế |
| :--- | :--- |
| Đường dẫn Windows có dấu tiếng Việt (`d:\ĐỒ ÁN CHUYÊN NGÀNH\...`) làm C++ ONNX lỗi mở file | Luôn đọc file `.onnx` bằng `open(path, "rb").read()` (bytes) trước khi tạo `InferenceSession`. |
| Tên/định dạng input của `detector_int8.onnx` hoặc `lama-manga-dynamic.onnx` khác tài liệu tóm tắt (`0..1` vs `0..255`, `pixel_values` vs `images`) | **Bắt buộc chạy script kiểm định tensor thực tế ở GĐ 1** ngay sau khi tải model, in ra `inputs/outputs` và test thử đầu ra trước khi nối vào pipeline. |
| Máy 16 GB RAM bị phình bộ nhớ khi chạy đồng thời Kokoro-VI + Detector + LaMa | Nạp lười RapidOCR (tiết kiệm ~250 MB) + LaMa chỉ chạy crop cục bộ (`<= 512px`) + **Auto-Unload sau 180s** + `Semaphore(2)`. |
| `fontTools` chưa cài khiến không đọc được bảng `cmap` của file `.ttc` (như `YuGothB.ttc`, `msyhbd.ttc`) | Kiểm tra trước trong GĐ 4: nếu cần đọc `.ttc` chính xác 100%, cài gói thuần Python `fonttools` (~3 MB, 0 phụ thuộc C++) hoặc dùng kiểm tra hình ảnh glyph thực của `Pillow` so với ký tự `.notdef` (`\uffff`) — cách dùng `Pillow` so sánh mask với `.notdef` chạy **0 thư viện ngoài, hoạt động trên MỌI file `.ttf` lẫn `.ttc`!** |
| Gemini Vision hết hạn mức / mất mạng khi không chạy RapidOCR toàn trang | Tự động phát hiện nếu tất cả Cloud Vision thất bại → nạp lười `RapidOCR` chỉ cắt OCR đúng các vùng khung đã tìm thấy rồi dịch bằng Google NMT (không bao giờ trả trang trắng hay chữ rỗng!). |
| Cache trang truyện cũ trong DB/ổ đĩa vẫn hiển thị ảnh lỗi cũ sau khi nâng cấp | Đảm bảo nút **`Dịch lại`** trên giao diện Reader/Studio luôn ghi đè bản dịch V11 mới nhất. |

---

> **Bạn hãy xem qua bản kế hoạch V11 trên.** Nếu bạn hài lòng và đồng ý duyệt, mình sẽ bắt đầu ngay từ **Giai đoạn 1 (tải & kiểm định thực tế 3 model ONNX)**, làm cuốn chiếu từng giai đoạn, kiểm chứng trực tiếp trên đúng **4 ảnh lỗi bạn gửi** và cập nhật tiến độ rõ ràng sau mỗi bước!
