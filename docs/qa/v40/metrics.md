# Đường chuẩn V40 · 24/12/2026

Lượt 20261224_110512_7a2ef187da, web-I6VE0J, build 0UxFcUaHzZlpmswpDc_ZS. Máy RTX 4060 Laptop 8 GB. Tại đầu và cuối phép thử web có 5.622 / 5.385 MiB RAM trống, GPU 51°C / 51°C, 3.867 / 0 MiB VRAM, 0% / 0%. Có Ollama riêng trên máy, số liệu là toàn GPU.

## Chromium thật, máy chủ QA ngoại tuyến, tắt cache trình duyệt

Một người, 4 Chap và 16 trang (15 ảnh 860×1680, một ảnh 860×1360), 30 bản ghi khung và một ảnh đơn không lớp. Ảnh màu đồng nhất do bộ thử tạo để kiểm tra đường lưu/đọc, không dùng model hay khóa mặt. Từ fetch đến header 32,2 ms, giải mã ảnh đầu 56,5 ms và đủ 16 ảnh 109,1 ms. Đây là một mẫu tải tài nguyên, chưa phải thời gian người dùng nhìn thấy trang AI. Báo cáo thô trong backups/20261224_110512_7a2ef187da/web-I6VE0J/g00.json.

## Đọc trong lúc Ollama bên ngoài giữ bộ nhớ

V39-load, ba vòng × 30 yêu cầu mỗi mức trên /api/health, /showcase, /ranking. GPU lúc bắt đầu giữ 3.875 MiB, 0% sử dụng. Không suy ra GPU bận liên tục.

| Số luồng | Trung bình p50 | Trung bình p95 | Lỗi |
|---|---|---|---|
| 1 | 7,5 ms | 36,7 ms | 0/90 |
| 5 | 17,2 ms | 48,1 ms | 0/90 |
| 10 | 40,2 ms | 70,3 ms | 0/90 |

## Bấm Đọc trong Kho tác phẩm

web-RJmoAF, build _V32-GX-u5ch1nlLw1gtR, Chromium thật, tắt cache trình duyệt, một lần mỗi kích thước. Bấm nút trên thẻ tác phẩm, đợi phần tử ảnh, giải mã và hai lần requestAnimationFrame. Đối chiếu đúng 15 URL theo thứ tự trong Chap 1. Ảnh tổng hợp dùng đo bố cục và thời gian mở trang đã có, không đo thời gian sản xuất AI.

| Viewport | Có ảnh trong DOM | Ảnh đầu hiện | Kích thước trang CSS |
|---|---|---|---|
| 1366×900 | 38,9 ms | 72,5 ms | 896×1750,3 |
| 390×844 | 14,6 ms | 47,9 ms | 374×730,6 |

Ảnh đầu trên máy tính cao 1,94 lần màn hình khi đọc cuộn liền, phù hợp nhận xét một khung chiếm màn hình. Không kết luận ảnh mất khung từ phép đo bố cục. Đầu/cuối lần đo GPU toàn máy 4.572/4.269 MiB, 38/77%, 51°C, RAM trống 4.473/4.053 MiB. Tài liệu thô và ảnh reader-1366.png, reader-390.png trong thư mục build.

## Cache ảnh và lượt tải lặp lại

web-RJmoAF, v39-load.mjs với --v40-cache. Ảnh QA 16.png lần đầu HTTP 200 và đối chiếu byte 24,26 ms. Gửi lại cùng ETag 30 lần, 30/30 HTTP 304 và thân rỗng, p50 1,18 ms, p95 2,02 ms. Đây là chi phí xác nhận HTTP, không phải cache model. Ba vòng 30 yêu cầu ở 1/5/10 luồng, p50 trung bình 7,4/17,7/39,5 ms, p95 trung bình 36,2/49,5/77,7 ms, 0/270 lỗi.

## SDXL thật, lượt gpu-E9Wlcy

Máy chủ QA riêng. Animagine XL 4.0 Draft, seed 39205, 640×832, 12 bước, CFG 5,2 mặc định, không tham chiếu mặt. Cùng một yêu cầu ở ba lượt. Đơn vị giây. HTTP có cả thời gian chờ, lấy ảnh và nhận phản hồi. Thời gian lưu tính từ lúc gửi yêu cầu, không tính khởi động dịch vụ.

| Lượt | Renderer báo | HTTP | Đến khi lưu JPG |
|---|---|---|---|
| Đầu | 11,888 | 24,678 | 24,689 |
| Lặp lại | 8,858 | 9,166 | 9,167 |
| Đồng thời khởi chạy đo đọc | 4,356 | 4,657 | 4,659 |

Bên đọc chạy 3 vòng × 30 yêu cầu mỗi mức 1/5/10 luồng. P50 trung bình 9,3/32,9/59 ms, p95 trung bình 52,5/77,1/104,7 ms. 0/270 lỗi. Không suy diễn tăng tốc vì chưa kiểm soát đủ tải nền và độ nóng. 41 mẫu trong frames.json, nhiệt 51–77°C, đỉnh toàn GPU 7.411 MiB, RAM trống thấp nhất 35 MiB theo os.freemem, có Brave hoạt động. Cần kiểm tra áp lực RAM và paging trước khi tăng số tác vụ chuẩn bị trước.

**Phát hiện cần theo dõi ở G08** — first.jpg và with-readers.jpg có cùng SHA-256, repeat.jpg khác. Sharp giải mã 1.597.440 giá trị kênh, 1.516.797 khác, sai lệch tuyệt đối trung bình 24,64/255 giữa first và repeat. Đây là sai khác pixel trước tối ưu, chưa xác định nguyên nhân. Không cam kết tái lập bằng seed đơn lẻ. Giữ ảnh gốc khi sửa thoại hoặc nối Chap. Đo kèm phiên pipeline, cache hit, thuật toán lấy mẫu và tải nền trong lần đối chứng.

Trong bài gửi đồng thời sau ba ảnh, Ollama giữ khóa 3.309 ms, Manga chờ 3.375 ms rồi nạp 61.352 ms. Suy luận đầu 53 ms. Renderer chờ 64.969 ms rồi giữ khóa 49.661 ms, gồm cả chuyển tác vụ. Suy luận Manga tiếp chờ 49.859 ms rồi chạy 268 ms. Ollama cuối 3.631 ms. Không dùng các số này làm thời gian dịch cả trang. Kết quả GPU theo log gpu.jsonl, 9 cặp, không chồng lấn. G08 cần đo thêm chi phí nhả Manga khi AI service đang bận.

## Đối chứng G08 (24/12/2026 · web-sxzbRd · gpu-OkEnxK / gpu-eN32yA / gpu-WiLxv2)

- **Cursor prefetch 900 chương (`g08-query-1798121718862.json`, 30 lượt × 3 vòng):** `p50` giảm từ `19,8 / 22,7 / 26,6 ms` xuống **`5,8 / 6,5 / 7,2 ms`** (~3,5×), `p95` từ `39,4 / 79,2 / 47,6 ms` xuống **`33,5 / 21,9 / 27,1 ms`** (Giữ).
- **SDXL + đọc đồng thời (`gpu-OkEnxK`):** `first` `15,873 s` (HTTP `33,833 s`), `repeat` `9,920 s` (`10,394 s`), `with-readers` `4,739 s` (`5,223 s`); đọc 1/5/10 luồng `p50 14,9 / 66,2 / 119,3 ms`, `p95 91,6 / 171,4 / 210,8 ms`, `0/270` lỗi, đỉnh VRAM `6.817 MiB`.
- **Cặp nối tiếp vs song song CPU (`gpu-eN32yA`, 3 cặp đảo thứ tự):** `composeMs` `80,7–185,9 ms`, `writeMs` `1,0–1,7 ms`, cặp 1 `5,414 s` vs `5,167 s`, cặp 2 `4,949 s` vs `4,938 s` (nằm trong dao động GPU → **Loại**).
- **Đo nhiệt kéo dài (`gpu-WiLxv2`, 23 khung SDXL liên tục, 113 mẫu):** `54°C → 82°C`, đỉnh VRAM `7.156 MiB`, RAM trống thấp nhất `395 MiB` → **Giữ nguyên nghỉ `1,5 s` và thermal guard `82°C → 76°C`**.
- Xem đầy đủ quyết định giữ/loại và cổng kiểm chứng tại [g08/README.md](g08/README.md).
