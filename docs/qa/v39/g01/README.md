# Kiểm tra phục hồi Gói 01 ngày 23/12/2026

Mốc Git 47bc54680e53d64f754c1232d41c361c5bbab3f4, nhánh v38-chapter-production, 704 A và 129 M trong index. Web cũ S9KNWNnpIge9qQz45otWa vẫn chạy trên 3000. Ổ D còn khoảng 293 GB khi kiểm kê. Dịch vụ web, SQL, AI, renderer và Ollama giữ nguyên. Nguồn gồm src, prisma, public/uploads, ai-service và hai tệp server.py, face_detector.py tại D:/MyLocalAIGateway/comic_renderer.

## Phục hồi

- Dùng Python 3.12 và sqlcmd thay cho WMIC và script PowerShell bị chặn theo chính sách máy. Tệp batch gọi Python và trả đúng mã lỗi. Không tự xóa bản cũ. BAK nằm trong thư mục sao lưu mặc định của SQL Server, ZIP và manifest trong backups cùng mã. Chưa có bản ngoài máy.
- Lần đối chứng 20261223_112235_40fcc0fbcd dùng COPY_ONLY và CHECKSUM. VERIFYONLY và CHECKDB thành công. Phục hồi toàn quy trình 8.674 ms, riêng SQL 0,091 giây. Kiểm tra 437 tham chiếu trong các cột ảnh và dữ liệu panel, 365 đường dẫn riêng trước, sau backup và trong DB mới. Không thiếu tệp. 491 tệp ZIP đã khớp SHA-256 và giải mã bằng Sharp, gồm 479 JPG, 11 PNG và 1 WebP. Không kiểm tra URL web ngoài máy hoặc cache.
- Hai dấu kiểm theo ID tăng dần bỏ lượt xem, thích và thời điểm cập nhật dự án. Trước và sau QA tại cả hai DB đều khớp. Phá Vây Hủy Diệt có 1 Chap, 3 trang, 4 nhân vật, SHA-256 46e9b14fb132ea8d23863add25372d617de0cdf102ddcecca7141d70133c07e7. Thanh Vân Tử Lôi Kiếm có 1 Chap, 4 trang, 1 nhân vật, SHA-256 791fcbbd8a76a913516fa7554636326f88ec658d9732ab0a79228570faef2b63.

## Cách kiểm tra

```powershell
python -B scripts/qa/v39_backup_test.py
scripts\windows\backup_db.bat
# Dùng mã mới do lệnh trên trả về khi phục hồi lần đầu.
python -B scripts/windows/lumina_backup.py --restore-qa $id
node scripts/qa/v39-baseline.mjs $id --base-url http://127.0.0.1:3098
```

Chỉ chạy dòng cuối nếu bản phục hồi đã tồn tại. Trình kiểm tra từ chối đích khác, xác nhận DB và thư mục thật, từ chối job dở, tách uploads và build, chặn kết nối ngoài của trình duyệt và socket Node khi phục vụ QA. Không bật AI. Tài khoản thử và tác phẩm riêng chỉ tạo trong DB QA. Chromium xác minh 7 ảnh, đăng nhập bằng credentials, mở đúng 5 trang ở hai kích thước, HTTP 200 cả 10, không tràn ngang, không lỗi trang hoặc 5xx. Đã tắt QA. Ảnh chụp nội bộ nằm trong web-SbM8Nw dưới mã bản sao.

TypeScript 0, Vitest 154/154 trong 24 tệp, 3/3 ca sao lưu, py_compile 20 tệp AI và 2 renderer đạt. Build SsZIwDZ-eDmuehlpJcSlS tạo 64/64 trang. Lint còn 3 lỗi và 94 cảnh báo ở mốc ban đầu. GPU sau QA là 7.147 MiB, 93%, Python PID 30356 và 10552 trong lúc chạy V4 riêng. Không dừng dịch vụ ngoài QA.

## Phạm vi thay đổi

scripts/windows/backup_db.bat, lumina_backup.py, scripts/qa/v39_backup_test.py, v39-baseline.mjs, v39-browser.mjs, v39-offline.cjs và exclude backups trong tsconfig. Muốn quay lại chỉ cần ngừng dùng runner QA, giữ nguyên bản sao. Không chạy reset, seed hoặc phục hồi vào DB gốc.
