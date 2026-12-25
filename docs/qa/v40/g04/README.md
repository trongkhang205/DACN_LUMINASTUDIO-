# G04 · Tình tiết nguồn, trí nhớ và duyệt kịch bản

## Phạm vi

QA `20261224_110512_7a2ef187da`. Chỉ ghi trên bản sao QA và uploads riêng. Không phát hành. Chỉ sử dụng mẫu tổng hợp. Chưa có điểm nghiệm thu mô hình.

## Đối chứng

- Khi tiếp quản, Vitest G04 trượt 1/4. Bộ chấm bỏ qua mọi cụm có chữ “lost” phía trước, kể cả khi nhân vật đang cầm vật đã mất. Sau khi thêm hai ca, trượt 3/6. Hai nguyên nhân khác là cắt khoảng trắng trước khi tính vị trí và không kiểm tra kiểu JSON trước khi đọc trường của khung.
- Sau sửa, 8/8 bài G04 đạt. Mẫu 25 tình tiết có hai người tên An, phủ định, giờ, số lượng, đổi vai, thương tích, vật mất và một đề mở riêng. Dải ký tự tính theo UTF-16 của chuỗi gốc. Khi đổi nguồn, không áp dụng lại danh sách bỏ của phiên khác. Chỉ tính đã kể khi toàn bộ trang dự kiến của tình tiết đã lưu sau bước duyệt kịch bản. Đây là dấu vết tác giả duyệt, không phải xác nhận nội dung điểm ảnh.
- Đề xuất độ dài và điểm ngắt dựa trên mật độ tình tiết. Tác giả quyết định số trang và phần lược. Giới hạn mỗi đợt 500 tình tiết và 4.500 ký tự nguồn mỗi trang để không âm thầm cắt nguồn. Hãy tách đoạn dài bằng dòng trắng. Mỗi lần nối có bảng riêng trong checkpoint của job.
- Với luồng Studio mới, tác giả có thể sửa tóm tắt, prompt và thoại trước khi vẽ. Job cũ không có trường `review` giữ cách chạy cũ. Chặn phiên cũ theo phiên chương, danh sách trang và thời điểm cập nhật nhân vật. Dữ kiện khóa do tác giả nhập dưới dạng văn bản. Nhận dạng mâu thuẫn ngữ nghĩa tự động còn hạn chế, cần đối chiếu nguồn trước khi duyệt.

## Chạy 4B trên tập phát triển

`node scripts/qa/v39-gpu.mjs 20261224_110512_7a2ef187da --v40-story` trả 0. Xem `gpu-IEedSf/story-dev.jsonl` và `gpu.jsonl`. Launcher QA, Ollama qua 18093, mô hình lumina-story:4b, seed 17, temperature 0,4, context 6144, giới hạn 256 token. Một lượt mỗi ca pilot-16 đến pilot-20 từ dev.jsonl. Không mở tập kín. Dỡ xong còn 0 model QA. Đo văn bản trực tiếp, không đo renderer hoặc tốc độ toàn tuyến.

Điểm theo thứ tự nghĩa, liên tục, nhân vật, hành động, đạo cụ, nhịp thoại. 0 sai, 1 thiếu, 2 đúng. Dấu – là không có tiêu chí áp dụng. Đây là nhận xét phát triển của trợ lý, chưa có người chấm độc lập xác nhận.

| Ca | ms | Dừng | Lượt đọc A | Nhận xét |
|---|---:|---|---|---|
| 16 | 5329 | stop | 2/2/2/2/2/– | Đúng tay, lặp ý, tự thêm chi tiết gối |
| 17 | 829 | stop | 2/2/2/2/2/– | Đúng số tiền sau khi trả |
| 18 | 1502 | stop | 2/2/2/1/–/– | Đúng đảo, chỗ trú thiếu thuyết phục |
| 19 | 3381 | length | 1/1/2/2/1/– | Bị cắt, tự thêm manh mối. Cần duyệt |
| 20 | 958 | stop | 2/2/2/2/2/– | Giữ đuốc và không dùng lại đèn pin |

Không suy ra tỷ lệ chất lượng từ 4 lượt dừng bình thường. Cả 5 đề đều là văn xuôi. Test kịch bản riêng kiểm tra 6 trục, người nói, lỗi gán ảnh theo ID và cơ chế đưa bất đồng ra duyệt.

Lượt đọc B do tác nhân khác chấm trực tiếp trên cùng 5 đầu ra, không nhận điểm A. Trùng ở ca 16, 17, 20. Ca 18 được 1/2/2/1/–/– vì địa điểm nằm trong mô tả cảnh, phần văn xuôi chưa rõ mục tiêu tìm chỗ ngủ. Ca 19 được 1/2/2/2/2/– vì không tiết lộ người gửi nhưng thêm manh mối. Giữ cả hai nhận xét để tác giả duyệt. JSON ca 19 bị cắt nên không đủ điều kiện tự dùng dù một số trục nội dung đúng.

## Kiểm chứng kỹ thuật

`node scripts/qa/v40-g04.mjs 20261224_110512_7a2ef187da` trả 0 ở `web-wK4nAn` và sau thay đổi hàng đợi ở `web-99xLMz`, build `jT_MYPDZ_oWQTi1BY9wOm`. Không dùng .next của web chính.

| Cổng cuối | Kết quả |
|---|---|
| TypeScript, ESLint, build | 0 lỗi, 88 cảnh báo lint, mã thoát 0 |
| Vitest | 41 tệp, 282/282, 15,04 giây |
| Python | 21 tệp dịch vụ AI, gpu_host, server và face_detector biên dịch thành công. 4/4 unittest, 2,169 giây |
| Chromium | 10/10 màn hình, kiểm tra 3 kiểu ở 360/768/1440 px, 25 tình tiết → bỏ 1 còn 24 chờ, đổi cả 3 chế độ. Xem story-360.png, story-768.png, story-1440.png |
| Đọc | 15 trang ở 1366 và 390 px, lần đầu hiển thị 59,7 và 49,5 ms trên ảnh mẫu. G00 ghi 16 trang SQL, 4 Chap, 30 khung |
| Demo | Đối chiếu 2 dự án gốc và QA, 573 ảnh giải mã, khớp 7 trang, trước/sau không đổi |

### Kiểm tra hàng đợi

- `node scripts/qa/v40-g03.mjs 20261224_110512_7a2ef187da` trên `web-99xLMz` trả 0. Chromium với ba vai trò, không có lỗi trang hay HTTP 5xx bất ngờ. Worker thật và dịch vụ ảnh mô phỏng. Ba kiểu đạt 15 → 20 → 30 → 33 trang, 133 số trang duy nhất. Lỗi 503 chủ động ở dịch vụ ảnh đã phục hồi. Không dùng số này làm số liệu render thật.
- Bài bổ sung `v40-g04-script.test.ts` tái hiện khung còn sai người nói sau một lần sửa. Trước sửa worker dừng và không cung cấp trường sửa. Sau sửa giữ thoại, không chọn người nói thay tác giả. Thêm lựa chọn theo cảnh và lời dẫn. Nếu JSON toàn trang không hợp lệ thì dừng trước khi vẽ. Chế độ duyệt thủ công vẫn cần tác giả kiểm tra những mốc không thể nhận diện chắc chắn bằng đối sánh chuỗi.
- `node scripts/qa/v40-g04.mjs 20261224_110512_7a2ef187da` và `node scripts/qa/v40-g03.mjs 20261224_110512_7a2ef187da --story-only` trả 0 trên `web-Bo0I5L` (SVL85r87F9lEqc37VVgBi). 42 tệp, 283/283 Vitest, 4/4 Python, 0 lỗi, 88 cảnh báo lint. Kiểm tra tóm tắt, lời cuối và ghi chú khóa của đúng Chap, chặn một đoạn 4.501 ký tự trước khi gọi AI. Không trang mới nào trước duyệt. Tiếp tục khi thiếu mã duyệt trả 409. Sau khi tác giả sửa trang 16, chọn lời dẫn và duyệt đủ ba trang, nội dung chỉnh có trong SQL. Hủy sau trang 16 giữ trang đó, tình tiết trải ba trang còn chờ. Đổi thứ tự trang nền khiến worker dừng. 47 số trang QA duy nhất.

### Thử giao diện ngoại tuyến

Từ thư mục dự án chạy `node scripts/qa/v40-review-preview.mjs 20261224_110512_7a2ef187da web-IAAgMQ`. Mở `backups/20261224_110512_7a2ef187da/web-IAAgMQ/G04-duyet-thu.html`. Tệp dùng thành phần duyệt của bản dựng, hai trang mẫu và dữ liệu trong bộ nhớ. Sửa tóm tắt và mô tả động tác trang 16, đánh dấu đã đối chiếu, chuyển trang 17, xác nhận lần nữa rồi duyệt thử. Không có kết nối mạng, ghi SQL hay sử dụng GPU vẽ. Chromium đã thử luồng này. Chờ người dùng xác nhận giao diện trước nghiệm thu.

### Bản cuối kiểm tra 24/12

Sau khi tách bộ nhớ vẽ nhanh theo đích và chặn phản hồi muộn, chạy lại v40-g04.mjs và v40-g03.mjs --story-only cùng ID trên web-IAAgMQ (dcQZthCShmjWqOHHNXYaG). Cả hai trả 0. TypeScript, lint (88 cảnh báo), build, py_compile đều trả 0. Vitest 283/283 trong 42 tệp (14,23 giây), Python 4/4 (0,576 giây). Chromium đọc 15 trang ở 1366/390 px sau 60 và 48,3 ms trên dữ liệu giả lập. Ba vai trò, 0 lỗi trang, 0 HTTP 5xx ngoài dự kiến. Chuyển Chap 5 → 1 → 5 không lẫn ghi chú. Lưu chương chữ sai ID, khác tài khoản và sai dự án nhận 409/403/409, không thêm chương. Đã xác minh bản HTML trên Chromium.

Sau lần thử cuối, so riêng hai mã băm nội dung của cả SQL gốc lẫn SQL QA, khớp mốc G03. Hàng đợi QA còn 0 tác vụ chưa kết thúc. Không thấy PID QA hoặc cổng lắng nghe 3098, 8099, 18092, 18093, 11439. GPU toàn máy tại lần đo cuối 419 MiB, 62%, chỉ ghi nhận Brave. Không dừng ứng dụng của người dùng.

G04.7 · human_qa: confirmed · Người dùng đồng ý tiếp tục ngày 24/12. Kiểm thử lại 9/9 ca G04 lúc 14:20. Không coi điểm tự động là nghiệm thu biên tập, không khẳng định AI thật đúng mọi tình tiết. Chưa chạy G05–G14.
