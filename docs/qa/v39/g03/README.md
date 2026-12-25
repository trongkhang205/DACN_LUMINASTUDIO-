# Gói 03 · Kiểm tra nhân vật, lời thoại và bối cảnh

Ngày 23/12/2026 trên nhánh v38-chapter-production, tiếp nối [Gói 02](../g02/README.md). Dữ liệu thử thuộc tác giả QA mới. Ảnh, mã dự án, log chi tiết và các tệp chứa ID riêng chỉ lưu dưới backups.

## Lỗi đã tái hiện

- `backups/g03-red.log` có 12 ca lỗi trên 13 ca ban đầu. Ghép theo chuỗi con và từ cuối gán nhầm An cho Minh An hoặc Trang. Lời dẫn có động từ tùy chọn khiến dấu hai chấm trong câu và giờ bị hiểu là tên người nói. Kiểm tra 24 ký tự đầu của bối cảnh bỏ lọt phần bị cắt.
- `backups/g03-canvas-red.log` và `g03-stage.log` theo dõi từ scriptPage tới drawPage. Lời gọi compileAnimePrompt đặt thẻ số người ở tham số bối cảnh, sau phần hành động. Sau sửa, thẻ chủ thể đứng trước, giữ chỗ cho bối cảnh ở cuối trong giới hạn 2.450 ký tự và 165 token theo hàm ước lượng của ứng dụng. Số token ước lượng có thể khác tokenizer của SDXL.
- Rà soát độc lập và `g03-review-red.log` tái hiện thêm 5 ca lỗi. Đã xử lý trùng tên với bí danh, tiêu đề Markdown trong trường người nói, mô tả giới tính của nhân vật chưa khóa, bối cảnh dở dang trước thẻ phong cách và trường hợp rain nằm trong train. Kiểm tra thêm hai hồ sơ trùng tên dùng ID riêng và hành động dài không có dấu phẩy.

## Cổng kiểm chứng

TypeScript exit 0. Vitest 203/203, 28 tệp, thêm 19 ca. Python biên dịch 20 tệp AI và 2 tệp renderer. Lint exit 1 với 3 lỗi, 94 cảnh báo như Gói 02. Build QA `AOHi_Q9WbaTKqPnBA-Ptd`, 64/64 trang tĩnh. Chênh lệch `backups/g03-code.zip` gồm g03.patch và 15 tệp mã, kiểm thử, QA. Mốc so sánh là src trong web-bCQnTY của Gói 02, g02-code.zip và v38-production.mjs trong index.

```powershell
npx.cmd vitest run v39-panel-cast
node scripts/qa/v39-baseline.mjs 20261223_112235_40fcc0fbcd --base-url http://127.0.0.1:3098 --cast
```

Giao diện tạo Chap gọi API như bình thường. Máy chủ QA trên 8099 trả kịch bản chữ cố định và chuyển yêu cầu ảnh tới renderer thật trên 18092. Hai ảnh tham chiếu được tạo mới và đối chiếu SHA-256 với dữ liệu trong yêu cầu. Kiểm tra theo thứ tự tên trên khung, ID dự kiến, ID theo ảnh thực gửi, trạng thái IP-Adapter, thứ tự trong prompt, seed và kích thước. Kịch bản cố định chỉ kiểm tra đường truyền dữ liệu và kết quả vẽ, không đánh giá khả năng tự viết kịch bản của Ollama.

Khi cần quay lại, giữ checkpoint và các trang đã lưu, tạm dừng tạo Chap mới nếu chưa xác định được nhân vật. Không tự động vẽ lại. Kịch bản cũ thiếu castIds được đọc theo tên đầy đủ và bí danh duy nhất.

## Đối chiếu ảnh

A là ID của An, M là ID của Minh An trong lần thử. Trang là nhân vật chưa khóa. Cột gửi ghi ID xác định lại từ nội dung ảnh, không suy ra từ tên tệp. Dấu — nghĩa là không gửi ảnh. Đánh giá bằng mắt trên trang ghép thô nên có thể khác ảnh trước khi cắt theo khung.

| Trang.Ô | Yêu cầu | Gửi | Nhận xét ảnh |
|---|---|---|---|
| 1.1 | A | A | Tóc đỏ, mắt xanh, mũ áo vàng. Không thấy đèn đồng trong phần ảnh hiển thị. |
| 1.2 | A | A | Khuôn mặt và áo giống ảnh tham chiếu. Góc quá gần để thấy bước lên cầu thang. |
| 1.3 | A | A | Nhân vật nhỏ nhìn về vách núi. Không thấy rõ động tác đọc bản đồ. |
| 1.4 | A | A | Đúng tóc và mắt, chân trời nằm ngoài khung. |
| 2.1 | M, A | M, A | Đúng thứ tự trái và phải. Hai người như ở hai nửa tách biệt, chưa rõ động tác trao đèn. |
| 2.2 | M | M | Tóc sẫm và áo gần mẫu, chỉ thấy một phần mặt, không thấy la bàn. |
| 2.3 | A, M | A, M | Đảo đúng vị trí, nhưng M nhắm mắt và ngả người thay vì cả hai cùng chỉ tàu. |
| 2.4 | A | A | Tóc đỏ, mắt xanh, nhìn qua vai, khớp hành động hơn các ô trước. |
| 3.1 | Trang | — | Tóc bạc ngắn, áo tím, không lẫn hai nhân vật khóa. Không thấy lá thư. |
| 3.2 | Trang | — | Cận cảnh tay cầm dây, chưa rõ nút thắt. |
| 3.3 | Trang | — | Nhân vật nhỏ bên phải trong sảnh tối, không thấy mở cửa xanh. |
| 3.4 | Trang | — | Áo tím, tóc dài hơn ô đầu. Vật cầm trong tay chưa giống la bàn. |
| 4.1 | Vắng | — | Sóng, cầu gỗ và hoàng hôn rõ, không người. |
| 4.2 | Vắng | — | Có mặt nước và trời tím, chưa rõ chim biển. |
| 4.3 | Vắng | — | Thuyền đơn trên mặt nước, phù hợp mô tả. |
| 4.4 | Vắng | — | Ánh chiều trên sóng, không thấy đồi rõ. |

## Kết quả QA thật

Thư mục `backups/20261223_112235_40fcc0fbcd/web-2HrCDY` có build.log, renderer.log, requests.jsonl, cast-table.json, cast.png và ảnh trang dưới public/uploads/studio. Không dùng lại ảnh từ lần chạy trước. Lượt web-qQkSSd hết thời gian nạp Torch. Lượt web-rVKy58 phát hiện proxy QA chuyển nhầm POST không có nội dung sang GET. Đã sửa và chạy lại từ đầu.

- Chromium kiểm tra điều kiện duyệt bí danh trùng, chọn hồ sơ theo ID, sửa tên làm mất dấu duyệt và gửi Chap 4 trang. Bốn lần gọi kịch bản trang, 16/16 khung khớp tên, ID ảnh, thứ tự chủ thể và hành động trước bối cảnh, seed, kích thước. 8 khung bật IP-Adapter gồm 2 khung mặt nạ vùng, 8 khung không dùng ảnh. Hai ảnh tham chiếu mới 640×832. Hành vi tiếp tục không viết lại kịch bản cũ đã kiểm tra bằng Vitest.
- Renderer trả tổng 281.303 ms, trung bình 17,58 giây/khung, từ 10,36 đến 29,75 giây, không gồm thời gian chờ ngoài renderer. 6 khung 1152×704, 6 khung 768×768, 3 khung 576×1024 và 1 khung 1152×832. Lấy mẫu 3 giây, đỉnh toàn GPU 7.800 MiB, 74°C. Chưa đạt kỳ vọng tốc độ trong tài liệu huấn luyện. Đúng ánh xạ không bảo đảm đủ đạo cụ và hành động.
- QA exit 0, 10/10 lượt trang chung HTTP 200, tràn ngang 0 px, không PageError hay 5xx. 491 ảnh và 7 trang demo được kiểm tra, dấu kiểm tại nguồn và QA khớp trước và sau. Renderer nhả bộ nhớ HTTP 200. Ba cổng 3098, 8099, 18092 đã đóng. GPU toàn máy còn 351 MiB, 47% lúc 15:26:07, chỉ thấy Brave PID 29484, giữ nguyên ứng dụng người dùng.
