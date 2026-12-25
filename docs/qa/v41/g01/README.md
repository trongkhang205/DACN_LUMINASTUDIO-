# G01 · 25/12/2026 · Đạt kiểm tra sổ

Bản web-Kh2Ixe, build 97VM9hTcF9WKiOTezp2nm. Cùng [mốc, model cấu hình và phương pháp](../baseline.md). RAM trống đầu 5.834 MiB. So sánh hai demo với [dấu G00](../g00/baseline.json) khớp trước và sau. Không gọi AI. GPU sau thử 0%, 267 MiB, 48°C, Brave PID 33912. Cổng 3098 đã nhả.

- Ba kiểm thử mới ban đầu thất bại do thiếu hàm tách sổ. Sau sửa, node scripts/qa/v41-g00.mjs 20261224_110512_7a2ef187da g01 qua tsc, 371/371 Vitest, 18+3 Python, py_compile, lint 0 lỗi 81 cảnh báo, build, health, Chromium 10/10 cờ tắt. Lệnh tổng trả 1 tại bài hai tab do chờ thông báo trên tab nền.
- Đã sửa bài kiểm tra để xác nhận tab xóa thành công rồi đưa tab còn lại ra trước. Chạy lại node scripts/qa/v39-acceptance.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098 --v41 g01 web-Kh2Ixe trả 0 trên cùng build. Khách và A/B/A chung hồ sơ, nhập chọn lọc, hủy, hoàn tác, hai tab, Enter, 390/1366 × sáng/tối, ba vai trò đạt. 0 request chứa dấu mẫu, 0 ghi API trong lúc quản lý sổ.
- [GET /translate khi tắt](measure.json) p95 nhóm 5,7–8,1 ms, cao hơn G00. Trang chuyển sang render động để đọc cờ khi chạy, vẫn trong ngân sách tăng 50 ms. Chỉ bật V41_PERSONAL_MEMORY=1 trong tiến trình QA thứ hai. Đổi cờ cần khởi động lại web và nạp lại trang. Cờ tắt trả về giao diện V1, không xóa sổ V2. Khóa Web Locks bắt buộc khi ghi V2. Trình duyệt thiếu khóa chỉ đọc. Phân tách hiển thị không mã hóa dữ liệu.

Tiếp tục G02. Chưa có đồng bộ, huấn luyện hoặc thay đổi model.
