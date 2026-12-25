# G02 · Kiểm chứng bố cục

- Đầu vào xác định, 15 trang Cinematic = 15 khung, Manga tuần = 75 khung, Webtoon cố định = 30 khung. Thử từng trang với số 1–3 khung Webtoon và 1–6 Manga. Kiểm tra âm với số khung sai, chỉ số sai, Hero ngoài phân cảnh, thiếu trang, hướng và định dạng không hợp lệ.
- PagePlan v2 dùng chung cho kế hoạch, kịch bản, renderer và bộ ghép. Dữ liệu cũ không có pagePlan được tính theo luật cũ. Hybrid chọn Ultra ngay lần vẽ đầu cho khung Hero, tính một lần. Nâng cấp thủ công là yêu cầu riêng.
- Vitest G02 9/9. Ghép JPEG thật bằng Sharp với sáu ảnh màu khác nhau, kiểm tra vị trí sau khi đổi hướng RTL và từ chối nguồn ảnh bị thiếu. Không dùng ảnh màu để kết luận độ chính xác nhân vật. 
- Lệnh node scripts/qa/v40-g02.mjs 20261224_110512_7a2ef187da. Trong Chromium chỉ thay câu trả lời của API tạo dàn ý bằng dữ liệu cố định. Dùng API Studio, SQL và giao diện thực cho các phần còn lại. Không tạo tác vụ GPU từ phép thử bố cục.

web-9Nze0a có 9 ảnh giao diện, tên cinematic, manga_weekly hoặc webtoon_standard kèm -360/-768/-1440.png trong thư mục thử. Kiểm tra đã đổi Manga từ 75 thành 76 khung và chọn hướng phải sang trái. Webtoon 30→29→30 khi đổi hai trang đầu thành một và ba khung. Đã xem ảnh 360 px Manga với trang 1 sáu ô và thứ tự 2–1, 4–3, 6–5 từ trái sang phải.

Bổ sung kiểm thử đường drawPage → dàn thoại → Sharp → đọc lại tệp JPEG. Chạy 15 trang từng kiểu với 15+75+30 khung, mỗi trang Webtoon xen kẽ 1/2/3 khung. Tâm khung giữ đúng màu, thoại không đè hộp mặt giả lập ở giữa. Thay thế khâu tạo ảnh và nghỉ GPU trong bài kiểm thử này. Chưa đánh giá hình tượng nhân vật thật, chờ G13/G14.

Cổng cuối web-WQxtjJ (L50l7Sx1O3leUesy0A1fq) mã 0. TypeScript 0, lint 0 lỗi 88 cảnh báo, Vitest 270/270 (39 tệp), Python 4/4, py_compile 21+3 và build đạt. Chromium 10/10 màn hình, 9 tổ hợp bố cục và viewport, 2 lượt đọc 15 trang. Hai demo khớp trước/sau. 11:44:16 không còn QA GPU, chỉ Brave 371 MiB / 30%.
