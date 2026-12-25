# QUYẾT ĐỊNH PHÁT HÀNH — LUMINA NOVEL V43.1 (Lượt Sửa Hậu Kiểm `REVIEW-20261225-2215`)

- **Run ID mới (không ghi đè 2 run cũ):** `20261225_154000_f431b003d1` (giữ nguyên `20261225_123000_a431b001e9` và `20261225_143000_f431b002c8`)
- **Ngày giờ chốt:** `2026-12-25T23:31:00+07:00`
- **Source Hash (`v43-inventory.mjs`):** `76b5638eb337a6d87f49e5e0b8fcf5efe7d930fccbcba850a1319902a9caa420` (`503` tệp)
- **Quyết định tự động từ `finalizeRunEvidence` → `evaluateAcceptanceFromRun`:** **`NO-GO`**
- **Bằng chứng JSON:** `docs/qa/v43_1/20261225_154000_f431b003d1/R18/acceptance.json`

## 1. Bảng Cổng Kiểm Chứng Vật Lý (Run 3)

| Tiêu chí | Trạng thái | Bằng chứng thực tế trên đĩa |
| :--- | :---: | :--- |
| `TECHNICAL_GATES` | **PASS** | `tsc=0`, `vitest=0` (`86/86` tệp, **`475/475 PASS`**, 15.9s), `eslint=0` trên toàn bộ tệp sửa, `py_compile ai-service=0`, `py_compile comic_renderer=0`, `py_unittest=0` (`18/18 PASS`), `git diff --check=0`, isolated QA Webpack `next build=0`, `R17 Chromium=18/18 PASS` (`0 PageError`, `0 HTTP 5xx`, `maxOverflowPx=0`) |
| `PROTECTED_DEMOS_INTEGRITY` | **PASS** | `demo-snapshot-before.json` (`70a90bee...`) === `demo-snapshot-after.json` (`70a90bee...`), `3/4` dự án trong `LuminaNovel` bất biến + xác minh chỉ đọc `817374c0-1f13-4e81-a0aa-8a0b5030c7c0` nguyên vẹn tại `LuminaV39_QA_20261224_110512_7a2ef187da` |
| `ZERO_OPEN_P0_P1` | **PASS** | `defects.json` ghi nhận `0` P0 mở, `0` P1 mở (`V43_1-P1-004` đã mở, tái hiện live 500, sửa và đóng với bằng chứng kiểm chứng đầy đủ); `5` P2 còn mở trung thực |
| `GPU_SINGLE_FLIGHT` | **FAIL (do 1 sự kiện lỗi trước khi nối port)** | `gpu-events.jsonl` ghi nhận hoạt động đa dịch vụ (`renderer`, `ollama`, `ai_service_tts`) với **`0` chồng lấn (`maxActive=1`), `0 OOM`**, GPU sau dọn `0% / 198 MiB / 48°C`; bộ kiểm tra giữ nguyên vết lỗi `forge_an` lần đầu (trước khi gán `COMIC_RENDERER_WORKERS=:8092`) không xóa sửa log |
| `REAL_AI_PRODUCT_EVALUATION` | **BLOCKED / NOT_RUN** | Còn 5 hạng mục thực nghiệm dài / corpus ngoài / chấm người thật chưa đủ điều kiện `GO` |

## 2. Năm Lý Do Giữ `NO-GO` Trung Thực

1. **Chấm người thật (`PENDING_HUMAN_REVIEW`):** Phiếu chấm mù `R06/blind-grading-sheet.md` (tách riêng `blind-key.json`), mẫu nghe `R10` và bảng duyệt ảnh `R14_R15/visual-audit-table.md` chưa có người thật điền điểm.
2. **Corpus Manga bản quyền thật (`R08`):** Chỉ có `1/30` trang bản quyền hợp lệ (`1/10 JA` Wikipe-tan CC-BY-SA, thiếu `9 JA + 10 ZH + 10 KO`).
3. **Soak Audio liên tục 60 phút (`R10`):** Đã xác minh phát thật Kokoro-VI 24kHz qua Chromium chuyển 2 chương + seek + đổi giọng + `409` + 2 nam 1 nữ không luân phiên; lượt chạy liên tục đủ 60 phút đồng hồ chưa thực hiện (tuyệt đối không giả lập).
4. **Dịch thuật luồng sản phẩm (`R06`) & 50 cảnh GPU (`R15`):** Trên 14 mẫu qua API dịch thật, 11/14 chương đạt `98,4%` thuật ngữ (`0` rò CJK/Hangul) nhưng 3/14 chương (`Ch.1`, `Ch.7`, `Ch.103 ko`) bị validator nội bộ chặn (`77,5%` chung); ở `R15` đã đạt cổng nhanh C5 (`6/6` Hard Probes + `4/4` Trio) nhưng lô đủ 50 cảnh kèm 10 holdout mới chưa chạy lại.
5. **Quy mô đầy đủ 3 chương ~45 trang / 90 khung (`R16`):** Đã hoàn thành trọn vẹn **Chương 1 thật** (`4` trang ghép Sharp có bóng thoại, `8` khung GPU mới duy nhất, 2-PID worker dừng/khôi phục, hoàn tác chuẩn hóa `deepStrictEqual`, trình đọc ngoại tuyến `docs/qa/v43_1/20261225_154000_f431b003d1/viewer/index.html`); quy mô mở rộng 3 chương ~45 trang / 90 khung chưa chạy.
