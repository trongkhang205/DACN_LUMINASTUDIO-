# L01 · Đánh giá trên tập phát triển ngày 23/12/2026

Giữ 4B mặc định. Chưa đủ cơ sở để thay mô hình. Bộ 500 ca tổng hợp tại `backups/v4/consistency/suite01` có 400 ca phát triển và 100 ca giữ lại. Có 30 đề từ pilot trong tập phát triển, toàn bộ lượt sinh được chạy mới. Các biến thể theo mẫu có tương quan. Chưa duyệt thủ công mọi cặp gần giống. Không suy luận trên 100 ca nghiệm thu.

| Model | Lượt | Kết thúc stop | Đúng cấu trúc trên 168 lượt | Qua kiểm tra tự động cả 3 lần trên 400 ca | p50 / p95 ms |
|---|---:|---:|---:|---:|---:|
| 4B | 1.200 | 1.200 | 125 | 295 | 282 / 844 |
| V3 | 1.200 | 1.197 | 83 | 174 | 360 / 1.296 |
| RC1 | 1.200 | 1.198 | 166 | 305 | 313 / 906 |

Năm lượt bị cắt do giới hạn đầu ra được tính trượt. Bộ kiểm tra dựa vào từ khóa, dữ kiện và định dạng, có thể bỏ sót đảo vai hoặc đánh dấu nhầm từ đồng nghĩa. Chênh lệch RC1 so với 4B trên thước đo này là +2,5 điểm phần trăm. Khoảng bootstrap 95% theo họ trong từng nhóm từ −2,66 đến +9,23. RC1 có lợi thế về định dạng nhưng chưa chứng minh tăng độ đúng nghĩa. Đã tạo 3.600 phiếu ẩn danh và 729 phiếu đối chứng trong l01-dev-01/review. Chưa có kết quả chấm độc lập.

Các lượt nóng/lạnh ghi ở l01-thermal-01, 3 lượt lạnh và 15 lượt nóng mỗi model. Tốc độ nóng 4B 71,71, V3 78,87 và RC1 72,27 token/s. V3 chỉ sinh đủ 128 token ở 5/15 lượt nóng. Toàn máy đạt đỉnh 5.737 MiB, 79°C trong l01-dev-01. Sau khi dỡ model minh họa cho hồ sơ Bảng B, Ollama trống, GPU 0% và 806 MiB toàn máy.

Tại l01-app-01, 20 ca qua hàm POST dịch và 100 ca qua askGemini, cùng trả HTTP hoặc trạng thái bộ thử 200 với ollama:lumina-story:4b. Một lần chạm trần 256 token. Đây là phép đo tại mã ứng dụng cục bộ. Chưa đánh giá toàn tuyến ghi chương hoặc tải đồng thời.

## Mười trường hợp cần rà soát

Ví dụ ở vòng seed 17, ưu tiên theo tác động biên tập. Chưa xếp hạng trên toàn bộ phiếu chấm tay.

| ID | Model | Lỗi và hệ quả |
|---|---|---|
| pilot-11 | 4B | Phà thành xe buýt, sai phương tiện dù đúng giờ |
| pilot-08 | V3 | Chị gái thành sư huynh, sai quan hệ |
| d201 | V3 | Câu mượn bút thành lời xin lỗi, mất ý định |
| pilot-02 | V3 | Chợ thành “Cận thị trường”, sai địa điểm |
| d035 | RC1 | Băng thành tuyết, sai bề mặt đường |
| pilot-23 | 4B | Xe đạp xanh lá thành xanh dương, sai màu khi vẽ |
| d254 | V3 | Mảng thay cho đối tượng panels, bộ đọc không nhận |
| d362 | V3 | Trả mô tả schema thay cho cảnh, thiếu dữ liệu dựng hình |
| d300 | V3 | Thêm diễn biến sáng hôm sau ngoài phạm vi yêu cầu |
| pilot-28 | V3 | Tên truyện vượt bốn tiếng, sai ràng buộc độ dài |

Các tệp manifest, attempts.jsonl, gpu.csv và diagnostics.json nằm trong thư mục đo riêng ngoài Git. Kiểm tra bằng scripts/qa/consistency_metrics.py và scripts/qa/local_pilot_report.py. Chưa đóng gói L01. Không dùng kết quả này để tự đánh dấu L02–L06.
