# Gói 02 · Xuất bản và hủy Ultra

Ngày 23/12/2026, nhánh `v38-chapter-production`. Mốc so sánh là index có 833 tệp đã đưa vào vùng chờ. Dùng bản phục hồi của [Gói 01](../g01/README.md), mã `20261223_112235_40fcc0fbcd`. Mỗi lượt tạo tài khoản, dự án và thư mục web mới. Không phát hành lên cổng 3000.

## Bằng chứng trước sửa

| Nhật ký cục bộ trong backups | Kết quả | Vấn đề |
|---|---|---|
| g02-red.log | 10 lỗi trên 11 ca | Ghép theo số thứ tự có thể dùng lại ID của B cho X. Nháp, ảnh thiếu và liên kết sai chưa được chặn đúng. |
| g02-cancel-red.log | 11 lỗi trên 11 ca | Thiếu phân loại thao tác và kiểm soát trạng thái khi hủy. |
| g02-cancel-review.log | 3 lỗi trên 14 ca | Danh sách đã nâng có thể bị thiếu hoặc giao với danh sách chờ. Vòng lặp vẫn gọi ghi khi bỏ qua vẽ. |
| g02-guard-red.log, g02-orphan-red.log | 4 lỗi mỗi lượt, 5 ca riêng | Xóa phần đã tách có thể làm mất ảnh công khai. Xóa Chap có tác vụ có thể khiến không hủy được. Mảng bị ghi thành null làm lỗi giao diện. Lỗi vẽ làm mất mục chờ trong bộ nhớ. |

Kiểm kê chỉ đọc bằng `node scripts/qa/v39-links.mjs` trên nguồn có 7 dự án, 1 liên kết Story, 2 liên kết Chap. Không có liên kết trùng hoặc dự án mơ hồ theo các điều kiện của trình kiểm tra. Không tự sửa liên kết.

## Cách kiểm chứng

```powershell
npx.cmd vitest run v39
node scripts/qa/v39-catalog.mjs 20261223_112235_40fcc0fbcd --base-url http://127.0.0.1:3098
```

Trình kiểm tra gọi luôn các bước baseline, xác nhận tên DB, đường dẫn thực, mã nhận diện của máy chủ và danh tính tác giả mới. Chromium dùng phiên đăng nhập thật. Bản QA dùng bộ mô phỏng HTTP cục bộ trên 8099 để giữ kết quả vẽ đầu tiên đến sau thao tác hủy. Không nạp SDXL hoặc đo chất lượng ảnh GPU. Lỗi thay ảnh được tạo có chủ đích bằng middleware Prisma trong tiến trình QA khi ghi ảnh thứ hai, sau khi xóa ảnh cũ trong cùng giao dịch. Chỉ chấp nhận một HTTP 500 tại đúng đường dẫn này.

## Kết quả

- TypeScript exit 0. Vitest 184/184 trong 27 tệp, gồm 11 ca xuất bản, 15 ca hủy và 4 ca bảo vệ dữ liệu mới. Hai bộ Python biên dịch 20 + 2 tệp, exit 0. Lint exit 1 với 3 lỗi và 94 cảnh báo như Gói 01. Ba lỗi nằm ở global-error.tsx, AudioPlayer.tsx và StudioDubbingPlayer.tsx, theo kế hoạch xử lý tại Gói 07.
- Build QA `9wJNK4CZsoV3fmNPq_fss` exit 0, 64/64 trang tĩnh. Thư mục cục bộ `backups/20261223_112235_40fcc0fbcd/web-bCQnTY` có build.log, 5 ảnh trang đọc và 10 ảnh kiểm tra chung. Lượt đầu dừng vì bộ kiểm tra đếm hai thẻ ảnh ngay sau DOMContentLoaded ở phần mở đầu. Sau khi đợi networkidle2, số thẻ ảnh và số ảnh hiển thị đều là 1, 2, 1, 1, 1 theo thứ tự 5 Chap. Cả 6 ảnh giải mã được và đúng URL trong SQL.
- Nháp có ảnh trả 422, không tạo Story, không công khai. Hai POST đồng thời cùng trả 200, X giữ số 1.5 trong Studio, A/X/B có 3 ID riêng. Hai lần gửi tiếp giữ nguyên thứ tự, ID và ảnh. Đã chặn gộp nguồn có liên kết, chặn xóa phần tách còn ảnh đang đăng, gộp lại an toàn, đổi thứ tự, thêm mở đầu và ngoại truyện. Lỗi ghi ảnh thứ hai trả 500 đúng dự kiến và giao dịch khôi phục danh sách cũ.
- Hủy tác vụ cũ đang QUEUED qua API trước khi gọi renderer. Nâng lần nữa, bấm Hủy trên /my-works ở RENDERING, xác nhận cảnh báo Ultra. Sau khi trả kết quả muộn, hai bản ghi trang khớp toàn bộ dữ liệu trước hủy, tác vụ và Chap đều COMPLETED. Thử lại thành công, chỉ trang 2 đổi ảnh, có previousSnapshot và giữ cả hai ID.
- Chromium 10/10 HTTP 200 ở 1366×900 và 390×844, tràn ngang 0 px, không PageError hoặc 5xx ngoài lỗi chủ đích. Xác minh 491 ảnh và 7 trang demo. Hai dấu kiểm khớp tại nguồn và bản QA trước và sau. Không còn tác vụ QA dở hoặc máy chủ lắng nghe tại 3098, 8099. Lúc 14:57:07 GPU toàn máy 857 MiB, 41%, nvidia-smi chỉ liệt kê Brave PID 29484. Chưa đạt mốc toàn máy 0 MiB / 0%, giữ nguyên ứng dụng người dùng.

## Phạm vi và quay lui

- Thay đổi API Studio ở jobs, jobs/[id], projects/[id]/chapters, merge, publish-catalog. Thay đổi hai thành phần ChapterProductionQueueBar, ProjectChapterManagerModal cùng chapter-execution, chapter-worker và catalog-sync.
- Bộ kiểm tra gồm v39-catalog, v39-job-cancel, v39-chapter-guards trong src/__tests__ và v39-links, v39-catalog, v39-baseline, v39-browser, v39-offline trong scripts/qa.
- Chênh lệch cục bộ `backups/g02-code.zip` có studio.patch so với index, 9 tệp nguồn đã sửa và 9 tệp nguồn hoặc QA chưa theo dõi. Kiểm tra ZIP đạt 19 mục. Nhật ký chung nằm trong backups/g02-vitest-final.log và backups/g02-lint-final.log.
- Không đổi schema. Nếu cần dừng triển khai, tạm khóa thao tác đồng bộ và nâng nét bị ảnh hưởng, duy trì bản đã đăng và đối chiếu liên kết trước khi mở lại. Không chạy lại cơ chế ghép theo số Chap trên dữ liệu đã đổi thứ tự.
