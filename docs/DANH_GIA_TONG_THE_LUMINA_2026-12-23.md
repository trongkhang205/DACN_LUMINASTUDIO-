# Đánh giá LuminaNovel và Lumina Creative Studio

Ngày 23/12/2026 · Mã đang có trong thư mục làm việc · Build `S9KNWNnpIge9qQz45otWa`

## Kết luận

Lumina có đủ chiều sâu cho một đồ án trình diễn. Người dùng có thể đọc, dịch, nghe, tạo truyện, biên tập và xuất bản trong cùng hệ thống. Phần có giá trị kỹ thuật cao nhất là khả năng lưu tiến độ theo trang và tiếp tục công việc dài trên GPU 8 GB. Điểm yếu lớn nhất là tính nhất quán khi tác giả thay đổi một tác phẩm đã có dữ liệu.

Tôi đề nghị tiếp tục demo có kiểm soát, tạm tránh đồng bộ lại truyện sau khi chèn hoặc tách Chap đã đăng. Trước khi mời nhiều tác giả dùng chung, cần chứng minh ba việc bằng dữ liệu thử riêng. Mỗi Chap giữ đúng nội dung và định danh sau khi biên tập, hủy một tác vụ phụ vẫn giữ bản hoàn chỉnh, và khôi phục được cả SQL lẫn ảnh trên máy khác.

## Phạm vi và mức độ chắc chắn

- Đã thống kê 262 tệp TypeScript/TSX trong `src`, khoảng 71,5 nghìn dòng kể cả kiểm thử, chú thích và dòng trống, 79 tệp API `route.ts` và 26 model Prisma. Đã đọc có chọn lọc các luồng chính, mã Python liên quan, launcher Windows, kịch bản QA và hồ sơ V38. Đây là rà soát theo rủi ro, chưa kiểm tra từng dòng của mọi tệp.
- **Tái hiện** nghĩa là chạy hàm hiện tại với đầu vào cụ thể. Các ca xuất bản và hủy dùng hàm xử lý API thật với lớp dữ liệu giả lập trong bộ nhớ. Các phép thử này chứng minh quyết định của mã, chưa chứng minh cơ sở dữ liệu thật đã bị ảnh hưởng.
- **Đọc mã** nghĩa là có đường đi dẫn tới rủi ro. Chưa đo tần suất hay khẳng định đã xảy ra trên máy người dùng.
- **Hồ sơ cũ** là số liệu thực nghiệm của dự án ngày 22/12 hoặc lần kích hoạt web trước lượt đánh giá. Chưa chạy lại toàn bộ E2E có đăng nhập, dựng Chap GPU mới, kiểm thử tải, phục hồi SQL hoặc đánh giá bảo mật chuyên sâu. Không ghi vào hai dự án demo.

## Kết quả kiểm tra

| Hạng mục | Kết quả | Diễn giải |
|---|---|---|
| TypeScript, Vitest | `tsc --noEmit` đạt, 154/154 ca trong 24 tệp, 1,41 giây | Chưa bao phủ hết thao tác sửa dữ liệu đã xuất bản |
| ESLint | 3 lỗi, 94 cảnh báo, exit 1 | 2 lỗi React refs, 1 lỗi liên kết. 24 cảnh báo phụ thuộc hook, 36 biến chưa dùng, 31 cảnh báo ảnh và 3 cảnh báo khác |
| Python | 20 tệp AI Service qua `py_compile`, 2 tệp renderer biên dịch trong bộ nhớ | Cú pháp đạt. Chưa đo độ chính xác OCR, dịch hoặc giọng đọc |
| Môi trường AI | `pip check` báo 3 phụ thuộc thiếu theo metadata. Import Kokoro, Piper và RapidOCR thành công | Máy dùng `onnxruntime-gpu 1.24.4` có CUDA, còn `requirements.txt` khai báo DirectML. Cần thử cài lại trên môi trường sạch |
| Web trong lần kích hoạt trước | Build đạt 64/64 trang tĩnh. Chrome 158 mở 5 đường dẫn ở 1366 và 390 px, cache tắt, 10/10 HTTP 200, không tràn ngang, không lỗi JS hoặc 5xx | Kiểm tra tải trang ở trạng thái khách. Chưa chứng minh người dùng hoàn thành được công việc bên trong |
| JavaScript ban đầu | Ước tính gzip cho `/login` 254 KiB, `/studio` 288 KiB, `/create` 346 KiB, `/my-works` 282 KiB | Cộng tệp script duy nhất có trong HTML build, nén bằng Node. Đây là mốc đối chiếu, chưa phải dung lượng truyền thực hay thời gian tải |

## Những phần nên giữ

- **Studio** có bước duyệt phân cảnh, lưu kịch bản và trang, kiểm tra phiên bản trước khi nâng nét, lưu ảnh chụp trạng thái cũ. Worker dùng giao dịch SQL để nhận việc, kiểm tra quyền ghi của lượt chạy hiện tại và lưu cùng lúc trang với tiến độ. [Worker](../src/lib/studio/chapter-worker.ts) và [các giai đoạn](../src/lib/studio/chapter-execution.ts).
- **Đọc và dịch** có tách cache bản dịch theo ngôn ngữ, chế độ AI, tải trước, bộ kiểm thử karaoke, lịch sử và chỉ mục dữ liệu. Bảng xếp hạng giới hạn số dòng theo từng nhóm và có cache. [Bảng xếp hạng](../src/app/ranking/page.tsx) và [schema](../prisma/schema.prisma).
- **Đo GPU** có đối chứng, số đo trước và sau, cả kết quả chưa đạt mục tiêu. [Hồ sơ V38, mục 5](KE_HOACH_V38_CHUAN_HOA_SAN_XUAT_CHAP_VA_TOI_UU_GPU.md) ghi nhận phục hồi sau gián đoạn, giữ 12 ID trang và tiếp tục từ trang 13. Đây là điểm đáng trình diễn trước hội đồng.

## Ưu tiên 0 · Bảo toàn tác phẩm trước lần đồng bộ tiếp theo

### 1. Chèn Chap giữa hai Chap đã đăng có thể trỏ hai Chap vào cùng bản ghi

**Tái hiện.** [Hàm xuất bản](../src/app/api/studio/projects/%5Bid%5D/publish-catalog/route.ts#L159) đánh số lại theo vị trí. Khi Chap mới chưa có ID liên kết, hàm tìm bản ghi cũ theo số thứ tự. [Hàm tách Chap](../src/app/api/studio/projects/%5Bid%5D/chapters/route.ts#L260) cho phép chèn 1.5. Studio lưu số thực, Kho Chính lưu số nguyên. Vấn đề nằm ở việc dùng vị trí để suy ra danh tính.

| Dữ liệu thử | HTTP | Số Chap API báo đã đồng bộ | Kết quả trong bộ nhớ |
|---|---|---|---|
| A, B đã đăng | 200 | 2 | A và B giữ hai ID riêng |
| A, X mới chèn, B đã đăng | 200 | 3 | Chỉ có 2 ID. X và B cùng trỏ vào ID của B. B ghi lại nội dung sau X |
| Chỉ một Chap nháp có ảnh đã ghép | 200 | 0 | Mã vẫn yêu cầu tạo Story và bật `isPublic` |

Đường xử lý ảnh xóa danh sách ảnh cũ rồi ghi lại cho từng ID. Giao dịch SQL vẫn có thể hoàn tất khi ánh xạ sai về nghiệp vụ. Đây là lỗi đồng bộ bản đọc, chưa có bằng chứng mất trang gốc Studio.

**Đề nghị** lập danh sách Chap đủ điều kiện trước khi ghi, chặn tập rỗng, bảo toàn ID đã liên kết, cấp ID riêng cho Chap mới và đổi thứ tự theo hai bước trong giao dịch để tránh trùng khóa. Quy định rõ cách xử lý Chap bị gộp hoặc rút khỏi bản xuất bản. Kiểm tra dữ liệu cũ ở chế độ chỉ đọc trước khi thêm ràng buộc.

**Nghiệm thu** với A, X, B phải có ba ID khác nhau, đúng ảnh theo thứ tự, liên kết cũ A/B vẫn mở đúng nội dung. Đồng bộ lần hai không phát sinh bản sao. Thử thêm mở đầu, ngoại truyện, tách, gộp, đổi thứ tự, nháp toàn bộ và lỗi giữa giao dịch.

### 2. Hủy nâng nét làm thay đổi trạng thái Chap đã hoàn tất

**Tái hiện.** [API tác vụ](../src/app/api/studio/jobs/%5Bid%5D/route.ts#L61) dùng lại tác vụ đã hoàn thành để nâng một trang. Với hai trang đã xong, trang 1 chờ nâng nét, hủy trả 200 và yêu cầu ghi `CANCELLED` cho tác vụ, `DRAFT` cho Chap. [Hàng đợi](../src/components/studio/ChapterProductionQueueBar.tsx#L68) có nút hủy trong trạng thái này. Xuất bản lọc bỏ nháp. [Worker](../src/lib/studio/chapter-worker.ts#L24) lại cần nháp trống để bắt đầu lượt sản xuất mới.

**Đề nghị** tách trạng thái tác vụ nâng nét khỏi trạng thái nội dung. Hủy nâng nét phải giữ Chap hoàn chỉnh và phiên bản trang đã lưu. Với lượt sản xuất bị hủy giữa chừng, cho người dùng chọn tiếp tục hoặc giữ bản dở để biên tập và giải thích rõ ảnh hưởng.

**Nghiệm thu** hủy khi chờ, đang vẽ và sau khi xong một phần. So sánh ID, thứ tự, ảnh, trạng thái và khả năng xuất bản trước và sau.

### 3. Chưa có bằng chứng phục hồi trọn bộ ở mốc hiện tại

**Đọc mã và kiểm tra máy.** [Script sao lưu](../scripts/windows/backup_db.bat#L10) lấy thời gian bằng `wmic`, lệnh không tìm thấy trong PATH của phiên này. Tên máy SQL được ghi cố định. Trong `backups/` thấy cặp BAK và ZIP ngày 01/12, chưa xác minh có bản mới ở nơi khác. Tệp mã sao chép trong các thư mục QA không chứng minh có thể phục hồi dữ liệu.

**Đề nghị** dùng thời gian PowerShell, cấu hình máy chủ theo môi trường, kiểm tra lỗi SQL và ZIP độc lập. Giữ bản sao ngoài máy. Thử phục hồi vào SQL và thư mục ảnh độc lập, so số Chap, trang, nhân vật, đường dẫn ảnh và nội dung của hai demo. Chỉ coi là đạt khi mở đọc được từ bản phục hồi.

## Ưu tiên 1 · Độ đúng và độ ổn định

| Khu vực | Bằng chứng và tác động | Cách cải thiện và kiểm tra |
|---|---|---|
| Nhận diện nhân vật | **Tái hiện** ở [chapter-production.ts dòng 47–55 và 126](../src/lib/studio/chapter-production.ts#L47). Với An đứng trước Minh An, cả Trang lẫn Minh An nhận ảnh An. Hai tên có cùng từ cuối cũng có thể trùng | Dùng ID từ danh sách nhân vật. Ưu tiên khớp chính xác toàn bộ, sau đó bí danh duy nhất. Nếu mơ hồ, để tác giả chọn. Đảo thứ tự nhân vật mà kết quả vẫn giữ nguyên |
| Lời thoại | **Tái hiện** ở [dòng 61–82](../src/lib/studio/chapter-production.ts#L61). “Chỉ còn một cách: chạy ngay!” mất vế đầu. “Khung 1 (Góc máy thấp)” trở thành người nói | Ưu tiên trường người nói riêng, bỏ tiêu đề trước khi xét lời dẫn, chỉ tách khi có bằng chứng rõ. Thử cả câu có giờ, dấu hai chấm, nhân vật có danh xưng và lời kể |
| Kiểm chứng AI | **Tái hiện** [hàm khóa bối cảnh](../src/lib/studio/chapter-beat-planner.ts#L71) nối bối cảnh cuối prompt. [Vitest](../src/__tests__/v38-chapter-production.test.ts#L60) yêu cầu có chứa, [QA V38](../scripts/qa/v38-production.mjs#L243) yêu cầu bắt đầu bằng bối cảnh. Cùng một mẫu đạt điều kiện đầu và trượt điều kiện sau | Chốt quy tắc ưu tiên chủ thể, bối cảnh và cắt prompt. Kiểm tra prompt thực gửi đi. Dùng mẫu mới có hai nhân vật khóa, phản diện và phong cảnh |
| Nhập lại truyện tranh | **Đọc mã** [CrawlJobManager](../src/services/CrawlJobManager.ts#L1336) thay ảnh bằng hai lệnh xóa và thêm riêng ở cả nhánh chính và dự phòng. Trạng thái công việc lưu trong Map của tiến trình | Kiểm tra ảnh mới trước, thay toàn bộ ảnh mỗi chương trong một giao dịch. Mô phỏng lỗi khi thêm ảnh, xác nhận ảnh cũ vẫn đủ. Lưu tiến độ nhập để tiếp tục sau khi khởi động lại |
| Bản dịch cũ | **Đọc mã** [cache](../src/lib/chapter-translation-cache.ts#L22) tra theo chương và khóa ngôn ngữ/chế độ. [Xuất bản truyện chữ](../src/app/api/studio/projects/%5Bid%5D/publish-catalog/route.ts#L105) có thể sửa nội dung trên ID cũ. Chưa thấy kiểm tra phiên bản nguồn trong khóa | Gắn phiên bản nội dung và từ điển khi lưu dịch. Dịch, sửa nguồn, mở lại cùng ngôn ngữ, xác nhận không lấy bản cũ kể cả khi bản dịch cũ hoàn tất muộn |
| Khởi động và hàng đợi | **Đọc mã** [API jobs](../src/app/api/studio/jobs/route.ts#L27) gọi phục hồi và đánh thức worker khi nhận yêu cầu. Sau khi web khởi động lại, việc đang chờ có thể nằm yên đến lúc có yêu cầu mới. Một payload cũ không hợp lệ có thể làm hỏng cả danh sách khi parse | Thêm tiến trình tiêu thụ hàng đợi hoặc cơ chế đánh thức khi khởi động, tiếp tục dùng khóa SQL. Tách lỗi từng bản ghi. Thử restart với trình duyệt đóng, phân biệt việc chờ với việc đã tạm dừng |
| Báo sẵn sàng | **Quan sát lần bật trước** [health](../src/app/api/health/route.ts#L42) từng trả `ok` khi renderer chưa sẵn sàng vì trạng thái chung dựa trên SQL. [Launcher](../start_production.bat#L79) kiểm tra web và AI. [Script dừng](../stop_production.bat#L17) dừng cả nhóm tiến trình theo tên hoặc cổng | Hiển thị riêng khả năng đọc, dịch, vẽ và chạy AI cục bộ. Quản lý đúng tiến trình của Lumina. Build ở thư mục phát hành riêng, xác minh rồi chuyển phiên bản, giữ phương án quay lại |

## Ưu tiên 2 · Trải nghiệm và chi phí vận hành

### Người sáng tác

Ảnh [mobile](qa/v38/qa_v38_mobile_create.png) và [desktop](qa/v38/qa_v38_beats1.png) của V38 cho thấy cùng màn hình có cấu hình 15–25 trang cho Chap và lựa chọn 1–5 trang cho luồng tạo nhanh. [Mã giao diện](../src/components/studio/NovelToComicPanel.tsx#L2028) đặt cả hai gần nhau. Ước lượng thời gian bên dưới dùng số trang của luồng tạo nhanh. Người dùng có thể hiểu nhầm đang tính cho cả Chap.

Nên chọn **Tạo trang nhanh** hoặc **Sản xuất Chap** trước khi cấu hình. Hiển thị số trang, số khung, nhân vật, chất lượng và thời gian dự kiến ngay bên nút tương ứng. [Bảng duyệt](../src/components/studio/ChapterBeatReviewPanel.tsx#L99) cho sửa tiêu đề, bối cảnh và thoại, nhưng chưa cho duyệt trực tiếp dàn nhân vật mỗi cảnh. Nên thêm bước sửa nhân vật và cảnh báo tên mơ hồ trước khi dùng GPU. Giữ bản dàn ý đã sửa khi đổi tab hoặc tải lại.

### Độc giả

[Trình đọc](../src/views/ChapterReadView.tsx#L687) lưu đoạn hiện tại bằng localStorage. [API lịch sử](../src/app/api/user/history/route.ts#L40) nhận chương và thời điểm, trong khi schema đã có `scrollPosition`. Đồng bộ vị trí theo tài khoản để chuyển thiết bị, ưu tiên lưu đoạn hoặc trang ổn định thay vì tọa độ pixel. Thử đổi cỡ chữ, đổi thiết bị, hai tài khoản dùng cùng trình duyệt và tiếp tục sau khi mất mạng.

### Dữ liệu và tốc độ

[API dự án](../src/app/api/studio/projects/route.ts#L38) lấy toàn bộ dự án, nhân vật, trang, Chap và nội dung truyện chữ. [Hàng đợi](../src/components/studio/ChapterProductionQueueBar.tsx#L17) hỏi tiến độ mỗi 4 giây. Khi trạng thái hoặc số trang thay đổi, màn hình tải lại danh sách. Đọc trực tiếp cũng lấy danh sách đầy đủ rồi lọc phía trình duyệt. Không phải cứ 4 giây là toàn bộ thư viện được tải lại.

Tách danh sách tóm tắt có phân trang, chi tiết một tác phẩm và trang mới của một Chap. Tránh tải nội dung tiểu thuyết khi chỉ cần thẻ bìa. Đo kích thước phản hồi, số truy vấn và độ trễ p95 với 1, 10, 100 dự án thử. Kích thước phản hồi cho việc đọc thêm một trang phải độc lập với số tác phẩm khác.

### GPU và chất lượng AI

Hồ sơ ngày 22/12 cho thấy Webtoon Hybrid 15 trang, 30 khung mất 367,321 giây. Trang đầu xuất hiện sau 57,288 giây, đỉnh GPU lấy mẫu 7.197 MiB, 75°C. Mẫu Draft 800,898 giây bao gồm khoảng 447 giây thử gián đoạn. So hai tổng thời gian trực tiếp sẽ sai lệch. Hai Chap không khóa khuôn mặt. Thử nghiệm cache bốn prompt nhanh hơn 6,28%, thấp hơn mục tiêu 25%. Phép đo giảm độ phân giải là thí nghiệm khác.

Giữ một tác vụ GPU nặng, sàn 0,52 MP và cache embedding văn bản ở CPU. [AI Service](../ai-service/main.py#L115), renderer và [GPU Focus](../src/lib/studio/gpu-focus.ts#L18) có cơ chế điều phối ở phạm vi khác nhau. Chưa có bằng chứng từ các khóa riêng rằng mọi tổ hợp dịch, vẽ và Ollama đều loại trừ nhau. Đo yêu cầu đồng thời, xác nhận chỉ một tác vụ nặng thực thi và phần đọc vẫn hoạt động.

Trước khi huấn luyện bổ sung, lập bộ mẫu cố định. Chấm tỷ lệ đúng nhân vật, thoại giữ nghĩa, chữ vừa bóng, nhất quán bối cảnh, lỗi OCR, thuật ngữ dịch và độ lệch karaoke. Ghi cả tỷ lệ trang dùng ngay, số lần phải vẽ lại và thời gian đến trang đầu. Chỉ thay mô hình khi so sánh cùng mẫu cho thấy lợi ích.

## Nền tảng kỹ thuật và bàn giao

- **Git** có 833 tệp trong vùng chờ commit so với mốc V23, gồm 704 thêm và 129 sửa. Trong đó 473 tệp dưới `public/uploads/studio` có tổng dung lượng 119.388.189 byte ở thư mục làm việc. Phân loại tài sản demo cần giữ và dữ liệu phát sinh, sao lưu trước mọi thao tác tách dữ liệu. Chia mốc phát hành có thể tái tạo và quay lại. Không tự động xóa tệp.
- **Môi trường** có [README](../README.md#L32) ghi Next 16.2.2 và 17 bảng. Bản build dùng 16.5.1 và schema có 26 model. Tách tài khoản mẫu khỏi hướng dẫn vận hành thật. Thống nhất phiên bản Python, ONNX, cấu hình renderer ngoài repo và lịch sử thay đổi schema. Diễn tập cài trên máy sạch.
- **Kiểm thử** chưa thấy workflow GitHub Actions hoặc bộ test Python nghiệp vụ trong cây mã đã theo dõi. Tách kiểm tra nhẹ trên mỗi thay đổi khỏi E2E SQL/Chromium và đo GPU trên máy thật. Bổ sung kiểm thử đường đi qua giao diện duyệt của quản trị viên. Hồ sơ V38 dùng Prisma để duyệt mẫu.
- **Lint** cần xử lý [AudioPlayer dòng 266](../src/components/AudioPlayer.tsx#L266), [StudioDubbingPlayer dòng 423](../src/components/studio/StudioDubbingPlayer.tsx#L423) và [global-error dòng 51](../src/app/global-error.tsx#L51). Với trang lỗi toàn cục, kiểm tra nhu cầu tải lại hoàn toàn trước khi đổi liên kết. Xem lại cảnh báo phụ thuộc hook theo hành vi, tránh thêm phụ thuộc hàng loạt.
- **Bảo trì giao diện** có bốn tệp khoảng 2.400–3.250 dòng mỗi tệp. Ưu tiên tách trạng thái và thao tác theo nghiệp vụ của `NovelToComicPanel`, `ChapterReadView`, `AudioPlayer` và `MangaStudioView` khi sửa từng luồng. Giữ kiểm thử hành vi trong quá trình tách.

## Thứ tự thực hiện đề xuất

1. **Bảo toàn bản gốc.** Kiểm tra bản sao và phục hồi riêng. Viết kiểm thử tái hiện ba ca xuất bản và hủy nâng nét. Sửa ánh xạ, trạng thái, thay ảnh nguyên tử và phiên bản bản dịch.
2. **Ổn định luồng chính.** Sửa nhận diện nhân vật, lời thoại và quy tắc prompt. Đồng bộ QA với mã hiện tại. Chạy lại từ tạo đến đọc, có chèn Chap, hủy nâng nét, khởi động lại và duyệt thật trên dữ liệu thử.
3. **Dễ dùng và dễ vận hành.** Tách luồng tạo nhanh với sản xuất dài, tải đúng phần dữ liệu, đồng bộ vị trí đọc. Hoàn thiện lint, kiểm thử Python, quy trình build có thể quay lại và cài đặt máy sạch.
4. **Quyết định đầu tư AI.** Đánh giá trên bộ mẫu chung và tải đồng thời trước khi tăng quy mô huấn luyện hoặc bổ sung tính năng.
