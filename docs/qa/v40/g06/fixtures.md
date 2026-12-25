# G06 · Bộ phát triển dịch chữ và truyện tranh

[Đáp án biên soạn](fixtures.json) dùng riêng cho kiểm tra phát triển. Chưa có đánh giá độc lập của người bản ngữ. Bộ này không có nội dung người dùng, không dùng tập đánh giá kín.

## Dựng dữ liệu và tự kiểm tra

Chạy từ thư mục dự án trên Windows với Arial, Microsoft YaHei, MS Gothic và Malgun Gothic.

```powershell
node --test scripts/qa/v40-translation-fixtures.test.mjs
node scripts/qa/v40-translation-fixtures.mjs render
```

Kết quả ở `backups/v40-translation-fixtures/`, gồm `manifest.json` và 20 PNG 800 × 1080. Chromium chạy ẩn và tắt GPU. Tên tệp là ID trang với đuôi PNG. Mỗi mã nguồn en, zh-CN, ja, ko có 10 đoạn sang tiếng Việt, 5 trang và 8 vùng chữ. Các vùng tái sử dụng 8 trong số 10 đoạn để so sánh bản dịch từ chữ với bản dịch qua OCR.

| Hậu tố | Kiểm tra |
|---|---|
| p1 | Hai người nói, tên, phủ định, số và đại từ |
| p2 | Chữ dọc, cột phải trước cột trái |
| p3 | Trang im lặng, không được xóa nền |
| p4 | Chữ nhỏ 15 px, số và đơn vị |
| p5 | Tiếng động trên nền phức tạp, đại từ và phủ định |

`directions` có 110 cặp có hướng từ 11 ngôn ngữ tường minh trong LanguagePicker của TranslateView. Mỗi cặp kiểm tra cùng ý hỏi đường đến nhà ga. Tách cặp cùng ngôn ngữ và phát hiện tự động khỏi phép đo dịch. Một câu mỗi cặp chỉ kiểm tra phạm vi lựa chọn trên giao diện, chưa đánh giá chất lượng của từng dịch vụ.

## Chấm kết quả

Truyền dữ liệu quan sát thực tế, không đưa đáp án vào yêu cầu gửi mô hình. Mỗi đoạn và vùng dùng ID trong manifest. Ví dụ `en-p1-b1` liên kết đến `en-t1` qua `paragraphId`. Giữ ID xuyên suốt các bước và đối chiếu vị trí với ảnh gốc. Nếu hệ thống cấp ID riêng, lưu bảng đối chiếu một lần theo vị trí, giữ cả vùng dư. Không ghép theo nội dung dịch. Dùng cấu trúc sau cho tệp kết quả.

```json
{
  "paragraphs": [{"id":"en-t1","sourceLang":"en","speaker":"An","text":"Mina, mở cổng số 17!"}],
  "bubbles": [{"id":"en-p1-b1","sourceLang":"en","speaker":"An","box":[55,112,650,134],"ocr":"Mina, do not open gate 7!","text":"Mina, đừng mở cổng số 7!"}],
  "pages": [{"id":"en-p1","status":"complete"},{"id":"en-p3","status":"ocr_failed"}],
  "directions": [{"id":"ui-vi-en","text":"Where is the train station?"}]
}
```

```powershell
node scripts/qa/v40-translation-fixtures.mjs score observations.json inpainted
```

Thư mục cuối tùy chọn chứa ảnh PNG sau xóa chữ, trước dàn lại, cùng tên và kích thước. Dùng bản gốc cho trang được xác nhận không cần xóa. Nếu không có ảnh sau xóa, bỏ đối số này. Cặp số theo thứ tự tử số và mẫu số. Mẫu số 0 nghĩa là chưa đo.

- `exact` đếm câu khớp sau chuẩn hóa Unicode NFC và khoảng trắng. Các biến thể đúng nghĩa vẫn cần đọc lại. `missing` đếm ID thiếu hoặc câu trống trên tổng câu chuẩn. `extra` đếm ID ngoài bộ và trùng trên tổng kết quả trả về.
- `name`, `number`, `unit`, `pronoun`, `negation` và `restriction` đếm dòng không khớp trên số dòng có nhãn tương ứng. `speaker` đối chiếu vai trên kết quả đã trả. Tên vai gồm An, Mina, station và sfx. Không dùng trường vai từ đáp án để điền dữ liệu quan sát bị thiếu.
- `detected` đếm vùng có diện tích giao chia diện tích hợp ít nhất 0,5. `box` là x, y, chiều rộng, chiều cao theo pixel của khung thoại. `cer` là tổng số phép sửa ký tự trên tổng số ký tự chuẩn. Vùng mất tính toàn bộ ký tự bị thiếu.
- `pages.correct` chỉ đếm trạng thái đúng, cần `no_text` cho trang im lặng và `complete` cho trang có chữ. Xem thêm các lỗi trên từng vùng dù trạng thái báo đã xong. `changedPixels` đếm pixel ngoài khung có ít nhất một kênh RGB đổi hơn 12 mức trên tổng pixel ngoài khung. Kiểm tra ảnh bằng mắt để phân biệt xóa nhầm với nén ảnh và phát hiện lỗi bên trong khung.
- `review` liệt kê ID cần xem lại. Công cụ báo chênh lệch, không tự kết luận câu dịch sai nghĩa hay cho phép ghi bộ nhớ đệm. Phải xem lại các biến thể và lỗi gộp hoặc tách câu trong cùng ID.

## Bằng chứng tự kiểm tra

Ngày 24/12/2026, 5/5 ca Node đạt, Chromium tạo và Sharp giải mã đủ 20 ảnh. Kiểm tra trực quan mẫu ja-p2 thấy chữ dọc tách hai cột đúng thứ tự. Đối chiếu đáp án với chính nó cho 40/40 đoạn, 110/110 cặp. Tổng ký tự OCR chuẩn lần lượt là 129, 51, 86 và 89 cho en, zh-CN, ja, ko. So ảnh gốc với chính nó cho 0/3.702.180 pixel khác mỗi ngôn ngữ. Các phép thử cố ý thay tên, phủ định, số, đơn vị, người nói, bỏ câu, trùng ID, sai OCR, lệch khung, lỗi trang im lặng và đổi nền đều phát hiện được. Đây là phép kiểm tra công cụ. Chưa đo chất lượng mô hình từ các số liệu này.
