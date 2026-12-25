# Lumina V42 · Tiêu chuẩn hình ảnh và kể chuyện bằng khung tranh

Ngày 25/12/2026 · Đề xuất để kiểm chứng · [Kế hoạch và sổ thực hiện](../plans/2026-12-25-lumina-v42.md)

## Quyết định sản phẩm

Ưu tiên P0 là chất lượng tranh của một chương dài khi tác giả dùng Studio trên RTX 4060 Laptop 8 GB và RAM 16 GB. Giữ khả năng chọn trang đơn, Webtoon cuộn dọc, Manga nhiều ô. Tác giả biết trước số khung, thời gian ước tính và trang nào cần duyệt. Tác giả có thể giữ bản cũ khi vẽ lại. Đọc liền hai chương phải hiểu hành động, chủ thể, không gian và thứ tự thoại.

Đợt đầu chỉ khảo sát và vẽ thử riêng năm cảnh. Đủ bằng chứng mới mở rộng sang điều phối khung, quy trình duyệt và kiểm thử chương dài. Giữ V41 ở G02. Dịch, lồng tiếng Nhật, train ngôn ngữ, LoRA hình ảnh, thay checkpoint và xuất bản bản mới nằm ngoài đợt này.

## Những gì đã biết

| Bằng chứng | Kết luận được phép dùng |
|---|---|
| [Script G14](../../../scripts/qa/v40-g14-real-comic.mjs) và [biên bản G14](../../qa/v40/g14/README.md) | 33/33 trang của *Chuyến tàu lúc 0 giờ 17* dùng một ô. Script gọi renderer trực tiếp, tự ghép chữ, gửi Draft 640 × 832, tắt Face Detailer, scale 0,34 khi có ảnh tham chiếu. Trang 8, 31, 32 vẫn gắn nhân vật dù mô tả chủ thể là đồng hồ hoặc tàu. |
| [Luồng Studio](../../../src/lib/studio/chapter-production.ts) và [khách gọi renderer](../../../src/lib/studio/image-gen.ts) | Studio đã có logic bỏ tham chiếu cho cảnh vật và đồ vật, chọn 0,42/0,48/0,56 tùy khung và mặc định yêu cầu tinh chỉnh mặt. Cần kiểm xem renderer thực sự thực hiện bước nào. Có khả năng mô tả hai người đứng tách trái/phải xung đột với cảnh ôm. |
| [Cấu hình trang](../../../src/lib/studio/chapter-rules.ts) và [bộ lập trang](../../../src/lib/studio/page-plan.ts) | Webtoon thường 2 ô, một số trang nhấn 1 ô. Manga tuần thường 5 ô. Cinematic 1 ô. Có khóa chỉnh tay. Luồng chuyển tiểu thuyết riêng trong NovelToComicPanel cần kiểm tra tương thích. |
| Đối chiếu SQL chính ngày 25/12, 6 nhóm chương từ 15 trang | Ngoài 33 trang demo có 62 trang hai khung, một trang đơn và một trang có mảng khung rỗng. 62 cặp ảnh khác byte, trang ghép 860 × 1680. Chưa xác định nguyên nhân trang rỗng. Hai ảnh khác byte vẫn có thể kể cùng một hành động. |
| 3 trang *Phá Vây Hủy Diệt* và 4 trang *Thanh Vân Tử Lôi Kiếm* | Dùng làm mốc về nét mặt, độ sâu, ánh sáng và nhịp đọc. Trang thành phẩm rộng 1120 px so với 720 px của G14. Chưa biết đầy đủ model, seed và thông số gốc. Không suy ngược chất lượng từng khung từ kích thước trang. |
| Báo cáo G14 ghi Hyper-SD 4 bước, mã renderer được đọc ngày 25/12 đặt Draft mặc định 12 bước | Ghi riêng cấu hình lịch sử, yêu cầu gửi đi và kết quả thực trả. Không gắn nhãn chạy lại chính xác nếu thiếu bằng chứng. 144,96 s và 129,47 s là hai lần vẽ 15 trang đơn G14. Chưa có mốc tương đương cho Studio đa khung. |

## Bộ đối chứng cố định

Mở từ Showcase cục bộ khi web chạy. G00 lưu ảnh và dấu kiểm vào kho QA riêng trước khi so sánh. Không tăng lượt xem để thu mẫu. Dùng trang gốc ở tỉ lệ 100% để xem nét, thu cùng chiều rộng để chấm bố cục, kiểm tra điện thoại riêng.

| Tác phẩm được bảo vệ | ID dự án trên SQL chính | Vai trò |
|---|---|---|
| [Phá Vây Hủy Diệt](http://127.0.0.1:3000/showcase?work=348ce9d3-e705-4555-ae68-16de7b09b625) | 348ce9d3-e705-4555-ae68-16de7b09b625 | Trang 1–3, thay đổi góc máy, khung lớn và nét mặt |
| [Thanh Vân Tử Lôi Kiếm](http://127.0.0.1:3000/showcase?work=77913623-5454-4f11-a7e6-a581d3ba68a6) | 77913623-5454-4f11-a7e6-a581d3ba68a6 | Trang 1–4, cảnh rộng, hiệu ứng, độ rõ nhân vật |
| [Chuyến tàu lúc 0 giờ 17](http://127.0.0.1:3000/showcase?work=817374c0-1f13-4e81-a0aa-8a0b5030c7c0) | 817374c0-1f13-4e81-a0aa-8a0b5030c7c0 | 2 chương, 33 trang, 2 nhân vật. Bản công khai trên SQL chính và bản riêng tư cùng ID trên QA cũ có metadata khác nhau. Đối chiếu từng DB với chính nó. |

### Năm cảnh phát triển

| Trang gốc | Phải đọc được từ tranh | Lỗi loại trực tiếp |
|---|---|---|
| [04](../../qa/v40/g14/export/page_04.jpg) | An cầm vé đồng, mặt người rõ, áo mưa vàng | Mặt đen vô cớ, tay và vé nhập nhau |
| [08](../../qa/v40/g14/export/page_08.jpg) | Đồng hồ ga dừng 00:17, trời mưa, không người | Thay bằng mắt, sai giờ. Cho phép vẽ mặt số hoặc kim bằng lớp đồ họa có tọa độ khi đã duyệt |
| [22](../../qa/v40/g14/export/page_22.jpg) | An với băng đỏ cổ tay trái đưa vé đồng tới khe tiếp điện | Ánh sáng che chủ thể, mất thao tác hoặc sai tay |
| [31](../../qa/v40/g14/export/page_31.jpg) | Toàn cảnh đầu tàu dừng trước cầu gãy, thấy quan hệ tàu và cầu | Chân dung thay tàu hoặc tàu đã vượt cầu |
| [33](../../qa/v40/g14/export/page_33.jpg) | An áo vàng và Minh áo xanh ôm nhau trên sân ga lúc sáng | Hai cơ thể nhập một, thừa đầu, mất mặt hoặc sai người |

Giữ riêng trang 01, 07, 09, 15, 17, 20, 25, 27, 30, 32 để xác nhận sau khi khóa cấu hình. Đã xem ảnh gốc nên đây là bộ hồi quy. Bổ sung một kịch bản QA mới gồm hai chương liên tục, cố định trước khi tinh chỉnh, chưa dùng chọn tham số. Không đổi mẫu khó sau khi thấy kết quả.

## Quy tắc chấm đề xuất

- Hai người chấm độc lập nếu có, ít nhất một người ngoài nhóm triển khai để quyết định phát hành. Ẩn tên cấu hình và đảo trái/phải theo seed đã lưu. Cho xem tóm tắt cảnh và chân dung chuẩn. Chấm khung thô trước, trang ghép sau. Hiển thị hai bản cùng kích thước và cho phóng 100%. Nếu chỉ có kiểm tra tự động thì ghi rõ chưa được duyệt mỹ thuật.
- Mỗi tiêu chí chấm 0–4. 0 là sai hoặc thiếu, 1 cần vẽ lại, 2 cần sửa rõ, 3 dùng được, 4 ngang hoặc hơn mẫu chuẩn đã chọn cho tiêu chí. Chênh từ 2 mức hoặc bất đồng lỗi nghiêm trọng thì nhờ người thứ ba phân xử. Lưu điểm từng lượt và nhận xét.
- Điểm khung gồm đúng hành động và chủ thể 30%, hình thể 20%, nhất quán nhân vật và đạo cụ 20%, bối cảnh và góc máy 15%, nét và ánh sáng 15%. Chỉ bỏ mục thực sự không áp dụng theo phiếu chốt trước. Điểm trên 10 bằng 2,5 × tổng điểm có trọng số chia tổng trọng số áp dụng. Lỗi vẽ không có ảnh nhận 0. Báo riêng kết quả lần đầu và sau sửa.
- Điểm trang gồm thứ tự đọc 30%, kể chuyện qua thay đổi góc và hành động 30%, thoại đúng người và dễ đọc 25%, khoảng cách và đường cắt 15%. Tính cùng công thức. Chấm toàn trang theo định dạng. Không trừ điểm cảnh đơn có chủ đích.
- Mục tiêu mở thử nghiệm cho tác giả là trung bình khung và trang đều ≥8/10, từng nhóm cảnh ≥7/10, không còn lỗi nghiêm trọng trên bản duyệt, không mất hoặc đảo lời thoại. Để nói ngang demo cũ, chấm lại cả 7 trang cũ cùng thang trên các tiêu chí so sánh được, báo chênh theo từng bộ. Mức dung sai đề xuất 0,5/10. Thiếu cảnh tương ứng thì ghi chưa đủ căn cứ. Không dùng điểm ước lượng trong hội thoại làm số đo nền.
- Lỗi nghiêm trọng gồm mặt hoặc cơ thể hỏng, nhập người, sai nhân vật, sai sự kiện then chốt, thiếu trang, mất lời, chữ che thông tin bắt buộc. Ghi cả số lỗi trên tổng khung, số lần sửa và số trang bị chặn. So sánh theo cảnh, không coi các seed của một cảnh là các kịch bản độc lập.

## Trải nghiệm và quyền quyết định

1. Tác giả chọn định dạng và chế độ chất lượng độc lập. Xem trước bố cục, số khung và chi phí. Máy không thay số khung đã khóa.
2. Khung thất bại có lý do, ảnh cũ, ảnh đề xuất và hành động giữ, sửa hoặc vẽ lại. Chưa duyệt thì không ghi đè. Tắt tự thử lại mặc định. Quyền xem và sửa tuân theo chủ dự án.
3. Giữ đường chạy cũ khi tắt V42. Chỉ chủ dự án quyết định đổi mặc định, công khai bản mới hoặc thay model. Tất cả ngưỡng là mục tiêu thử nghiệm trước khi có biên bản.
