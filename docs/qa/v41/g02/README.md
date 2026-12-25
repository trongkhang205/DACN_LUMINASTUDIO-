# G02 · 25/12/2026 · Đạt chặng A trên QA

Bản web-69HEUu, build fc2VTv6ntsIjAqomLaEHB. RAM trống ban đầu 7.215 MiB. Cùng [mốc và cấu hình model](../baseline.md). Không nạp AI thật. Lệnh cuối cùng đều trả 0.

```powershell
node scripts/qa/v41-g00.mjs 20261224_110512_7a2ef187da g02
node scripts/qa/v41-postflight.mjs 20261224_110512_7a2ef187da
```

Ba ca mới thất bại trước khi có hàm khớp. Bản thử web-rlSLnx hết thời gian chờ chuyển về bản máy. Sau khi đưa nút vào giữa màn hình và kiểm tra điểm bấm không bị che, cùng bản dựng qua 540 lượt, p95 lớn nhất khi trùng trong 1.000 mẫu là 18 ms. Chưa xác định chắc nguyên nhân timeout đầu. Đã sửa phụ thuộc useEffect và thêm hướng dẫn nguồn, sau đó dựng lại và chạy toàn bộ.

## Kết quả cuối

- tsc, py_compile, build, health đạt. Vitest 374/374 trong 57 tệp, Python AI 18/18 và V4 3/3. Lint 0 lỗi, 81 cảnh báo như G00. Chromium 10/10, ba vai trò, kiểm tra lặp lại G01 và các ca G02 đều đạt.
- [Dữ liệu Chromium](memory.json) gồm 3 vòng luân phiên hai nhánh, 30 lần mỗi nhánh mỗi vòng khi sổ đã mở. Đo từ sự kiện nhập đến kiểm tra DOM ở khung hình kế tiếp. 180/180 lần trùng hiện đúng, 360/360 lần không trùng không gợi ý. Không thêm yêu cầu dịch trong 540 lần nhập liên tục. Thử riêng cùng mặt chữ ở 4 mã nguồn và auto đạt 5/5. Đây là kiểm tra chọn khóa, không chấm nghĩa.
- [GET /translate tắt](measure.json) p95 nhóm 6,3–10 ms, bật 6–8,3 ms. Hai tiến trình chạy lần lượt, mỗi bên 180 lượt, chưa đủ để nói bật nhanh hơn. G00 trang tĩnh 1,9–3,8 ms. Chi phí tăng sau đổi sang render động còn trong ngân sách 50 ms của QA cục bộ.

| Số mẫu | p95 trùng theo vòng (ms) | p95 không trùng (ms) | Một lượt chờ bản máy giả lập (ms) |
|---|---|---|---|
| 0 | Không có | 17,2–18,1 | 666,0 |
| 100 | 18,4 / 18,4 / 18,2 | 18,1–18,3 | 666,8 |
| 1.000 | 17,9 / 18,1 / 18,0 | 17,6–18,1 | 683,0 |

- Mỗi câu lạ chờ đủ lâu gọi đúng 1 lần, tổng 3. Số đo cuối bảng gồm hẹn giờ 650 ms, một lần mỗi cỡ. Không tính p95 dịch máy từ các lần này.
- Chọn sớm tránh 1/1 lượt dịch, không ghi câu vào lịch sử. Yêu cầu **Xem bản máy** gọi một lần khi chưa có, chuyển qua lại dùng bản đã nhận. Đáp án trả muộn không thay bản đã chọn. Nháp giữ câu đầu khi đổi nội dung, xóa rồi nạp lại không gợi ý. Đóng sổ ẩn lựa chọn.
- Sao chép và yêu cầu nghe nhận cùng bản sửa với đích vi. Chromium chặn API dịch và TTS, giả lập clipboard và phát âm. Chưa kiểm tra tệp âm thanh, giọng Nhật, độ trễ model, dịch chương hay Studio thật.
- [Dấu hai demo](../g00/baseline.json) trên QA và nguồn trùng sau nghiệm thu. 573 ảnh khớp SHA-256, QA vẫn 53 truyện, 4.156 chương và 8 mục từ điển. 0 job QA, cổng 3098 trống, GPU 0%, 267 MiB, 47°C. Brave PID 33912 còn chạy, không tắt ứng dụng người dùng.

## Quyết định

Dừng ở A. V41_PERSONAL_MEMORY chỉ bật ở tiến trình nghiệm thu riêng đã dừng. [Cách thử và quay lui](../README.md). Chưa bật mặc định hoặc train. Trước quyết định G03–G06, ưu tiên tái hiện lỗi lồng tiếng Nhật với đúng văn bản, locale và giọng thực. Chưa có bằng chứng lỗi nằm ở model dịch.
