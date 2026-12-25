# Gói 10 · Dựng máy sạch, chuyển phiên bản và quay lại

## Phạm vi

- Đối chiếu phiên bản môi trường thực tế (`Node v26.13.1`, `npm 11.20.0`, `Python 3.12.10`) và ghi nhận trung thực 3 cảnh báo metadata `pip check` (`onnxruntime-gpu` vs `onnxruntime`) tại [release.md](../release.md).
- Hoàn thiện kịch bản diễn tập chuyển bản & quay lui `scripts/qa/v39-release.mjs` và tài liệu vận hành/phát hành `docs/qa/v39/release.md` (không chứa thông tin đăng nhập hay bí mật).

## Kiểm chứng (`scripts/qa/v39-release.mjs`)

- `cutover-next` (`web-hKJPMg`, `Build MuQlgtwYWszUeX73lCvwq`): `828 ms`, `/api/health` 200, `/` 200.
- `rollback-prev` (`web-CnCc0V`, `Build WRaoOgtxgnU-jm8Hzlabn`): `806 ms`, `/api/health` 200, `/` 200 trên cùng DB QA tương thích schema.
- Hai bộ Demo ở nguồn và QA nguyên vẹn SHA-256 (`demosIntact: true`).
- Cổng QA (`3098`, `8099`, `18092`) sạch hoàn toàn; không đụng 833 tệp staged cũ, chưa áp migration vào DB nguồn.
