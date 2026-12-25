# Gói 08 · Đọc tiếp và nghe trên nhiều thiết bị

## Phạm vi

- **08.1 Schema, Migration & API lạc quan (Optimistic Concurrency):**
  - Bổ sung `progressAnchor`, `audioPositionMs`, `contentVersion`, `progressVersion` vào `ReadingHistory` (`prisma/schema.prisma`) và tệp migration idempotent `scripts/migrations/v39-reading-progress.sql` (đã chạy 2 lần liên tiếp trên SQL Server QA `LuminaV39_QA_20261223_112235_40fcc0fbcd`, chưa áp dụng vào DB nguồn).
  - Giữ nguyên `POST /api/user/history` tương thích cũ; thêm `GET /api/user/history?novelId=...` và `PATCH /api/user/history` xác thực Zod, kiểm tra chương thuộc truyện, trả HTTP `409 PROGRESS_VERSION_CONFLICT` kèm `latest` khi thiết bị cũ ghi đè, và **không tăng `Story.views`**.
- **08.2 Thư viện & Hook đồng bộ ổn định:**
  - `src/lib/reading-progress.ts` & `src/hooks/useReadingProgressSync.ts` (gắn vào `ChapterReadView.tsx`): gộp cập nhật tối đa mỗi 10 giây, đẩy ngay khi chuyển chương/ẩn trang/có mạng lại; tách khóa `localStorage` theo `userId:novelId:chapterId`; khi nguồn thay đổi ưu tiên mốc đoạn/trang còn hợp lệ rồi đến tỷ lệ cuộn, và chỉ tua audio khi khớp cả `contentVersion` lẫn `voiceId`.

## Kiểm chứng (`web-hKJPMg`, Build `MuQlgtwYWszUeX73lCvwq`)

- `npx.cmd tsc --noEmit`: `0`
- `npx.cmd vitest run`: `34/34` tệp, `240/240` tests PASS (bổ sung `src/__tests__/v39-progress.test.ts`).
- `py_compile`: `21` tệp AI + `2` renderer + `gpu_host.py` = `0`.
- `npm.cmd run lint`: `0 lỗi, 88 cảnh báo`.
- `scripts/qa/v39-progress.mjs` trên SQL Server QA + 3 ngữ cảnh Chromium độc lập (2 thiết bị cùng tài khoản + 1 tài khoản thứ hai):
  - Migration idempotent chạy 2 lần liên tiếp: **PASS**.
  - Thiết bị 1 ghi `v0 → v1`, Thiết bị 2 ghi `v1 → v2`, Thiết bị 1 gửi lại `expectedVersion=1` bị từ chối **HTTP 409** kèm `latest` (`scrollPosition=0.78`, `progressVersion=2`).
  - Tài khoản 2 đọc cùng `novelId` nhận `progress: null` (tách biệt tuyệt đối).
  - `Story.views` giữ nguyên `10` sau mọi thao tác lưu tiến độ.
- 10/10 màn hình Chromium baseline đạt HTTP 200, 0 PageError. Hai demo nguồn và QA giữ nguyên SHA-256.

## Quay lui

Giữ nguyên 4 cột bổ sung (có giá trị mặc định, tương thích ngược hoàn toàn); tắt gọi `PATCH /api/user/history` trong `ChapterReadView.tsx` để quay về lịch sử cấp chương cũ.
