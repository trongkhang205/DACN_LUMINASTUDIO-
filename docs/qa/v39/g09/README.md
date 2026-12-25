# Gói 09 · Kiểm thử xuyên suốt và đo chất lượng

## Phạm vi

- **09.1 Tách bộ kiểm thử nhẹ:** Bổ sung `ai-service/tests/test_v39_pipeline.py` (4 ca không nạp model nặng: OCR rỗng/ảnh trắng, TTS normalization, khóa GPU, translator bóng rỗng) chạy trong `0,778 s`.
- **09.2 Kiểm thử chấp nhận 3 vai trò (`scripts/qa/v39-acceptance.mjs`):** Chạy 3 ngữ cảnh Chromium độc lập (Tác giả, Người đọc, Quản trị viên QA): kiểm tra trạng thái rỗng, tạo dự án, chặn xuất bản nháp rỗng HTTP `422 NO_PUBLISHABLE_CHAPTERS`, duyệt `/`, `/showcase`, `/ranking`, `/search`, `/admin`, xác minh `/api/health` trả `capabilities` boolean, `0 PageError`, `0 HTTP 5xx` nội bộ.
- **09.3 & 09.4 Bộ số liệu đối chứng & đo tải (`scripts/qa/v39-load.mjs` + `docs/qa/v39/metrics.md`):** Đo 1 / 5 / 10 người đọc đồng thời × 3 lượt × 30 yêu cầu (`0` lỗi, p95 `45,0 / 75,0 / 113,8 ms`).

## Kiểm chứng (`web-hKJPMg`, Build `MuQlgtwYWszUeX73lCvwq`)

- `python -m unittest discover -s ai-service/tests -p "test_*.py"`: `4/4 PASS` (`0,778 s`).
- `node scripts/qa/v39-acceptance.mjs 20261223_112235_40fcc0fbcd --base-url http://127.0.0.1:3098`: `EXIT=0`.
- `node scripts/qa/v39-load.mjs 20261223_112235_40fcc0fbcd --base-url http://127.0.0.1:3098`: `EXIT=0` (`0` lỗi trên 270 yêu cầu).
- Chi tiết bảng số liệu: xem [metrics.md](../metrics.md).
