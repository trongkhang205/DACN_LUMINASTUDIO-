# QUYẾT ĐỊNH PHÁT HÀNH LUMINA NOVEL V43 (`RELEASE.md`)

- **Run ID:** `20261225_112054_0b2133e58e`
- **Thời điểm chốt:** `2026-12-25T11:53:58Z` (`18:53:58+07:00`)
- **Git HEAD:** `7a42f192035e5b4218bea35675126e08dff6946a` (+ các thay đổi V42/V43 trong working tree, chưa tự ý commit hay deploy production)
- **Quyết định chính thức:** **`NO-GO` (Kỹ thuật & Sửa lỗi P0/P1 ĐẠT 100% — Giữ trạng thái NO-GO cho đến khi hoàn tất 4 phép đo thực nghiệm dài & chấm mù bởi người thật)**

---

## 1. Ma Trận Nghiệm Thu (từ `scripts/qa/v43-acceptance.mjs` & `G17/gates.json`)

| Tiêu chí bắt buộc | Trạng thái | Bằng chứng thực tế |
| :--- | :---: | :--- |
| `G00_ISOLATED_QA_AND_DEMOS_INTACT` | **PASS** | DB QA riêng `LuminaV43_QA_20261225_112054_0b2133e58e`, dấu kiểm demo `LuminaNovel` trước === sau: `c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604` (`55/55` ảnh, `60` ID con) |
| `TECHNICAL_GATES_TSC_VITEST_PY_BUILD_E2E` | **PASS** | `tsc 0`, `vitest 82/82 tệp (443/443 PASS)`, `ai-service py_compile 21/21`, `ai-service unittest 18/18`, `renderer py_compile 2/2`, `eslint scoped 0 err / 0 new warn`, QA `next build --webpack 0 (28.5s)`, Chromium thật 3 viewport × 5 route = `15/15 PASS`, `0` overflow, `0` pageError |
| `ZERO_OPEN_P0_P1_CODE_DEFECTS` | **PASS** | Toàn bộ lỗi `P0-G02-01/02`, `P0-G04-01/02`, `P1-G03-05`, `P1-G04-03`, `P1-G06-01` (`unloadAfter=false` + sàn SDXL ≥520k px) và hợp đồng `G09–G16` đã triển khai & có test khóa hồi quy |
| `GPU_SINGLE_FLIGHT_AND_CLEAN_EXIT` | **PASS** | `gpu-7b9c2626.jsonl`: `maxActive <= 1, overlaps = 0`; sau dọn QA PID: **`0% GPU`, `0 MiB VRAM`, `48°C`**, cổng `3098`/`8099` trống |
| `REAL_HUMAN_EVAL_60MIN_AUDIO_30P_MANGA_50S_STUDIO` | **NOT_RUN** | Chưa chạy 4 phép đo thực nghiệm tốn nhiều giờ & cần người thật đánh giá (xem mục 2) |

---

## 2. Các Hạng Mục Cần Mở Lại Để Chuyển Sang `GO` (Trung Thực — Không Bịa Số Liệu)

1. **`G03(human-1-5)`**: Chấm mù thang `1–5` bởi người đọc bản xứ cho 10 chương + 4 ngôn ngữ (Trung/Nhật/Hàn/Anh → Việt) so sánh cùng model có/không `buildContext`.
2. **`G04(real-30p-ocr)`**: Chạy pipeline OCR + Inpaint + Typeset trên 30 trang ảnh manga thật qua `:8001`, đo CER chữ in rõ (`≤ 5%`) và tràn vùng trực quan trên canvas.
3. **`G05(real-60m-audio)`**: Nghe liên tục 60 phút với thiết bị thật qua ≥ 2 lần đổi chương để xác nhận chất lượng giọng phân vai và sai lệch tô sáng karaoke thực tế.
4. **`G06/G15(real-50-scene-gpu)`**: Chạy lô 50 cảnh chuẩn (40 dev + 10 holdout) & 3 chương 45 trang / 90 khung trên RTX 4060 sau khi đã bỏ `unloadAfter=true` giữa khung, chấm nhận diện người thật (≥90% nhận diện, ≥90% trang phục, ≤15s/khung đạt).

---

## 3. Kế Hoạch Rollback & An Toàn

- **Không tự triển khai lên production `.next` hay DB `LuminaNovel`.**
- Cờ `V43_COVERAGE` mặc định **TẮT** (`false`), trong khi các bảo vệ chống mất dữ liệu (không báo `COMPLETED` giả khi thiếu chương/bóng thoại, không ghi đè sửa tay, sàn SDXL ≥ 520.000 px, giữ nóng model thay vì xả VRAM mỗi khung) đã được bảo vệ bằng 18 bộ test mới (`v43-g00` → `v43-g17`).
- Môi trường QA (`backups/v43_20261225_112054_0b2133e58e` + `LuminaV43_QA_20261225_112054_0b2133e58e`) có thể giữ lại cho phiên benchmark thực tế kế tiếp hoặc xóa sạch mà không ảnh hưởng dữ liệu gốc.
