# Hồ sơ Nghiệm thu Toàn Hành Trình & Diễn tập Quay lui (V40 · G13)

- **Ngày lập:** 24/12/2026
- **Ứng viên phát hành QA:** `web-WG6fjy` (`Build 3G4w-rspMNHFSRq7nNmSu`)
- **Bản trước để diễn tập quay lui:** `web-42QeVb` (`Build 4CNxBDgSFJgLW99ZJ2yNb`)
- **Môi trường QA cô lập:** `LuminaV39_QA_20261224_110512_7a2ef187da` (`http://127.0.0.1:3098`), ảnh mẫu `backups/20261224_110512_7a2ef187da/qa-uploads` (573 ảnh đã xác minh)
- **Trạng thái phát hành ra production:** **KHÔNG tự phát hành ra ngoài** — chỉ đề xuất sẵn sàng sau khi chủ dự án duyệt và hoàn tất G14.

## 1. Tổng hợp cổng bắt buộc trên bản dựng ứng viên `web-WG6fjy`

| Cổng kiểm tra | Kết quả | Bằng chứng |
|---|---|---|
| TypeScript (`npx.cmd tsc --noEmit`) | `0` lỗi | `web-WG6fjy` |
| ESLint (`npm.cmd run lint`) | `0` lỗi, `81` cảnh báo (giữ trần `<= 81`, giảm từ mốc V39 `88`) | `web-WG6fjy` |
| Unit Tests (`npx.cmd vitest run`) | `54/54` tệp, `359/359` PASS (tăng từ mốc V39 `240/240`) | `web-WG6fjy` |
| Python AI (`:8001`) `py_compile` + `unittest` | `21/21` tệp biên dịch sạch, `9/9` unit test OK | `web-WG6fjy` |
| Python GPU (`:8002`) `py_compile` | `2/2` tệp (`server.py`, `face_detector.py`) sạch | `web-WG6fjy` |
| Production Build QA (`next build --webpack`) | `BUILD_EXIT=0`, `10/10` màn hình Chromium (`1366px` + `390px`) | `web-WG6fjy` |
| Demo vĩnh viễn (`348ce9d3...`, `77913623...`) | SHA-256 nguồn và QA trùng khớp 100% trước & sau mọi kịch bản | `v39-baseline.mjs`, `v39-release.mjs` |
| GPU sau dọn (`nvidia-smi`) | `47°C / 0% / 293 MiB / 8188 MiB`, 0 tiến trình QA còn sót | `nvidia-smi` |

## 2. Kết quả kiểm chứng hành trình 3 vai trò & Ma trận 3 kiểu × độ dài

### A. Kiểm thử dữ liệu kiểm soát (ảnh mẫu / fixture cô lập — phân biệt rõ với render GPU thật)
- **Tác giả (`v40-g03.mjs`, `v40-g09.mjs`, `v40-g10.mjs`, `v40-g11.mjs`, `v40-g12.mjs`, `v39-acceptance.mjs`):**
  - Lumina Guide (`/guide`, `/guide/quan-ly-chap`) + Trợ lý có căn cứ (40 câu chuẩn, 0 GPU) + Hướng dẫn tương tác (5 lộ trình, sửa lỗi hydration `PageTransitionShell` dưới `prefers-reduced-motion`).
  - Studio Cơ bản (4 bước) ↔ Nâng cao (giữ nháp + Seed khi reload, cảnh báo thiết lập nâng cao còn hiệu lực, đặt lại theo phạm vi).
  - Ma trận 3 phong cách (`webtoon_standard`, `cinematic`, `manga_weekly`): chạy đủ chuỗi nối `15 → 20 → 30 → 33` trang (133 số trang nguyên tử 0 trùng, 15 trang nền giữ nguyên ID/ảnh), tạm dừng giữa đợt + khôi phục trên Chromium UI (`Đã lưu 17 trang · đang thêm 2/5`), hủy giữa đợt giữ 16 trang, phát hiện đảo thứ tự nền chuyển `PAUSED` với 0 trộn ngầm, chặn xuất bản Chap rỗng (`HTTP 422`).
- **Độc giả (`v40-g07.mjs`, `v39-acceptance.mjs`):**
  - Tìm kiếm có dấu/không dấu/NFD/phân trang, đọc chương, giữ neo vị trí khi xoay màn hình/đổi cỡ chữ/xung đột 2 thiết bị, chuẩn hóa phát âm tiếng Việt khi nghe (8 lượt chuẩn hóa TTS), lưu & quay lại sau đăng nhập (`callbackUrl`).
- **Quản trị viên (`v40-g07.mjs`, `v39-acceptance.mjs`):**
  - Kiểm tra phân quyền 401/403 (31 ca 401, 19 ca 403), kiểm tra hàng đợi, ẩn và khôi phục tác phẩm QA an toàn.

### B. Kiểm thử chịu lỗi dịch vụ & diễn tập chuyển đổi / quay lui (`v39-release.mjs`)
- **Tắt dịch vụ AI (`:8001`), Renderer (`:8002`), Ollama (`:11434`), chặn mạng ngoài (`v39-offline.cjs`):**
  - `/`, `/guide`, `/my-works`, `/api/health` (`capabilities.read: true`) vẫn đọc bình thường; không ghi lặp, không hỏng Chap, không mất nháp cục bộ.
- **Diễn tập chuyển đổi & quay lui trên thư mục bản dựng riêng (không ghi đè `.next` đang chạy, không phục hồi đè SQL nguồn):**
  - `cutover-next` (`web-WG6fjy`, `3G4w-rspMNHFSRq7nNmSu`): **697 ms**, `/api/health` 200, `/` 200.
  - `rollback-prev` (`web-42QeVb`, `4CNxBDgSFJgLW99ZJ2yNb`): **695 ms**, `/api/health` 200, `/` 200.
  - 2 bộ Demo vĩnh viễn trên SQL nguồn và SQL QA giữ nguyên 100% sau cả hai chiều chuyển đổi.

## 3. Giới hạn, số liệu chưa đo và hạng mục ghi nhận trung thực

1. **Đánh giá tính dễ dùng thực tế với 5 người mới (`G11.5`):** **Chưa đo** do chưa có 5 người dùng thật tham gia phiên thử trực tiếp (không thay kết quả người thử bằng E2E tự động).
2. **Ma trận render GPU SDXL thật quy mô lớn ở G13.2:** Các thử nghiệm GPU thật đã đo ở G00 (9/9 cặp khóa GPU) và G08 (23 khung SDXL liên tục đo ngưỡng nhiệt `82°C` + 6 cặp song song/tuần tự). Việc sản xuất trọn bộ **33 trang truyện thật** (`Chap 1` 15 trang + `Chap 2` 15 trang + nối `+3` trang có tạm dừng/tiếp tục) bằng Studio và SDXL thật được thực hiện ngay tại **G14** trên dự án QA riêng.
3. **Khuyến nghị phát hành:** Toàn bộ lỗi P0 bằng `0`. Các tính năng P1/P2 đều có công tắc/phạm vi quay lui độc lập không đụng schema DB. Sẵn sàng chuyển sang **G14**; chỉ triển khai production khi người dùng xác nhận.
