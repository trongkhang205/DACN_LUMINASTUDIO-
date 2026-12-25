# G03 · Nối đợt sản xuất vào đúng Chap và khôi phục sau gián đoạn

## Môi trường và bản dựng

- QA ID: `20261224_110512_7a2ef187da`, SQL Server cô lập `LuminaV39_QA_20261224_110512_7a2ef187da`.
- Bản đối chứng trước sửa: `web-WQxtjJ` (`L50l7Sx1O3leUesy0A1fq`) — xác nhận `POST /api/studio/jobs` luồng `create` vào Chap 15 trang trả `HTTP 409` (`"Cần Chap nháp trống và nhân vật thuộc tác phẩm."`), giữ nguyên 15 trang.
- Bản sau sửa: `web-KWfNN6`, build ID `FsSwu9dZ6Vg4f3LPxFom_`, thư mục uploads cô lập trong `backups/20261224_110512_7a2ef187da/web-KWfNN6/public/uploads`.
- Thiết bị: Windows, RTX 4060 Laptop 8 GB VRAM, 16 GB RAM. Các phép kiểm điều phối hàng đợi chạy ngoại tuyến (`v39-offline.cjs`) với provider giả lập tất định trên `:8099` và worker thật `scripts/windows/chapter-worker.mjs` (không dùng mock để tuyên bố tốc độ GPU).

## Cổng kiểm chứng kỹ thuật

- `npx.cmd tsc --noEmit`: mã thoát `0`
- `npm.cmd run lint`: mã thoát `0` (`0 errors, 88 warnings` — không tăng cảnh báo)
- `npx.cmd vitest run`: mã thoát `0` (`40/40` tệp, `274/274` tests đạt, gồm `4/4` ca mới trong `src/__tests__/v40-g03.test.ts` sau bước đỏ ban đầu)
- `py_compile`: `21` tệp `ai-service` + `3` tệp `gpu_host.py`, `server.py`, `face_detector.py` mã thoát `0`; Python unit `4/4` đạt
- `npm.cmd run build`: mã thoát `0` (sau khi tách hằng/hàm thuần client sang `src/lib/studio/page-plan.ts` để tránh kéo `node:crypto` vào Client Component)
- `node scripts/qa/v40-g02.mjs 20261224_110512_7a2ef187da`: mã thoát `0` (`10/10` màn hình Chromium, `9/9` tổ hợp bố cục × viewport, `2` lượt đọc 15 trang 1366/390, hai demo khớp SHA-256 `98a8479be731723cba8b88fc8f990fd763ffd64824af3a317d130696521d6d8c` và `791fcbbd8a76a913516fa7554636326f88ec658d9732ab0a79228570faef2b63`)
- `node scripts/qa/v40-g03.mjs 20261224_110512_7a2ef187da`: mã thoát `0` (thời gian chạy `2m57s`, `0` PageError, `0` HTTP 5xx, `3` vai trò author/reader/admin đạt)

## Kết quả theo từng yêu cầu G03

| Mục | Kỳ vọng | Thực tế đo trên QA (`web-KWfNN6`) |
|---|---|---|
| G03.1 · Chặn `create` trên Chap đã có trang, tách `append` & `resume` | `create` trả `409`; `append` chỉ cho `DRAFT`/`COMPLETED` chưa phát hành; `resume` tham chiếu job cũ | `create` trên Chap 15 trang trả `409` (giữ 15 trang); Chap đã phát hành trả `409`; `resume` gọi `PATCH /api/studio/jobs/:id` giữ đúng 1 hàng job |
| G03.2 · `AppendRequest` và chia đợt theo ngưỡng RAM 16 GB | Không áp tối thiểu 15 trang; giới hạn `10` trang/đợt; vượt ngưỡng yêu cầu xác nhận chia đợt | `+1/+3/+5/+10` hợp lệ cho cả 3 kiểu; gửi `+13` trả `422 APPEND_SPLIT_REQUIRED` kèm `[10, 3]`; Chromium hiện `append-split-banner` và xác nhận chia đợt |
| G03.3 · Giao dịch SQL, khóa `(userId, requestId)` và 1 writer/Chap | Gửi lặp cùng payload trả lại đúng job cũ; khác nội dung trả `409`; tab 2 khác `requestId` trả `409`; 2 tài khoản không va chạm | Retry cùng `(userId, requestId)` trả cùng `job.id` (`1` bản ghi SQL); sửa `instruction` trên cùng `requestId` trả `409`; tab 2 khác `requestId` trả `409`; tài khoản reader dùng trùng UUID tạo job độc lập |
| G03.4 · Checkpoint v2 và cấp `pageNumber` nguyên tử | Lưu `base`, `baseRevision`, `ids`, `slots` (`batchIndex`, `chapterPageNumber`, `projectPageNumber`), `sourceOffset`, `lastContext` | Chap 1 nối `+10` chạy xen kẽ với Chap 2 tạo `+2` dưới `lockProject` (`UPDLOCK, HOLDLOCK`); toàn bộ `133` trang tạo trong phiên QA có `pageNumber` duy nhất 100% |
| G03.5 · Giữ bìa/tiêu đề/trang nền, ghi tạm có kiểm tra Sharp, cấm Hero lên nền | Ảnh ghi qua `.tmp.jpg` → kiểm tra giải mã Sharp → đổi tên nguyên tử với `stableKey`; không nâng Hero trang nền | 15 trang đầu giữ nguyên `id`, `pageNumber`, `updatedAt`, `title`, `composedImageUrl`; `coverUrl` và `thumbnailUrl` không đổi; `upgrade_hero_pages` với trang nền trả `409`, với trang nối mới trả `200` kèm `previousSnapshot`; `0` tệp `.tmp.jpg` sót lại |
| G03.6 · Giao diện nối/tiếp tục/tạo Chap sau & hủy giữ trang | Hiện `"Đã lưu 17 trang · đang thêm 2/5"`; chọn `"Viết tiếp Chap này"`, `"Tiếp tục đợt bị dừng"`, `"Tạo Chap sau"`, `"Kết thúc Chap"`; hủy hiện phần chưa làm | Ảnh chụp `g03-paused-1440.png`, `g03-paused-360.png` (`0 px` tràn ngang) hiện đúng `"Đã lưu 17 trang · đang thêm 2/5"`; hủy ở trang `16` giữ nguyên `16` trang và hiện `g03-cancelled-remainder.png` (`Còn 2/3 trang chưa làm`) |
| G03.7 · Chạy `15 → 20 → 30 → 33` trên 3 kiểu + bơm lỗi | Đạt đủ 33 trang cho `webtoon_standard`, `cinematic`, `manga_weekly`; phục hồi sau ngắt trang 17, lỗi trước commit, lỗi renderer tạm thời; chặn gộp âm thầm khi đổi thứ tự nền | Cả 3 kiểu đều đạt `33` trang đúng thứ tự, `0` bản trùng; tráo thứ tự 2 trang nền khi job đang chờ khiến worker chuyển ngay sang `PAUSED` (`"Trang đã thay đổi. Hãy kiểm tra lại phần nối."`), giữ nguyên 15 trang |
| G03.8 · Quay lui an toàn cho job v2 | Worker cũ không nhận chạy payload v2 | Checkpoint v2 đặt `operation: "append"`; hàm `operationFor` của bản G00/V39 trả `null` nên `claim()` tự chuyển job sang `PAUSED`, không giao payload mới cho worker cũ |

## Dọn dẹp và trạng thái phần cứng sau chạy

- Đã xóa sạch dữ liệu thử G03 trong `finally`, dừng worker và đóng máy chủ `:3098`, `:8099`.
- Hai bộ demo gốc và QA khớp tuyệt đối SHA-256 trước/sau.
