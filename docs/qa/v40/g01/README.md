# G01 · Lưu trang đúng đích

QA 20261224_110512_7a2ef187da, lệnh node scripts/qa/v40-g01.mjs 20261224_110512_7a2ef187da --before trên web-RJmoAF. Dữ liệu mới, tài khoản mới. So số trang của tất cả Chap của tác giả thử trước và sau từng lần ghi.

| Ca | POST trước sửa | PATCH trước sửa | Kỳ vọng |
|---|---|---|---|
| Chap đã xóa | 200, tăng Chap 1 | 200, tăng Chap 2 | Từ chối, không tăng |
| Chap thuộc dự án khác cùng tác giả | 200, tăng Chap 1 | 200, tăng Chap 2 | Từ chối, không tăng |
| Đã phát hành | 200, tăng Chap 2 | 200, tăng Chap 2 | Từ chối, không tăng |
| Chap 1,5 | 200, số trang lưu nhãn 1 | 200, số trang lưu nhãn 1 | Lưu đúng nhãn 1,5 |

8/8 ca tái hiện sai. Cờ --before để xác nhận lỗi cũ. Sau khi build lại, bỏ cờ này để yêu cầu tất cả ca đúng.

web-Aptt2E sau sửa, chạy không có --before. 6 lượt gửi sai đích trả 409 giữ nguyên số trang, 2 lượt Chap 1,5 trả 200 đúng số. Thêm 4 lượt POST, PATCH, PUT, DELETE dùng phiên cũ bị từ chối 409, xác nhận toàn bộ hàng SQL không đổi. Đợt PAUSED chặn 3/3 thao tác thêm trang, sắp lại, xuất bản. Ba vai trò đạt. Bộ Chromium đọc trang cuối đạt 1366 nhưng timeout 390 ở bước Trang 15/15. Lint tăng 1 cảnh báo dependency, cần chạy lại.

## Xác minh cuối G01

Chạy node scripts/qa/v40-g00.mjs 20261224_110512_7a2ef187da --check-labels rồi node scripts/qa/v40-g01.mjs 20261224_110512_7a2ef187da, mã 0. web-uY3fYg, build -3BfL8G9YjEHKD8h4Jwbl.

- tsc và build mã 0, lint 0 lỗi 88 cảnh báo, Vitest 260/260 (37 tệp), py_compile 21+3, Python 4/4.
- 10 lượt mở màn hình QA, 3 vai trò đạt. Hai kích thước 1366 và 390 mở trình đọc, khớp 15 URL và nhãn trang 1→15→1, trang đầu 75,5/50,2 ms. Thêm kích thước dự phòng cho ảnh tải chậm, theo dõi thay đổi chiều cao và điểm cuối vùng cuộn. Ảnh không tải được có nội dung thay thế. Nhãn 0 lớp và chưa có ảnh có unit test.
- Tất cả 8 đích lưu đúng. 4 yêu cầu phiên cũ, 3 ghi khi đang bận đều trả 409. Hai yêu cầu PATCH đồng thời cùng updatedAt trả 200 và 409, sau đó PUT 200 khôi phục URL ảnh và đúng Chap.
- Không migration. Phiên sửa dựa vào updatedAt khi có, trình khách cũ không gửi mốc này vẫn được kiểm tra quyền, đích và trạng thái. Không cam kết xung đột phiên cũ nếu thiếu mốc. Không thay số toàn dự án trên dữ liệu đã lưu. Sửa số thập phân trong nhánh lưu, sửa, gộp, chia và sắp trang.
- Hai demo trước/sau bộ cổng khớp. Không còn cổng QA. 11:33:48 GPU toàn máy 371 MiB / 65% chỉ Brave. Không tắt ứng dụng người dùng.
- Nếu cần quay lui, dùng build web-RJmoAF chỉ để đối chiếu trên QA vì có lỗi ghi nhầm. Không đưa đường ghi lỗi cũ trở lại dữ liệu gốc.
