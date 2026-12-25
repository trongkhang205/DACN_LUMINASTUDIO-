# Gói 06 · Studio dễ hiểu và API kho nhẹ hơn

## Phạm vi

- **06.1 API kho tóm tắt & phân trang:** `GET /api/studio/projects?view=summary&page=1&pageSize=20` (tối đa 50, lỗi 400 có `success: false, code: "INVALID_PAGINATION"`), sắp xếp ổn định `[{ updatedAt: "desc" }, { id: "desc" }]`, không trả `panelsJson` hay nội dung chương, giữ nguyên phản hồi cũ khi thiếu `view`.
- **06.2 Truy vấn trang theo Chap kèm phiên bản trang:** `GET /api/studio/projects/[id]/chapters?chapterId=...&versions=...` tính `pageVersion` + `chapterVersion` + `pageOrder`, chỉ trả các trang mới hoặc đổi phiên bản (kể cả khi nâng nét không tăng số trang). `ChapterProductionQueueBar.tsx` dùng `fetchChapterPagesDelta` + `AbortController` + bộ đếm chống phản hồi sai thứ tự, trả focus khi đóng modal. `CreateHubView.tsx` chỉ làm mới đúng dự án đang mở qua `refreshActiveProjectOnly`, dừng tải lại toàn kho trong `refresh` và `read`.
- **06.3 Tách chế độ & lưu dàn ý theo ngữ cảnh:** Thêm `ProductionModeSelector.tsx` tách rõ **Tạo trang nhanh** và **Sản xuất Chap** (chỉ hiện một bộ thông số và ước lượng riêng cạnh nút thực thi). Thêm `beat-draft-store.ts` lưu dàn ý theo `userId:projectId:chapterId` kèm `inputHash` và `updatedAt`; khi ý tưởng hoặc nhân vật khóa thay đổi, tự động hủy cờ duyệt, hiện cảnh báo kèm nút khôi phục ý tưởng bản trước hoặc lập lại Beat Sheet.

## Kiểm chứng (`web-8km7Js`, Build `-0tWwEM-xjmYV4FjMJY6Y`)

- `npx.cmd tsc --noEmit`: `0`
- `npx.cmd vitest run`: `32/32` tệp, `234/234` tests PASS (bổ sung `src/__tests__/v39-project-list.test.ts` phủ 06.1–06.3).
- `py_compile`: `21` tệp `ai-service/*.py` + `2` renderer + `gpu_host.py` = `0`.
- `npm.cmd run lint`: `3 lỗi, 94 cảnh báo` (0 lỗi/cảnh báo mới từ Gói 06).
- **Đo thực tế SQL QA (`scripts/qa/v39-studio.mjs`, 20 mẫu sau làm nóng):**
  - `n = 1`: legacy `10.112 B` (p95 `18,6 ms`, 5 queries) → summary `514 B` (p95 `24,3 ms`, 5 queries) — giảm **94,9%** dung lượng.
  - `n = 10`: legacy `99.329 B` (p95 `17,5 ms`, 5 queries) → summary `3.847 B` (p95 `34,6 ms`, 5 queries) — giảm **96,1%** dung lượng.
  - `n = 100`: legacy `991.589 B` (p95 `78 ms`, 5 queries) → summary `7.561 B` (p95 `55,3 ms`, 5 queries, trả 20 mục) — giảm **99,2%** dung lượng, p95 nhanh hơn **29,1%**.
- **Delta nâng nét Chap:** `firstCount: 2` → sau khi cập nhật ảnh trang 2 → `upgradeDeltaCount: 1`.
- **Chromium 1366×900 & 390×844 (Light & Dark):** chuyển tab chế độ bằng `ArrowRight`/`ArrowLeft`, ẩn đúng bộ thông số chế độ còn lại, 0 tràn ngang, 10/10 màn hình baseline đạt HTTP 200, 0 PageError. Hai bộ Demo ở nguồn và QA giữ nguyên SHA-256.

## Quay lui

Bật lại giao diện cũ trong `NovelToComicPanel.tsx` với API tương thích `GET /api/studio/projects` (vẫn giữ nguyên khi thiếu `view=summary`); dữ liệu nháp trong `localStorage` độc lập và không ảnh hưởng DB.
