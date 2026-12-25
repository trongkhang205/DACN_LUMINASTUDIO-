# G00 · Đường chuẩn trước thay đổi

## Môi trường

- Nhánh v38-chapter-production, HEAD 47bc546, có thay đổi chưa commit. Bản chụp thực tế của nguồn dùng build nằm dưới backups/20261224_110512_7a2ef187da/web-I6VE0J/src.
- COPY_ONLY, CHECKSUM, RESTORE VERIFYONLY, phục hồi sang LuminaV39_QA_20261224_110512_7a2ef187da, CHECKDB. 552 tham chiếu SQL, 442 đường dẫn riêng, 573 tệp khớp. Bản QA dùng thư mục uploads riêng trong từng bản build.
- Không so dấu kiểm của demo với ngày 23/12 vì dữ liệu trước phiên hiện tại đã khác. Dấu kiểm khi bắt đầu ngày 24/12 theo ID tăng dần là 98a8479be731723cba8b88fc8f990fd763ffd64824af3a317d130696521d6d8c và 791fcbbd8a76a913516fa7554636326f88ec658d9732ab0a79228570faef2b63. Cả hai khớp nguồn và QA trước/sau web-I6VE0J. Bộ kiểm tra V39 bỏ qua lượt xem, lượt thích và updatedAt của dự án.
- Đường chuẩn dùng bản build production riêng, không ghi vào .next của web đang mở. Chỉ dùng mã phiên dưới đây trên máy đã có bản QA này. Không phục hồi đè DB. Nếu mất dữ liệu QA, tạo bản sao mới theo tài liệu V39 và ghi lại ID khác.

## Lệnh tái lập trên PowerShell

```powershell
$qaId = '20261224_110512_7a2ef187da'
npx.cmd vitest run src/__tests__/v40-g00.test.ts
node scripts/qa/v40-g00.mjs $qaId
node scripts/qa/v39-acceptance.mjs $qaId --base-url http://127.0.0.1:3098
node scripts/qa/v39-load.mjs $qaId --base-url http://127.0.0.1:3098
nvidia-smi
# Chỉ khi GPU rảnh, không có hàng đợi sản xuất hay máy chủ QA khác đang chạy
node scripts/qa/v39-gpu.mjs $qaId --v40-baseline
```

Chạy lần lượt, kiểm tra mã thoát mỗi lệnh. Hai lệnh V39 lấy bản build vừa dựng gần nhất. Kiểm tra cổng 3098 đã đóng sau mỗi lượt. Cổng GPU QA 8099, 11439, 18092 và 18093. Lần đo đồng thời sẽ mở riêng 3098. Các tác vụ QA có thư mục khóa riêng, tránh chạy cùng dịch vụ AI khác. Không dừng Ollama của người dùng.

## Bằng chứng

| Phép thử | Kết quả |
|---|---|
| G00.1 | Vitest thất bại do chưa có mô-đun, sau đó 9/9 đạt. Đặt hàm thuần ở src/__tests__/support để dùng chung với bản build chỉ sao chép src. scripts/qa/v40-context.mjs đọc DB_NAME và realpath thực trước khi tạo dữ liệu |
| web-I6VE0J | tsc 0, lint 0 lỗi và 88 cảnh báo, 36 tệp Vitest 255/255, py_compile 21 tệp AI và 3 tệp renderer/host, Python unit 4/4, build 0. Chromium 1366×900 và 390×844 trên studio, create, my-works, showcase, login đạt 10/10. Tổng 7 ảnh trang demo giải mã thành công trong trình duyệt |
| Dữ liệu thử | Hai tác giả QA, một dự án trắng, một dự án có hai nhân vật tên An khác bí danh, Chap 0/1/1,5/2, 15 trang đôi và 1 trang đơn, một truyện chữ được duyệt trên QA. Ngoại tuyến, không dùng GPU. 16 ảnh từ API khớp thứ tự URL SQL |
| Ba vai trò web-I6VE0J | Tác giả, độc giả, quản trị đạt. Chặn xuất bản trống HTTP 422, read=true, translate/render/localAI=false. Đây là kết quả chế độ cô lập |
| Tải web | 270 yêu cầu, 0 lỗi. Xem [số liệu](../metrics.md) và [kiểm kê](../coverage.md) |

Các ảnh đồng màu dùng để đo luồng dữ liệu, không dùng chấm chất lượng nghệ thuật hoặc chứng minh từng nội dung khung.

Lượt web-RJmoAF bổ sung đo nút Đọc. tsc, lint (88 cảnh báo), Vitest 255/255, Python 4/4, py_compile và production build đều mã 0. Chromium 10/10 và hai lượt mở trình đọc đúng 15 URL. Hai demo vẫn khớp dấu kiểm. Đã đóng máy chủ QA. Xem metrics.md. Kiểm kê đã loại middleware khỏi số tuyến HTTP và sửa phân loại quản trị, còn 220 dòng.

## GPU và dọn phiên

gpu-E9Wlcy chạy mã 0. Xem metrics.md, frames.json, gpu.jsonl, g00-complete.json. OCR và pipeline thành công, dịch bóng mẫu qua ollama:lumina-story:4b. 9/9 cặp khóa tuần tự, 0 model QA còn lại. Lượt chờ tự động 13263 hết thời gian vì GPU còn Brave, không khởi động thêm dịch vụ. Kiểm tra 11:22:29 không còn PID 20928, 34560, 24692 hoặc cổng 3098, 8099, 18092, 18093, 11439. GPU toàn máy còn 252 MiB / 60% do Brave, chưa đạt 0 MiB / 0% toàn máy. Giữ nguyên tiến trình người dùng theo mục 6. Không có tiến trình GPU QA còn lại.
