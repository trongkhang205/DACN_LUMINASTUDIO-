# Implementation Worklog

| Time | Request | Action | Evidence |
| --- | --- | --- | --- |


### Nhật ký Gói 1 — kiểm tra mã

tsc 0 · Vitest 132/132 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm src/components/NovelCard.tsx, D:/MyLocalAIGateway/comic_renderer/server.py và src/lib/studio/image-gen.ts. Bỏ cả cache ảnh trắng IP cũ, dùng lại bốn tensor text CPU cho Face Detailer. Quá 30 giây vẫn nóng thì trả 429 và giữ ngưỡng 76°C. Đã thử 82 → 81 → 77 → 76, TTL và LRU. Helper preencode dành cho vòng trang của Gói 5.

Seed 424242, 4 prompt khác nhau, fast 16 bước 832×640, loại vòng khởi động. A 27,382 s, B gồm preencode 25,663 s (−6,28%), hai lần lặp khi cache nóng 24,810 và 24,844 s. Đỉnh PyTorch reserved 6764 → 6762 MiB. B mã hóa 4 → 0 → 0. RAM khả dụng 4274 → 4421 MiB sau 12 khung, chưa thấy giảm liên tục. Chỉ số RSS nội bộ bằng 0 nên không dùng. So ảnh cùng seed thấy mắt và viền rõ, tư thế tay và biểu cảm khác, không đồng nhất pixel. Chưa đạt mục tiêu −25% trong phép đo này. Phần lớn thời gian nằm ở 16 bước khử nhiễu, Fast vốn chỉ làm nét mặt bằng CPU. Không hạ số bước để lấy điểm tốc độ.


### Nhật ký Gói 2 — kiểm tra mã

tsc 0 · Vitest 136/136 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Đã sửa layout-geometry.ts, page-composer.ts, client-page-composer.ts, page-payload.ts, styles.ts, comic-ai.ts, API pages, one-prompt-comic, novel-to-comic/analyze, NovelToComicPanel.tsx, StudioChapterReaderModal.tsx và v38-chapter-production.test.ts. Phát hiện Sharp tự tính lại % khác làm tròn và hai API chặn dưới 2/3 ô. Dùng chung tọa độ, kiểm tra 860×1360/1680/2280 và rãnh 140 px. 13.500 px giữ một ảnh, 13.501 px thành 12.000 + 1.501 px. Tải nhiều tệp tùy quyền trình duyệt.


### Nhật ký Gói 3 — kiểm tra mã

tsc 0 · Vitest 137/137 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm layout-geometry.ts, image-gen.ts, novel-to-comic/render-panel/route.ts, NovelToComicPanel.tsx, server.py, v38-chapter-production.test.ts. Kiểm tra IP-Adapter thật, seed 424242, 16 bước, ghép Sharp 6 ô. 832×640 mất 7,578 s so với 1024×768 mất 11,961 s (−36,6%, kể cả khác biệt một lần làm nét mặt). 896×704 mất 9,579 s, 960×768 mất 10,399 s. Đỉnh bộ nhớ PyTorch reserved 7608 MiB khi có IP. Đồng tử, viền tóc rõ, cùng dáng tóc/mắt, ngón tay chưa chuẩn cả hai cỡ, không chứng minh đồng nhất tuyệt đối. Sàn số học ưu tiên hơn ví dụ 768×640 chỉ có 491.520 pixel. Ô nhỏ thực dùng 0,586–0,590 MP, Ultra và tắt thích ứng giữ 0,958–1,049 MP. Đã bỏ scale lần hai ở Draft.


### Nhật ký Gói 4 — kiểm tra mã

tsc 0 · Vitest 142/142 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm chapter-rules.ts, chapter-beat-planner.ts, chapter-ai.ts, gemini.ts, chapter-beats/route.ts, ChapterBeatReviewPanel.tsx, NovelToComicPanel.tsx và v38-chapter-production.test.ts. 5 preset sinh 4/4/5/6/6 cảnh. Với Demo 1–3 trang, nhiều cảnh chia sẻ một trang. Webtoon 18 trang, một trang solo cho 35 khung. Mỗi lần sửa nội dung hủy duyệt, quyền project/chap/cast kiểm tra phía máy chủ. Mô hình local dùng một lần generate với keep_alive 0 cho dàn ý.


### Nhật ký Gói 5 — kiểm tra mã

tsc 0 · Vitest 146/146 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm chapter-execution.ts, chapter-production.ts, chapter-worker.ts, image-gen.ts, API chapter-beats, jobs và jobs/[id], ChapterBeatReviewPanel.tsx, ChapterProductionQueueBar.tsx, CreateHubView.tsx, MyWorksView.tsx, v38-chapter-production.test.ts. Dùng StudioRenderJob, khóa SQL UPDLOCK/HOLDLOCK lúc nhận việc, kiểm tra mã phiên trong giao dịch lưu trang, nhịp 15 giây, khôi phục sau 90 giây. Unit test đo một lượt worker tối đa, lỗi trang 3/4 sau hai checkpoint, tiếp tục chỉ trang 3–4, cổng duyệt và điều kiện job cũ. Chưa dùng kết quả mock thay cho nghiệm thu production.


### Nhật ký Gói 6 — kiểm tra mã

tsc 0 · Vitest 150/150 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa và thêm gồm `src/__tests__/v38-chapter-production.test.ts`, `scripts/qa/v38-production.mjs`, các API Studio `projects/[id]`, `merge`, `publish-catalog`, `jobs`, `jobs/[id]`, `chapter-beats`, cùng `chapter-ai.ts`, `chapter-worker.ts`, `chapter-execution.ts`, `chapter-production.ts` và `image-gen.ts`. Minh chứng ở [docs/qa/v38](../../../qa/v38/) và [nhật ký kiểm chứng](../../evidence/). Bản thay đổi [renderer.patch](../../../qa/v38/renderer.patch) lưu chênh lệch của server.py đã áp dụng ngoài thư mục Git.

Rà soát phát hiện một Chap có thể bị xuất bản giữa lúc worker đang ghi trang, khiến các lần lưu kế tiếp bị từ chối. API hiện trả 409 khi còn việc chưa kết thúc. Worker kiểm tra danh sách trang khi tiếp tục và khi hoàn tất, kiểm tra phiên bản trước khi nâng nét, giữ lịch sử hoàn tác và tóm tắt cuối Chap. Khi AI dự phòng chuyển sang Ollama, worker yêu cầu xả renderer trước. Danh sách ưu tiên công việc đang chạy hoặc chờ tiếp tục. Kiểm tra hồi quy V38 có 18 ca. Không đổi schema, không migration, không huấn luyện hay sửa tts_service.py.

## 5. Kết quả nghiệm thu trên máy thật ngày 22/12/2026

Dấu [x] ở các gói ghi nhận phần triển khai và phép thử đã chạy. Hai mục tiêu đo dưới đây vẫn chưa đạt. Chưa đủ điều kiện xác nhận toàn bộ V38 đạt 100%.

- [ ] Tầng Xanh giảm ít nhất 25% thời gian của bốn khung cùng cấu hình. Đo được 6,28%. Đánh giá ảnh bằng mắt chưa chứng minh mức giảm chất lượng bằng 0.
- [ ] GPU toàn máy về 0 MiB. Đã dừng toàn bộ QA, ảnh chụp lúc 19 giờ 10 ghi 0% và 326 MiB. Chỉ còn Brave trong danh sách tiến trình của trình điều khiển. Không đóng ứng dụng người dùng.

### Tốc độ và chất lượng

| Phép thử seed 424242 | Trước | Sau | Nhận xét |
|---|---:|---:|---|
| 4 prompt khác nhau, Fast 16 bước, 832×640 | 27,382 s | 25,663 s | −6,28%, đã tính preencode và loại lần khởi động cả hai phía |
| 4 prompt lặp lại khi cache nóng | 27,382 s | 24,810 và 24,844 s | Khoảng −9,3%, số prompt mã hóa mới là 0 ở mỗi lần lặp |
| Đỉnh bộ nhớ PyTorch dành trước, không IP | 6.764 MiB | 6.762 MiB | Không thấy tăng theo 12 khung của B |
| IP-Adapter 16 bước, cùng seed và ảnh tham chiếu | 1024×768 mất 11,961 s | 832×640 mất 7,578 s | −36,6%, khung lớn có thêm một lần làm nét mặt nên chưa tách riêng tác động của độ phân giải |

Với bốn prompt mới, B vẫn cần mã hóa cả bốn. Cache tiết kiệm thời gian chuyển bộ mã hóa và tính lại embedding, còn vòng khử nhiễu trên GPU vẫn đủ 16 bước. Ảnh đối chứng [Fast](../../../qa/v38/qa_v38_benchmark.jpg) và [IP-Adapter](../../../qa/v38/qa_v38_ip.jpg) giữ viền tóc, mắt và tương phản rõ. Bố cục và tay thay đổi giữa các lần so sánh. Ảnh tham chiếu IP có đỉnh PyTorch reserved 7.608 MiB. Số này khác với tổng bộ nhớ GPU lấy mẫu qua nvidia-smi. Độ phân giải 832×640 dùng để khảo sát gần sàn 520.000 pixel. Ô nhỏ tự động của ứng dụng dùng 768×768, 832×704 hoặc 1024×576.

### Mẫu SQL Server riêng

**Ngọn Đèn Sau Bão · Webtoon V38** nằm trong project `af90d86e-b44f-464d-8284-c72a0f763b51`, ánh xạ một Story tại `/novel/f5d7ead7-9f71-4f46-9c17-ca0c3a59a7d7`. Tài khoản QA là tác giả thường. Script gọi API xuất bản, đặt `isApproved` bằng Prisma cho riêng bản ghi mẫu cục bộ khớp ID, tác giả và tên truyện, sau đó gọi lại API. Không kiểm thử thao tác bấm duyệt của quản trị viên. Các lần đồng bộ đều giữ một Story, hai Chap và 30 URL trang theo thứ tự. Dữ liệu mẫu được giữ lại sau QA.

| Chap | Trang / khung | Thời gian render trung bình mỗi khung | Tổng thời gian job | Trang đầu sau | Đỉnh GPU lấy mẫu | Nhiệt độ cao nhất |
|---|---:|---:|---:|---:|---:|---:|
| Tín hiệu xanh · Draft | 15 / 30 | 7,389 s | 800,898 s | 63,494 s | 7.168 MiB | 75°C |
| Bình minh trở về · Hybrid | 15 / 30 | 8,260 s | 367,321 s | 57,288 s | 7.197 MiB | 75°C |

Thời gian job tính từ tạo hàng đợi tới khi hoàn tất, gồm viết kịch bản, chuyển mô hình, nghỉ giữa khung và ghép trang. Chap 1 gồm khoảng 447 giây từ nhịp cuối đến lúc tiếp tục để thử mất máy chủ và dựng lại bản production. Sau hơn 90 giây, lần kiểm tra tiếp theo đưa job về PAUSED. Lệnh Resume giữ đúng 12 ID, tiếp tục trang 13. Renderer ghi 31 lần preencode và 61 lượt tạo ảnh cho 60 khung lưu cuối cùng do một khung của trang dở đã chạy trước lúc ngắt. Không tính lại trang đã có checkpoint.

Hai Chap có 4 cảnh mỗi Chap. Cả 60 prompt lưu đều bắt đầu bằng locationAnchorEn tương ứng. 58 khung 896×896, hai khung Hero trang 11 Chap 2 ở 1024×1024 mất 18,787 và 16,199 giây. Không dùng khóa nhân vật cho bộ mẫu, nên màu trang phục và diện mạo có thể khác giữa các khung. Nhiệt độ thực chưa chạm 82°C. Đã kiểm tra logic ngưỡng nghỉ bằng chuỗi nhiệt độ mô phỏng. [Số liệu chi tiết](../../../qa/v38/results.json) và [mẫu GPU khoảng 2 giây/lần](../../../qa/v38/gpu.csv).

### Cổng kỹ thuật và E2E

| Kiểm tra | Kết quả |
|---|---|
| TypeScript, Python, Vitest | Cả sáu lần TypeScript và py_compile đều exit 0. Vitest lần lượt 132, 136, 137, 142, 146, 150 ca đạt. Kiểm tra lại cuối cùng 24/24 tệp, 150/150 ca |
| npm run build · next build --webpack | BUILD_EXIT=0, tạo đủ 64/64 trang tĩnh. Có cảnh báo Node DEP0205 và metadataBase mặc định trên localhost |
| Chromium 158.0.8127.88 qua Puppeteer | Production 3000, health 8001 và 8002 trả 200, SQL Server 1433. Lần chạy cuối không PageError, không HTTP 5xx |
| Tạo và đọc trong lúc vẽ | Đổi Manga tuần sang Webtoon, chặn xếp hàng khi chưa duyệt, chỉnh và duyệt dàn ý trên UI. [Beat Sheet](../../../qa/v38/qa_v38_beats1.png) và [mở trang đầu khi job còn chạy](../../../qa/v38/qa_v38_live1.png) |
| Kho tác phẩm | Tách hai trang 29–30 sang Chap tạm rồi gộp lại qua API, giữ ID, Chap và URL. Hủy hộp thoại xóa, chuyển Webtoon/Manga, chuyển Chap, mở [mục lục](../../../qa/v38/qa_v38_toc.png) |
| Tải Chap | Lần đầu cấu hình tải ở cấp Page không nhận tệp. Đổi sang Browser.setDownloadBehavior và đường dẫn Windows chuẩn. Chromium hoàn tất ba JPEG 12.000 + 12.000 + 1.200 px, Sharp giải mã được cả ba, độ lệch chuẩn kênh đỏ >5. Trình duyệt người đọc cần cho phép nhiều tệp |
| Danh mục | Mở từ [BXH](../../../qa/v38/qa_v38_ranking.png), [trang chủ sáng](../../../qa/v38/qa_v38_home_light.png), [trang chủ tối](../../../qa/v38/qa_v38_home_dark.png), [Góc sáng tạo](../../../qa/v38/qa_v38_showcase_dark.png), đọc cả hai Chap. Thử sự kiện lỗi bìa và xác nhận ảnh thay thế tải được |
| V37 và mobile | 390×844, không vượt 390 px tại /create, /my-works, /showcase, /, /ranking, /translate, /studio, /login, /register, /novel/[id] và [/read](../../../qa/v38/qa_v38_mobile_catalog.png). Trang truyện chữ hiện 1.875 phần tử từ cùng audio, không đo chất lượng âm thanh |
| Bảo toàn demo | SHA-256 trước/sau trên project, trang, Chap và nhân vật, loại trừ bộ đếm lượt xem/thích, trùng khớp cả hai. Phá Vây Hủy Diệt 1/3/4 và Thanh Vân Tử Lôi Kiếm 1/4/1 theo Chap/trang/nhân vật |
| Dọn QA | Đã đóng Chromium thử nghiệm, Next, hai Python service, Ollama, dashboard và trình lấy mẫu, xóa tệp mật khẩu tạm. SQL Server vẫn chạy. [nvidia-smi sau dọn](../../../qa/v38/after.txt) |
