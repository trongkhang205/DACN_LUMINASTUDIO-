# G05 · Canvas và phát hành

## Kiểm tra lại G05.6 ngày 24/12/2026

[Bản thử Canvas mới](../../../../backups/20261224_110512_7a2ef187da/web-DCJq3d/G05-Canvas.html) · [Ảnh đối chiếu](../../../../backups/20261224_110512_7a2ef187da/web-DCJq3d/g05-compare.png) · [Số ảnh SQL đã ghi trước khi gây lỗi](../../../../backups/20261224_110512_7a2ef187da/web-DCJq3d/g05-write-count.txt)

- Bản web-DCJq3d, build SmqwAwXCuVCQverwAhySd. Chạy lần lượt `node scripts/qa/v40-g00.mjs 20261224_110512_7a2ef187da --check-labels`, `node scripts/qa/v40-g05.mjs 20261224_110512_7a2ef187da` và `node scripts/qa/v40-canvas-preview.mjs 20261224_110512_7a2ef187da web-DCJq3d`. Cả ba trả 0.
- TypeScript, biên dịch 21 tệp AI, host, renderer và build đạt. Lint 0 lỗi, 88 cảnh báo. Vitest 289/289 trong 43 tệp (11,37 giây), Python 4/4 (2,277 giây). Chromium 10/10 lượt mở trang ở 1366 và 390 px. Một độc giả, ảnh mẫu, tắt cache, ảnh đầu 52,3 ms, 16 ảnh trong 91 ms.
- Trước đây ca lỗi dừng trước khi ghi ảnh. Lần này middleware chỉ dành cho SQL QA chờ Prisma xác nhận đã ghi 2 ảnh chương 2 trong giao dịch rồi mới gây lỗi. Sau HTTP 500, chương 2 chưa liên kết, danh sách công khai không đổi. Thử lại thành công với 2 chương, 3 trang đúng thứ tự. Đã giải mã ảnh trong DOM và tải lại từng URL bằng tài khoản độc giả để so từng byte với tệp chuẩn trước lỗi, sau hoàn tác và sau thử lại. Chưa đo truy cập đồng thời trong lúc giao dịch mở.
- Hai demo khớp trước và sau trên cả SQL gốc và QA. Không còn dự án hay truyện QA Acceptance, không còn cổng 3098, 8099, 18093 lắng nghe. GPU 0%, 416 MiB, chỉ thấy hai tiến trình Brave 25372 và 33912. Thay đổi chỉ ở kịch bản QA, không đổi mã ứng dụng hay phát hành thật. G05.6 vẫn chờ duyệt giao diện theo sổ bàn giao.

## Lần kiểm tra trước

Ngày 24/12/2026 · Bản QA web-cUQcHu · Build 8J0aPkKQr6h4cUxezyg9c. Các ca máy đã đạt. G05.6 chờ người dùng duyệt giao diện trước khi đóng gói.

[Bản thử ngoại tuyến](../../../../backups/20261224_110512_7a2ef187da/web-cUQcHu/G05-Canvas.html) · [Ảnh đối chiếu](../../../../backups/20261224_110512_7a2ef187da/web-cUQcHu/g05-compare.png) · [Ảnh xuất](../../../../backups/20261224_110512_7a2ef187da/web-cUQcHu/g05-export.jpg)

## Kiểm chứng

- Chạy node scripts/qa/v40-g04.mjs 20261224_110512_7a2ef187da để dựng bản cô lập và kiểm tra hồi quy, sau đó node scripts/qa/v40-g05.mjs 20261224_110512_7a2ef187da trên bản vừa build. Cả hai trả 0. Chạy node scripts/qa/v40-canvas-preview.mjs 20261224_110512_7a2ef187da web-cUQcHu tạo HTML và xác minh bằng Chromium.
- TypeScript, lint, build trả 0. Lint 88 cảnh báo như G04 sau khi thay hai ảnh đối chiếu bằng NextImage. Vitest 289/289 trong 43 tệp (14,79 giây). Biên dịch Python 21 tệp AI, host và renderer đạt. Python unit 4/4 trong 0,605 giây.
- Chromium 1366 và 390 px đạt 10/10 lượt mở trang. Ba định dạng ở 360/768/1440 px. Đọc 16 trang mẫu trong 4 chương, giải mã ảnh đầu 48,1 ms và toàn bộ 87,8 ms. Dữ liệu tổng hợp, một độc giả, tắt cache trình duyệt. Không dùng GPU vẽ hay dịch thật trong G05.
- Chrome chạy vai trò tác giả, độc giả và quản trị, không có lỗi trang hoặc HTTP 5xx ngoài ca cố ý gây lỗi. 573 tệp giải mã được, 7 trang demo khớp. Đối chiếu lại sau G05 trên cả SQL gốc và SQL QA cho cùng hai mã băm đã ghi ở G03. Không còn dự án hay truyện QA Acceptance. Không còn cổng QA lắng nghe. Lúc 14:37 GPU ở 380 MiB, 64%, danh sách tính toán chỉ có Brave PID 25372 và 33912. Không tắt Brave.

## Kết quả theo tiêu chí

1. Ca hẹp đầu tiên thiếu mô-đun canvas-quality. Sau khi thêm, cả 4 ca đạt. Chromium thực hiện trang im lặng, chữ dài ở mép, thoại Việt và Nhật dọc, kéo, đổi kích thước, hoàn tác, làm lại, tải lại, lưu và đối chiếu ảnh 860 × 1680.
2. Đo phông trên Canvas và tách theo cụm ký tự. Cảnh báo thứ tự, hướng đuôi, dấu, vùng mặt và mép trang. Bản đối chiếu rộng tối đa 360 px chặn lưu khi tràn. Nhận diện mất dấu dựa trên so sánh chuỗi, vùng mặt cần dữ liệu tọa độ có sẵn.
3. Giữ luồng vẽ riêng từng khung và ghép trang ở NovelToComicPanel. Sửa thoại và dàn chữ trên nền có sẵn ở Canvas. PUT đổi qua lại hai phiên, kiểm tra URL và thoại trong SQL. Dọn ảnh tra cả bản công khai, bìa và dữ liệu Studio. Hai lần sửa nháp dùng chung tệp vẫn giữ nguyên từng byte ảnh đã đăng.
4. Hai tab cùng mở một phiên. Tab cũ gửi PATCH nhận 409, bản xem trước khóa lưu. Kéo lúc ngoại tuyến vẫn giữ tọa độ sau nối mạng và tải lại. Đã kiểm tra đổi tài khoản và đăng xuất. Không nhập tự động bản nháp cũ thiếu danh tính chủ sở hữu. Không bảo đảm tải ảnh chưa có trong trình duyệt khi mất mạng.
5. Chặn sai chủ 403, thiếu tệp 422, trùng số trang hoặc sai số lượng 422. Khóa dự án và kiểm tra tác vụ sản xuất trong giao dịch. Khi tách chương cập nhật số trang còn lại. Tác giả xác nhận nội dung trước khi đăng. Đồng bộ lần hai giữ ID chương và ảnh. Chặn sửa chương đã đăng hoặc thay URL ảnh bằng 409 vì chưa hỗ trợ thay phiên công khai an toàn.
6. Gây lỗi ghi ChapterImage trên SQL QA cho chương mới bằng middleware riêng của tiến trình QA. HTTP 500 đúng dự kiến, liên kết chương mới vẫn rỗng và danh sách công khai giống hệt trước giao dịch. Độc giả giải mã đúng ảnh trước lỗi, sau rollback và ở cả hai chương khi đăng lại thành công. Chỉ phát hành trên bản QA. Chưa kiểm tra tải đồng thời quy mô lớn.
### Quyết định sau kiểm tra
Người dùng ủy quyền tự duyệt. Đã xem ảnh đối chiếu và kiểm tra bản thử Chromium với cảnh báo che mặt, di chuyển bằng bàn phím và chữ tràn. Chấp nhận G05.6 theo kết quả web-DCJq3d, giữ chặn thay ảnh chương công khai.
