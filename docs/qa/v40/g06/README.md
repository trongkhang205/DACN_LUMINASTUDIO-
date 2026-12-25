# G06 · Dịch văn bản và truyện tranh

Ngày 24/12/2026, SQL QA 20261224_110512_7a2ef187da. Người dùng ủy quyền tự duyệt. Đã đọc đối chiếu [đáp án](fixtures.json) với 40 câu nguồn và 11 cách hỏi nhà ga. Đây là bộ phát triển tổng hợp, không dùng làm kết quả khảo sát hay đánh giá kín.

## Đo dịch cục bộ

[Phương pháp chấm](fixtures.md) · [Dữ liệu đo](../../../../backups/20261224_110512_7a2ef187da/gpu-qoUoIs/translation.json) · [Kết quả](../../../../backups/20261224_110512_7a2ef187da/gpu-qoUoIs/scores.json) · [So sánh hai bản](../../../../backups/20261224_110512_7a2ef187da/gpu-qoUoIs/web-SFEo3u-replay.json)

RTX 4060 Laptop 8 GB, lumina-story:4b, 1 tác vụ GPU, không dùng dịch vụ ngoài. 126 cặp vào/ra cùng vé không chồng lấn. 40 đoạn qua translate-batch, 20 trang 800×1080 qua process-page, 110 cặp chữ ngắn chia theo đích, nguồn tự nhận diện. Có 42/110 chuỗi trùng đáp án. Không suy ra tỷ lệ đúng nghĩa từ số trùng nguyên văn.

| Nguồn | Đoạn trùng nguyên văn | Vùng giao ≥50% IoU | Sửa ký tự OCR / ký tự chuẩn | Thiếu bóng | Bóng trùng nguyên văn | G00 giữ gốc | G06 giữ gốc do lỗi |
|---|---|---|---|---|---|---|---|
| Anh | 2/10 | 4/8 | 21/129 | 0/8 | 2/8 | 0/5 | 1/5 |
| Trung | 4/10 | 2/8 | 14/51 | 0/8 | 2/8 | 0/5 | 1/5 |
| Nhật | 2/10 | 5/8 | 73/86 | 0/8 | 0/8 | 0/5 | 4/5 |
| Hàn | 0/10 | 5/8 | 82/89 | 1/8 | 0/8 | 0/5 | 4/5 |

- G00 không có điểm dịch cùng mẫu. Đã đưa cùng kết quả AI qua mã scan của web-I6VE0J và web-SFEo3u, tái tạo khung dữ liệu theo ID và dùng ảnh đầu ra thật. Ca im lặng gắn no_dialogue theo bộ mẫu. Đây là so sánh quyết định trả ảnh ở máy chủ với ngôn ngữ nguồn chỉ định. Tự phát hiện ngôn ngữ có thể khác. Không kết luận chất lượng mô hình tăng.
- Số điểm ảnh thay đổi ngoài vùng chữ trên 3.702.180 điểm mỗi ngôn ngữ lần lượt là 81.199, 81.215, 81.086 và 81.186. Riêng trang im lặng mỗi bộ cũng có 10.316 điểm khác do mã hóa ảnh. Không quy tất cả cho xóa nhầm. Trình đọc dùng URL gốc cho trang im lặng.
- Không có vùng thừa trong 31 quan sát. 31/31 bóng không trả nhãn người nói để so, khác với 40/40 đoạn có sẵn nhãn được truyền qua. Không chứng minh được khả năng tự nhận người nói. Xem chỉ số tên, số, đơn vị, phủ định và đại từ từng ngôn ngữ ở scores.json. Ví dụ “hai” và “2” có thể cùng nghĩa. “Ga xuất phát là 00:17” sai nghĩa dù đúng số. Câu ko-t9 trả nguyên tiếng Hàn. Ảnh ja-p5 mất phủ định trong OCR. Đã chặn ảnh này trong kiểm thử hồi quy. Cảnh báo bản dịch máy và cho đối chiếu bản gốc. Không tự phê duyệt ngữ nghĩa.

## Kiểm tra và khôi phục

- Thử hẹp ban đầu lỗi thiếu translation-quality. Bốn ca OCR thực đều đỏ trước khi thêm kiểm tra chữ vụn và độ dài bất thường. Chế độ chỉ cục bộ nhận cả 1 và true. Các test giả lập NMT và cloud chỉ bật trực tuyến với fetch giả. Bản QA web-xw7Art phát hiện 5 ca chưa tách cấu hình, đã sửa và chạy lại.
- Đoạn có ID theo chương, phiên gốc, từ điển và thứ tự. Bản thiếu giữ nguyên văn bản gốc. Phản hồi thiếu xác nhận cuối không được coi là thành công. Khi phiên thay đổi, loại kết quả cũ. Cache SQL chỉ dùng lại khi khớp dấu kiểm đầu ra và cấu hình trong tiến trình hiện tại. Đổi tiến trình có thể làm tăng lần dịch. Không dùng lại cache cho yêu cầu chỉ định nguồn. Mô hình thực tế sau chuyển nhà cung cấp không được đo bằng tên cấu hình.
- Ảnh được đọc lại để kiểm tra phiên, có thêm chi phí mạng. Bỏ chỉ mục tự động cũ thiếu phiên, giữ bản phát hành thủ công. Khi quét lại trang có OCR hợp lệ chỉ gửi vùng lỗi. Nếu nhận dạng hỏng thì quét lại trang. Lỗi giữ đường đọc gốc. Quay lui bằng bản ứng dụng web-DCJq3d và giữ các tệp nguồn, không xóa SQL hay cache thủ công.

## Lệnh kiểm tra

~~~powershell
node --test scripts/qa/v40-translation-fixtures.test.mjs
node scripts/qa/v40-translation-fixtures.mjs render
node scripts/qa/v39-gpu.mjs 20261224_110512_7a2ef187da --v40-translation
node scripts/qa/v40-translation-score.mjs 20261224_110512_7a2ef187da gpu-qoUoIs
node scripts/qa/v40-g06.mjs 20261224_110512_7a2ef187da
node scripts/qa/v39-acceptance.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098 --g06-reader
node scripts/qa/v40-translation-replay.mjs 20261224_110512_7a2ef187da gpu-qoUoIs web-SFEo3u
~~~

## Cổng bản web-SFEo3u

Build RnmWUouEz3M4I82a-I1PZ. TypeScript, biên dịch Python, lint và build trả 0. Lint còn 82 cảnh báo, giảm 6. Vitest 331/331 trong 46 tệp, 11,90 giây. Python 7/7, 0,062 giây. Node 5/5. Chromium 10/10 và 3 vai trò. Ca mô phỏng dịch lỗi không có 100%, không có dòng SQL được ghi. Đã thử thay nguồn giữa luồng, đổi từ điển, hủy một người dùng chung, thử lại đúng trang 1 trong 2 trang, xét riêng trang im lặng. Không ghi nhận trả nhầm phiên hay lưu bản thiếu trong những ca này. [Ảnh trang lỗi](../../../../backups/20261224_110512_7a2ef187da/web-SFEo3u/g06-partial.png).

Chấp nhận theo phương án giữ gốc và cảnh báo, tắt tái sử dụng không có bằng chứng phiên. Cảnh báo ngữ nghĩa ở mức bản dịch, không phải phát hiện tự động mọi từ sai. Giữ giới hạn OCR nói trên cho nghiệm thu G13. Hai demo SQL chính và QA khớp, 0 dự án/truyện QA Acceptance, GPU 0%, 415 MiB chỉ thấy Brave 25372 và 33912, 0 mô hình QA còn nạp.
