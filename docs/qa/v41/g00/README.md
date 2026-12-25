# G00 · 25/12/2026 · Đạt cổng nền ngoại tuyến

Xem [mốc nền, giới hạn, model, dữ liệu và phương pháp](../baseline.md). Không bật cờ. Không nạp model. Lệnh chạy từ gốc dự án.

```powershell
node scripts/qa/v41-g00.mjs 20261224_110512_7a2ef187da g00
node scripts/qa/v41-schema.mjs 20261224_110512_7a2ef187da
node scripts/qa/v41-fixtures.mjs
```

Cả ba trả 0. Bản web-oMNWNM wJe2P2GGYOQZ8S66W5krf và web-qZHRtP GaZoAIEgOz5XJtDi3yNo8 đều qua tsc, lint 81 cảnh báo cũ, Vitest 368/368 (56 tệp), py_compile 21 tệp AI cùng gpu_host, renderer, face_detector, train, reviewed, unittest AI 18/18 và V4 3/3, build, health, Chromium 10/10 ở 390 và 1366 px và ba vai trò. Lần đầu thiếu tệp V4 do thư mục chạy riêng, đã sao chép train/valid vào bản QA. Một lần kết nối SQL thất bại ở preflight, chạy lại đạt. Prisma báo TLS tắt sau đăng nhập với cấu hình SQL cục bộ hiện tại.

[Đợt 1](aa1.json) và [đợt 2](aa2.json) là GET /translate sau làm nóng trên loopback, 3 vòng × 2 nhánh cùng tắt × 30, tổng 360 lượt thành công. p95 từng nhánh 1,9–3,8 ms và 2,1–3,8 ms. Chênh lệch trong cặp tối đa 1,6 ms, dưới ngân sách 50 ms. Không suy ra tốc độ dịch một chương, mở giao diện hoàn chỉnh hay phát audio.

[Dấu demo](baseline.json) khớp trước/sau. Quyền GET khách 401, tác giả/độc giả/quản trị 200, POST và DELETE thiếu tham số trả 403/403/400 tương ứng. Phiên từ tăng +1/+2/+3, rollback thành công. Kiểm thử bổ sung chuyển lần đọc view đầu sang tên không tồn tại trên SQL QA, hàm getChapterText thực trả nguyên bản và phiên 0. Story.id và StoryGlossary.storyId nvarchar(1000), StoryGlossary.id nvarchar(450), Story.glossaryRevision int.

Không còn job QA, 3098 đã nhả. GPU sau thử 267 MiB, 82% tức thời, Brave PID 33912 còn chạy, chưa về 0 MiB. Chuyển G01. Giữ các cờ tắt ngoài QA.
