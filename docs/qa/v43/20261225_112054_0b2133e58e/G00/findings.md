# G00 Findings — Cô lập QA và chốt đường cơ sở

- **Run ID:** `20261225_112054_0b2133e58e`
- **Ngày giờ:** `2026-12-25T11:31:19Z` (`18:31:19+07:00`)

## F-G00-01 — `817374c0-1f13-4e81-a0aa-8a0b5030c7c0` nằm ở DB QA V40 cũ, không có trong DB `LuminaNovel`
- **Mức độ:** Thông tin / Baseline
- **Tệp / Hàm:** `scripts/qa/v43-context.mjs` (`PROTECTED_DEMO_IDS`, `snapshotProtectedDemos`)
- **Quan sát:** Truy vấn chỉ đọc `SELECT id, title FROM StudioProject` trên `LuminaNovel` tìm thấy `11` bộ truyện, gồm 2 demo vĩnh viễn (`348ce9d3-e705-4555-ae68-16de7b09b625`, `77913623-5454-4f11-a7e6-a581d3ba68a6`) và bản V42 (`069c6237-49fe-4ffc-9f78-62f8489b195e`). ID `817374c0-1f13-4e81-a0aa-8a0b5030c7c0` (*Chuyến tàu lúc 0 giờ 17*) chỉ tồn tại trong DB QA V40 (`LuminaV39_QA_20261224_110512_7a2ef187da`).
- **Kết luận:** Giữ nguyên cả 4 ID trong `PROTECTED_DEMO_IDS` để chặn mọi thao tác ghi; `snapshotProtectedDemos` bắt buộc 2 demo vĩnh viễn + ghi nhận `069c6237-...` (tổng 55/55 file upload toàn vẹn, 60 ID con được khóa).

## F-G00-02 — Cảnh báo `pip check` trên `ai-service/venv`
- **Mức độ:** P2 (Thông tin môi trường)
- **Quan sát:** `pip check` báo `kokoro-onnx 0.6.1`, `piper-tts 1.8.0`, `rapidocr-onnxruntime 1.4.4` tìm tên gói `onnxruntime`, trong khi máy cài `onnxruntime-gpu 1.24.4` (`TensorrtExecutionProvider`, `CUDAExecutionProvider`, `CPUExecutionProvider`).
- **Phép thử bác bỏ lỗi runtime:** `unittest discover -s ai-service/tests` đạt `18/18 OK` và AI QA `:8099` khởi động `/health` trả HTTP `200`.
- **Kết luận:** Không phải lỗi runtime; tuyệt đối không cài đè `onnxruntime` CPU.

## F-G00-03 — Baseline ESLint có sẵn 81 cảnh báo (0 lỗi)
- **Mức độ:** P2 (Baseline có sẵn)
- **Quan sát:** `npm run lint` trong workspace QA trả `exit=0`, `0 errors, 81 warnings` (chủ yếu `@next/next/no-img-element`, `react-hooks/exhaustive-deps`, và 1 `unused-vars` trong view sẵn có).
- **Kết luận:** Ghi làm mốc chuẩn; mọi thay đổi V43 không được làm tăng số lỗi hoặc cảnh báo mới.

## F-G00-04 — Kết quả toàn bộ cổng baseline G00
- `tsc --noEmit`: `exit=0` (`7.40s`)
- `vitest run`: `exit=0`, `65/65` tệp, `391/391 PASS` (`12.96s`)
- `py_compile` (`ai-service` 21 tệp + `comic_renderer` 2 tệp): `exit=0`
- `unittest` (`ai-service/tests`): `exit=0`, `18/18 OK` (`7.17s`)
- `eslint`: `exit=0` (`0 errors`, `81 warnings`, `29.29s`)
- `next build --webpack` (bản sao QA `.next` riêng): `exit=0` (`63.27s`)
- `git diff --check`: `exit=0`
- Live QA Web `:3098` + AI `:8099` + Chromium thật: `exit=0` (`18.92s`), phục vụ đúng marker `V43_QA_MARKER_20261225_112054_0b2133e58e` (QA=1, `LuminaNovel`=0), 5 route Desktop + 1 route Mobile 390px đều HTTP 200, 0 overflow, 0 `pageerror`.
- Dấu kiểm 3 tác phẩm bảo vệ trên `LuminaNovel` trước === sau: `c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604`.
- GPU sau dọn PID QA (`6200`, `16660`): `0%`, `253 MiB / 8188 MiB` (chỉ có `brave.exe` của người dùng), `50°C`.
