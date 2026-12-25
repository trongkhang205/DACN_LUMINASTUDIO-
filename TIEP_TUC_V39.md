# Tiếp tục Lumina V39 khi đổi phiên hoặc tài khoản

Mở đúng thư mục `D:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src`. Đọc AGENTS.md, tệp này và [kế hoạch V39](docs/superpowers/plans/2026-12-23-lumina-v39.md). Tiếp tục tuần tự công việc dang dở và cập nhật mốc này sau mỗi phần có bằng chứng. Các thay đổi chưa commit nằm trên máy này.

## Mốc mới nhất ngày 23/12/2026

- Đã xong Chặng A, [01](docs/qa/v39/g01/README.md) và [02](docs/qa/v39/g02/README.md). Kết quả V4 đã đối chứng. Giữ nguyên lumina-story:4b, không train lại.
- [Gói 03 đã xong](docs/qa/v39/g03/README.md). QA web-2HrCDY, build AOHi_Q9WbaTKqPnBA-Ptd. 203/203 Vitest, 16/16 khung SDXL và 10/10 trình duyệt đạt. Hình ảnh vẫn thiếu một số động tác và đạo cụ. Đã tắt toàn bộ QA. Không chạy lại GPU nếu chưa thay đổi luồng vẽ.
- 04.1 đã kiểm tra trên QA. Đã áp dụng riêng bảng CrawlChapterCommit trong scripts/migrations/v39-content-revisions.sql hai lần trên QA, chưa áp dụng vào nguồn. 14 kiểm thử mới đạt, tsc sạch. Hai lần rollback giữ nguyên ID, ảnh, tiêu đề và mốc. Tiến trình mới tiếp tục đủ 2 chương, 4 ảnh. Xem backups/g04-code.zip. Chế độ ghi đè giữ chương ngoài danh sách. Chạy lại bằng `node scripts/qa/v39-content.mjs 20261223_112235_40fcc0fbcd`.
- [Gói 04 đã xong](docs/qa/v39/g04/README.md). Đã chạy đầy đủ migration nội dung 2 lần trên QA, chưa áp dụng nguồn. 226/226 Vitest, 10/10 Chromium, build qn0mpRnscaAspLHHccw8U. Xem backups/g04-revision-code.zip.
- [Gói 05 đã xong](docs/qa/v39/g05/README.md). QA web-f5oTd7, build DvG9Aur529vQZq0epriHB. 231/231 Vitest, 10/10 Chromium, 4 tác vụ restart, 6 lượt GPU không chồng. Xem backups/g05-drain-code.zip.
- [Gói 06 đã xong](docs/qa/v39/g06/README.md). QA web-8km7Js, build -0tWwEM-xjmYV4FjMJY6Y. 234/234 Vitest, 10/10 Chromium, n=100 giảm 99,2% dung lượng (991.589 B → 7.561 B), p95 78 → 55,3 ms, delta nâng nét + tách chế độ + lưu dàn ý đạt.
- [Gói 07 đã xong](docs/qa/v39/g07/README.md). QA web-CnCc0V, build WRaoOgtxgnU-jm8Hzlabn. 238/238 Vitest, lint 0 lỗi 88 cảnh báo (từ 3 lỗi 94 cảnh báo), 10/10 Chromium, hai demo nguyên vẹn.
- [Gói 08 đã xong](docs/qa/v39/g08/README.md). QA web-hKJPMg, build MuQlgtwYWszUeX73lCvwq. 240/240 Vitest, lint 0 lỗi 88 cảnh báo, migration 2 lần trên QA DB, 3 ngữ cảnh Chromium đa thiết bị & đa tài khoản (stale=409, views không đổi=10), hai demo nguyên vẹn.
- [Gói 09 đã xong](docs/qa/v39/g09/README.md). Python unit 4/4 PASS (0,778s), Acceptance 3 vai trò (Author/Reader/Admin) PASS (0 PageError, 0 5xx nội bộ), Load 1/5/10 người đọc p95 45,0/75,0/113,8 ms (0 lỗi/270 reqs). Xem docs/qa/v39/metrics.md.
- [Gói 10 đã xong](docs/qa/v39/g10/README.md) — **HOÀN TẤT TOÀN BỘ 10/10 GÓI V39**. Diễn tập cutover `web-hKJPMg` (`828 ms`) và rollback `web-CnCc0V` (`806 ms`) PASS, hai demo nguồn và QA nguyên vẹn SHA-256, cổng QA đã tắt sạch. Chưa triển khai production và chưa chạy migration vào DB nguồn (xem `docs/qa/v39/release.md`).

## Mốc an toàn

- Nhánh `v38-chapter-production`, HEAD 47bc546, index cũ 833 tệp. Không reset, không stage hoặc commit gộp, không xóa ảnh hay backup. Chưa triển khai production. Không sửa, xóa hoặc dùng hai demo làm dữ liệu ghi thử.
- Bản SQL QA đã có mã `20261223_112235_40fcc0fbcd`. Mọi thay đổi DB chỉ làm trên bản QA đã xác minh. Không ghi đè bản đã phục hồi. Không sao chép bí mật, BAK, ảnh hoặc tệp .env vào tài liệu.
- Kiểm tra bằng `git status --short`, `nvidia-smi` và `netstat -ano -p tcp | Select-String ':(3098|8099|18092) .*LISTENING'`. Chỉ tắt tiến trình QA do mình tạo. Không dừng Brave hoặc Ollama của người dùng.
