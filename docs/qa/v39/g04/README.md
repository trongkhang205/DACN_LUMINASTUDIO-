# Gói 04 · Phiên bản nội dung và bản dịch

Ngày 23/12/2026, nhánh `v38-chapter-production`, SQL QA `20261223_112235_40fcc0fbcd`. Bản sao mã nguồn cục bộ 28 tệp ở `backups/g04-revision-code.zip`. Vùng chờ commit giữ nguyên. Chưa chạy migration trên nguồn.

## Các trường hợp đã kiểm tra

- Khi thay ảnh, lỗi sau xóa và lỗi khóa ngoại khi thêm đều hoàn tác tiêu đề, ID ảnh, thứ tự và mốc. Tiến trình mới tiếp tục đủ 2 chương, 4 ảnh, không ghi lại chương một.
- Hai lần chạy migration trong giao dịch trên QA giữ nguyên 36 truyện, 4.143 chương, 34.639 ảnh, 43 bản dịch, 6 thuật ngữ trước khi tạo mẫu. Mã kiểm tra đối chiếu cấu trúc cột cũ ở nguồn trước khi ghi QA.
- SQL Server tăng phiên bản ngay trong giao dịch bằng trigger. Đổi lượt xem và ghi cùng tiêu đề giữ mốc 1. Đổi chữ hoa lên 2, thay nguồn lên 3. Thêm, sửa, xóa thuật ngữ nâng phiên bản từ 1 lên 4. AI và NMT có khóa riêng. Cả hai từ chối ghi V1 sau V2. Thử lại tiêu đề và nội dung trùng bản mới. Xem `backups/g04-db.log`.
- Bản cũ không có cặp phiên bản bị bỏ qua. Giữ nguyên cột dịch chưa xác minh để đối soát thủ công. Khi chưa có view, chỉ đọc bản gốc, bỏ qua ghi cache. Không dùng ngày dịch làm căn cứ ghi đè bản viết tay. Truyện Studio lưu bản Việt trong nội dung gốc.
- `g04-translation-red.log` có 6 ca lỗi trước sửa. `g04-review-red.log` có 2 ca lỗi khi thiếu view và khi bản viết tay có ngày dịch. Kiểm thử biên chế độ AI ở 2.500, 2.501, 5.000 và 5.001 ký tự. Khóa âm thanh xét toàn bộ văn bản. Không dùng biến provider chung giữa các yêu cầu để gắn nhãn kết quả.

## Chạy lại

```powershell
node scripts/qa/v39-content.mjs 20261223_112235_40fcc0fbcd
node scripts/qa/v39-baseline.mjs 20261223_112235_40fcc0fbcd --base-url http://127.0.0.1:3098 --content
```

## Quay lui

Giữ các cột mới, trigger và bảng mốc. Dừng tải trước và ghi dịch khi dùng lại bản cũ. Chỉ đọc nguyên bản nếu chưa xác minh được cặp phiên bản. Không chép dữ liệu QA về nguồn.

## Kết quả kiểm chứng

QA web-5sRHtX, build qn0mpRnscaAspLHHccw8U. TypeScript 0, Vitest 226/226 trong 30 tệp, py_compile 20 + 2, lint còn 3 lỗi và 94 cảnh báo như G03. Chromium đăng nhập thật, giữ phản hồi AI cũ, ghi nguồn và dịch mới, nhận STALE_TRANSLATION khi thả lượt cũ. Đọc lại từ cache đúng tiêu đề và nội dung. Đầu vào TTS đổi từ Bravo sang Delta sau 500 ký tự giống nhau. Tải trước sau khi đổi thuật ngữ và đọc lại không gọi thêm nhà cung cấp. Dịch, Ollama và TTS mô phỏng cục bộ, chưa đo chất lượng âm thanh. Lượt đầu thiếu endpoint /api/tags của mô phỏng và phát hiện chuyển sang NMT. Đã bổ sung và chạy lại. Xem backups/g04-web2.log.

10/10 trang HTTP 200, tràn ngang 0 px, không PageError hoặc 5xx. 491 ảnh, 7 trang demo và dấu kiểm nguồn, QA khớp. QA đã đóng. GPU toàn máy 731 MiB, 47%, Brave PID 29484.
