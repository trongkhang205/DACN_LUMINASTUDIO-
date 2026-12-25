# V40 G07 · Trình đọc và danh mục

QA 20261224_110512_7a2ef187da. Chạy từ thư mục dự án theo thứ tự sau.

~~~powershell
node scripts/qa/v39-baseline.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098 --gates
node scripts/qa/v40-g07.mjs 20261224_110512_7a2ef187da
~~~

## Đối chứng

Trên web-1XbDJa, 5/5 Vitest G07 đạt nhưng Chromium ghi hai HTTP 500 khi tải trước bản dịch. Chế độ cục bộ chặn NMT trực tuyến. Khi AI dự phòng cũng thất bại, ngoại lệ đi vào nhánh lỗi chung của API. Nhánh xem trước nay trả success=false và preview_unavailable. Ca kiểm tra yêu cầu đúng phản hồi đó và đoạn gốc p:10 vẫn có mặt.

## Bản web-ow4pk8

Build MKtwvTf_CiCL0erwVMiGD. TypeScript, py_compile 21 tệp AI và 3 tệp renderer, lint và build trả 0. Lint còn 81 cảnh báo. Vitest 336/336 trong 47 tệp, 23,85 giây. Python 7/7. Chromium cơ sở 10/10 ở 1366 và 390 px. Hai demo khớp ở nguồn và QA.

Đo điểm 35% chiều cao ảnh so với dòng đọc 108 px, sai số cho phép 40 px. Giả lập độ trễ 250 ms trên tab khôi phục. Thử thêm bìa, ảnh lỗi, xoay, tăng cỡ chữ, tải trước và ghi trái thứ tự từ hai phiên. Kiểm tra 409 và giữ p:18@0.2500. Phần phát lại dùng mẫu im lặng, kiểm tra văn bản gửi và trạng thái phát, chưa đánh giá chất lượng giọng.

## Lỗi danh sách tác vụ và bản web-Xw9ALw

Prisma từ chối cả lô khi quan hệ chapter bắt buộc trả null. Có lần HTTP 500 về sau bước kiểm tra lỗi trang. Runner nay đợi GET /api/admin/manga-jobs, kiểm tra mã, số dòng, liên kết của tác vụ mới và nhãn thiếu chương. API đọc theo lô bằng ID và trả null cho nguồn không tìm thấy. UI ẩn liên kết hỏng. QA xóa kết quả trang và tác vụ do lượt chạy tạo trước khi dọn truyện.

Build lYd3igsxj5ob8hp9cBrhl. TypeScript, py_compile, lint và build trả 0. Còn 81 cảnh báo lint. Vitest 337/337 trong 48 tệp, 23,90 giây. Python 7/7. Chromium cơ sở 10/10. Trong 9 tác vụ của QA có 8 thiếu chương và một tác vụ đủ dữ liệu. Chưa đo số tác vụ thiếu nguồn trong SQL chính.

Kiểm tra tìm kiếm NFC, NFD, không dấu, trùng tên, thể loại và phân trang. Dùng tên khi kiểm tra ẩn truyện. Bảng xếp hạng được kiểm tra trước, trong và sau khi ẩn. Tạo dữ liệu bằng SQL bỏ qua việc làm mới cache, nên dùng API quản trị để đồng bộ trước khi đo. Xác nhận 401 cho khách, 403 cho độc giả và tác giả trên API duyệt, quản trị duyệt thành công và truyện xuất hiện trong tìm kiếm.

Hai lượt cuối trên cùng build đều trả mã 0 với 6 yêu cầu TTS mô phỏng mỗi lượt. Kiểm tra chuyển gốc và dịch, đợi trạng thái dừng trước khi đổi tốc độ 1,15×, theo dõi cả Audio ngoài DOM, đổi câu và thử lại sau lỗi. Đổi chương trong lúc phát được kiểm tra ở mức bộ điều khiển V39. Hai demo khớp ở cả hai DB. Sau QA không còn cổng nghe 3098 hay 8099. GPU 0%, 412 MiB toàn máy.

Đã gắn bằng chứng 34/113 dòng G07. Mở trang chỉ xác nhận điều hướng. Còn 79 dòng chưa có bằng chứng G07, gồm các luồng nhập nguồn, thiết lập tài khoản và dịch vụ. Chưa đóng G07.4–5.

## G07.4–5 · web-epcOND

Build 4nAE46Jl_rdH9W-_R0pIG. Ba ca ẩn lượt thích và điểm đánh giá đều lỗi trước sửa, đạt sau sửa. Trên Chromium, truyện được thích và chấm 4, khi ẩn cả hai POST trả 404, khi duyệt lại cả hai giá trị vẫn còn. Đã tạo, đổi tên, đọc lại và xóa riêng một truyện QA. Hai demo nguồn và QA khớp.

TypeScript, lint, py_compile và build mã 0, lint 81 cảnh báo. Vitest 340/340 trong 49 tệp, 23,54 giây. Python 7/7. Chromium cơ sở 10/10, G07 mã 0. QA đặt REQUIRE_AI_AUTH=true, 31 phản hồi 401 cho khách, 19 phản hồi 403 mỗi vai trò độc giả và tác giả, 2 phản hồi 403 cho quản lý thiếu quyền chủ sở hữu. Bốn yêu cầu sai trả 400. Không áp dụng kết luận bắt buộc đăng nhập AI cho máy tắt cờ này.

Đối chiếu thêm 79 dòng trong coverage.md. Nhãn quyền chỉ kiểm tra từ chối, mở trang chỉ kiểm tra điều hướng. Không suy ra thành công nhập nguồn ngoài, gửi thư, tải mô hình hay tổng hợp giọng thật. Dịch vụ Python được gọi ở mức hàm xử lý với dữ liệu lỗi, kiểm tra trạng thái và tệp mẫu trong cache. Kiểm tra nhập ngoại tuyến xác minh hủy ID không có và từ chối URL tệp. Các lệnh bổ sung đều mã 0.

~~~powershell
.\ai-service\venv\Scripts\python.exe -X utf8 scripts/qa/v40-g07-service.py
node_modules\.bin\vite-node.cmd --config vitest.config.ts scripts/qa/v40-g07-import.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/windows/lumina.ps1 status
~~~

Sau QA, 0% GPU, 285 MiB toàn máy, các cổng QA đã đóng.
