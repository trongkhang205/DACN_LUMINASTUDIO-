# Lumina V41 · Ghi nhớ bản sửa và kiểm chứng trước khi nâng cấp AI

**Ngày 25/12/2026 · Đề xuất để duyệt.** [Kế hoạch triển khai](../plans/2026-12-25-lumina-v41.md). Chưa bật tính năng, huấn luyện hay thay model trong lần lập kế hoạch này.

## Giá trị cần chứng minh

Một người sửa “師尊” thành “Sư tôn” trong truyện A. Khi dịch chương kế, họ thấy cách gọi đã duyệt được ưu tiên và có thể truy ra căn cứ. Truyện B, bản dịch thủ công, giọng đọc và dữ liệu của người khác vẫn nguyên vẹn. Khi chia sẻ máy, người dùng hiểu rõ bản sửa nào chỉ ở trình duyệt, bản nào dùng cho truyện, bản nào đã xuất để train.

**Chọn tra cứu chính xác trước.** Tận dụng SQL Server và từ điển sẵn có. RAG theo độ tương đồng có thể tìm được câu gần nghĩa nhưng cũng có thể dùng nhầm vai, truyện hoặc phủ định. Chỉ nghiên cứu sau khi đo tỷ lệ bỏ sót do khác cách diễn đạt. Huấn luyện nền và cập nhật model tự động nằm ngoài V41. Giai đoạn đầu có giá trị ngay cả khi không train thêm.

## Ba nơi lưu độc lập

| Phạm vi | Quyền quyết định và cách dùng | Giới hạn |
|---|---|---|
| Mẫu cá nhân trong trang Dịch | Người dùng chủ động xác nhận, sửa, xóa. Chỉ gợi ý khi trùng câu gốc và cặp ngôn ngữ. Bấm dùng để xem và nghe, vẫn đối chiếu được bản máy. | Phạm vi hồ sơ trình duyệt hiện tại, có thể dùng chung. Để mặc định đóng, cảnh báo trước khi xem/lưu. Không đồng bộ SQL, không gửi lại câu đã lưu cho model, không dùng trong cache chung. |
| Từ điển truyện | Giữ quyền ghi của quản trị viên. Giữ chính sách đọc tác phẩm, không tự cấp quyền mới. Từ điển chung do quản trị viên nhập độc lập, không tự lấy từ sổ cá nhân. | Chỉ bản dịch AI sang Việt của đúng truyện. Giai đoạn này chuẩn hóa cách chọn và áp dụng thuật ngữ đã có. Chưa xây bộ nhớ dài hạn toàn văn hay suy luận quan hệ từ lịch sử. |
| Bộ dữ liệu train | Người có quyền sử dụng nội dung chọn mẫu khi xuất. Người vận hành kiểm tra lại tệp và khởi chạy thủ công khi GPU rảnh. | Tệp riêng ngoài public, không nhập lịch sử. Xóa trong app không xóa các tệp đã xuất hoặc đảo ngược trọng số đã học. Không tự động phát hành. |

## Quy tắc dùng

- Nguồn en, zh-CN, ja, ko, đích vi. Chuẩn hóa Unicode NFC, khoảng trắng đầu cuối và xuống dòng CRLF. Giữ dấu, số, hoa thường và dấu câu. Không dùng khớp gần đúng. Nguồn chưa xác định hoặc câu đang đổi thì không gợi ý. Sửa mẫu không làm thay đổi văn bản đang nghe giữa chừng.
- Chương đã biên tập hoặc công bố thủ công luôn được bảo toàn. Chính sách mới chỉ chọn từ danh sách của đúng storyId, nguồn và đích. Mục cũ thiếu ngôn ngữ phải được duyệt phạm vi trước khi áp dụng chính sách mới. Truyện chưa sẵn sàng giữ luồng cũ. Không suy ra cặp ngôn ngữ từ hình dạng chữ. Từ chồng lấn ưu tiên cụm dài hơn tại cùng vị trí. Hai nghĩa trái nhau hoặc xưng hô thiếu căn cứ thì bỏ gợi ý đang tranh chấp và báo cần duyệt.
- Đưa hướng dẫn có giới hạn vào yêu cầu dịch hiện có. Không thay chuỗi hàng loạt sau khi dịch. Không thêm lượt gọi LLM cho việc nhớ. Nếu không tra cứu được, dùng luồng dịch cũ hoặc giữ bản gốc có cảnh báo khi dịch thất bại. Không ghi kết quả dự phòng vào cache của chính sách mới.
- Giọng đọc sử dụng đúng văn bản người dùng chọn. Model ngôn ngữ chỉ đề xuất nhịp và người nói. Nếu thay chữ, mất dòng, đổi vai hoặc sai kiểu dữ liệu, dùng nguyên văn với cách đọc mặc định. V41 không huấn luyện sóng âm, OCR hoặc model ảnh.

## Các lựa chọn đề xuất sau rà soát

1. Quản trị viên duyệt một nguồn mặc định cho từng truyện đơn ngữ và từng mục từ. Khi dịch tự động dùng nguồn đã duyệt này. Nguồn do người dùng chọn khác với nguồn đã duyệt, truyện đa ngữ hoặc chưa rõ nguồn thì giữ luồng cũ và báo rõ. Trang Dịch cá nhân yêu cầu chọn nguồn rõ ràng trước khi gợi ý.
2. Cùng một quy tắc cho chương chữ, manga, Studio có liên kết truyện và công việc tải trước. Studio độc lập không mượn từ điển truyện. Triển khai từng luồng sau cờ riêng. Thử nghiệm đầu chỉ dùng yêu cầu AI cục bộ có thể kiểm soát, không thay đổi dịch nhanh hay gửi dữ liệu mới ra ngoài.
3. Hiển thị riêng “đã gửi hướng dẫn” khi thực sự gọi model và “tìm thấy cụm đích” khi có khớp văn bản. Không khẳng định đúng nghĩa từ hai dấu hiệu này. Không có bằng chứng thì ghi chưa xác minh. Bản thử chỉ hiển thị bằng chứng trong phiên, không lưu bền kết quả thử vào kho bản dịch cũ.
4. Chỉ xuất những mẫu cá nhân được chọn từng dòng trong sổ dịch. Không xuất tự động từ từ điển, chương đã sửa, audio hoặc lượt nghe. Phải thử đường dữ liệu bằng mẫu tổng hợp. Huấn luyện ứng viên mới chỉ thuộc giai đoạn tùy chọn nếu đủ dữ liệu và được chủ dự án duyệt riêng.

## Giới hạn triển khai

- Tất cả thay đổi hành vi đều tắt mặc định. Chỉ chạy QA trên bản sao riêng. Không ghi SQL nguồn, không sửa hai demo, không thay model mặc định hoặc tệp môi trường đang dùng. Bảo toàn thay đổi chưa commit.
- Một tác vụ GPU tại một thời điểm. Không train song song với Ollama, OCR GPU hoặc SDXL. Dừng nếu không lấy được khóa chung. Giữ bảo vệ nhiệt 82°C, chờ về 75°C hoặc thấp hơn trước khi train tiếp. Giữ SDXL từ 0,52 MP, chỉ cache prompt_embeds trên CPU, không cache IP-Adapter masks.
- Không ghi câu gốc, bản sửa, prompt, dữ liệu nhận diện hay bí mật vào log đo. Bộ kiểm thử tổng hợp và tệp train có nội dung phải có phạm vi truy cập riêng. Giao diện giữ Light/Dark #E91E8C và #0B0D17, @layer base và motion/react.
- Từng giai đoạn có thể dừng độc lập. Quyết định bật cho người dùng hoặc đổi model thuộc chủ dự án sau khi xem bằng chứng. Không mặc định đạt vì loss giảm.

## Tiêu chí thành công

Không trộn phạm vi, không làm hỏng bản dịch thủ công, không phát sai văn bản, không tăng lỗi nghiêm trọng. Đo chênh lệch tốc độ và chất lượng trên cùng đầu vào. Nếu chỉ phần ghi nhớ đạt thì giữ phần đó, hoãn thay model. Các ngưỡng cụ thể trong kế hoạch là đề xuất của người lập, cần chốt trước khi đo. Người triển khai tự chọn bố cục nhỏ, thứ tự tên tệp kiểm thử và cách tổ chức hàm nội bộ trong giới hạn này.
