# V41 · Dùng thử sổ dịch cá nhân

Phạm vi hiện tại là trang Dịch văn bản. Model, trang đọc chương, dịch ảnh, Studio và hệ thống lồng tiếng giữ cấu hình hiện hành. Các số đo nằm ở [mốc nền](baseline.md), [G00](g00/README.md), [G01](g01/README.md) và [G02](g02/README.md).

## Thử trên QA

Chỉ máy chủ đọc cờ V41_PERSONAL_MEMORY. Giá trị 1 cho phép dùng sổ mới. Giá trị khác hoặc thiếu cờ sẽ dùng sổ V1. Khởi động lại tiến trình web với cấu hình mới và tải lại trang. Script kiểm chứng đã tự bật và tắt cờ trong tiến trình riêng, không cần sửa .env.

1. Mở /translate. Chọn rõ nguồn Anh, Trung giản thể, Nhật hoặc Hàn và chọn đích tiếng Việt. Chế độ tự nhận diện không gợi ý.
2. Đọc cảnh báo rồi bấm **Mở sổ của tôi**. Nếu chưa đăng nhập, nút **Dùng sổ khách trên thiết bị** mở sổ khách dùng chung. Mỗi lần mở trang, sổ mặc định đóng.
3. Dán câu nguồn. Chọn **Sửa và lưu câu này**, kiểm tra câu nguồn, sửa bản tiếng Việt và bấm **Xác nhận lưu mẫu**. Nếu đã đổi câu trên trang, phần sửa vẫn chỉ lưu vào câu nguồn ghi trong bản nháp.
4. Nhập lại đúng câu đó. Mục **Bạn đã duyệt** cho phép **Dùng bản đã sửa**. Chọn trước 650 ms ở chế độ nhanh có thể tránh một lượt dịch. Nếu đã gửi yêu cầu, giao diện bỏ kết quả muộn. Máy chủ có thể đã tiêu tốn tài nguyên.
5. **Xem bản máy** dùng lại kết quả nếu có hoặc gọi dịch khi chưa có. Nút nghe và sao chép dùng văn bản đang chọn. Khi bấm nghe, ứng dụng gửi văn bản ấy tới API giọng đọc như trước.
6. Có thể sửa, xóa và hoàn tác thay đổi gần nhất khi còn mở sổ. Khi tab khác thay đổi dữ liệu, sổ đóng để tránh lưu đè. Nếu gặp lỗi dung lượng hoặc quyền lưu trữ, hãy giữ bản nháp trước khi đóng.

## Dữ liệu và quay lui

- Cùng tài khoản trên máy khác không tự thấy mẫu. Mỗi tài khoản dùng một khóa riêng trên hồ sơ trình duyệt. Người có quyền truy cập hồ sơ đó vẫn đọc được localStorage. Tránh dùng máy chung cho nội dung riêng tư.
- **Chọn mẫu từ sổ cũ** hiển thị danh sách cũ trên thiết bị. Chỉ nhập những dòng được chọn và xác nhận. Đáp án nhập thay bản trùng. Sổ cũ vẫn còn. Xóa mẫu V2 không xóa bản V1 hoặc tệp đã xuất trước đó.
- Khi tắt cờ, giao diện cũ chỉ dùng V1. Không tự gộp V2 về V1. Không có đồng bộ hay huấn luyện tự động. Lịch sử dịch máy và sổ từ vựng hiện có vẫn độc lập với sổ cá nhân.
- Chưa phát hành tính năng. Chặng sau cần quyết định riêng theo [kế hoạch](../../superpowers/plans/2026-12-25-lumina-v41.md).
