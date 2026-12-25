# Kế Hoạch Chi Tiết V34 — Xử Lý Triệt Để 32 Lỗi Thật Toàn Dự Án (`B01 → B32`)

> **Bản sao lưu bền trong kho mã nguồn (`docs/KE_HOACH_TONG_XU_LY_32_LOI_V34.md`)** để có thể tiếp nối bất cứ lúc nào kể cả khi đổi tài khoản.
> Xem bảng tổng hợp đầy đủ các gói `Gói 1 → Gói 5` (`B01 → B32`) và ma trận kiểm chứng `V34-T01 → V34-T16`.

## Trạng Thái Thực Thi (Hoàn tất 100% — 2026-12-21 17:15 +07:00)
- [x] **Gói 1 (`B01 → B10`):** Xưởng Sáng Tạo, Đúc Nhân Vật, Canvas `/studio`, Kho & Lồng Tiếng *(10/10 PASS)*
- [x] **Gói 2 (`B11 → B17`):** Bảo Mật RBAC, Quản Trị Admin & Cài Đặt Người Dùng *(7/7 PASS)*
- [x] **Gói 3 (`B18 → B23`):** Luồng Dịch Manga OCR, Publish, SSE & Dịch Văn Bản *(6/6 PASS)*
- [x] **Gói 4 (`B24 → B32`):** Audio Reader, Dịch Tiểu Thuyết & Python AI Service `:8001` *(9/9 PASS)*
- [x] **Gói 5 (`V34-T01 → V34-T16`):** Unit Test (`src/__tests__/v34-security-and-logic.test.ts` — **18/18 file · 102/102 PASS**), `tsc --noEmit` (`0`), `npm run lint` (`0` errors), Python `py_compile` (`0`) + Python unit checks (`B24/B27/B28` PASS), `npm run build` (**65/65 routes**), Live E2E Browser/API trên Chrome thật (`V34-T05 → V34-T16`: **11/11 PASS**, `0` console error, `0` page error, `0px` overflow Desktop & Mobile), bảo toàn 100% bộ Demo 4 trang `Thanh Vân Tử Lôi Kiếm (Demo V30)` (`6/6` URL `HTTP 200 OK`) & dọn sạch toàn bộ QA temp data.

## Chi Tiết 32 Lỗi (`B01 → B32`)
1. `B01`: Chống xóa file ảnh gốc trên ổ đĩa khi người khác xóa nhân vật/bộ truyện Remix (`page-composer.ts`, `characters/[id]/route.ts`, `projects/[id]/route.ts`).
2. `B02`: Cho phép `CHARACTER_PACK` hiện trong `TT từ 1 Prompt` + đồng bộ `activeCharProject.id` khi bấm `"Vẽ truyện tranh từ dàn nhân vật này"` (`CreateHubView.tsx`, `NovelToComicPanel.tsx`).
3. `B03`: Đồng bộ key `localStorage` `v2` & ưu tiên `sessionStorage("lumina_edit_comic_page")` khi bấm `"Sửa khung ảnh"` từ `/my-works` (`MyWorksView.tsx`, `CreateHubView.tsx`).
4. `B04`: Modal `"Đúc & Khóa NV"` đổi `qualityMode` → `quality`, API nhận optional `artStyle`, thêm xác nhận 2 chạm khi xóa nhân vật (`WorkspaceProjectCastBar.tsx`, `characters/generate/route.ts`).
5. `B05`: Nới trần `PATCH /api/studio/characters/[id]` khớp `GenerateCharacterSchema` (`10000 / 2000 / 8000`).
6. `B06`: Tự tích khóa xanh nhân vật mới đúc khi đổi bộ + thêm `environmentAnchorEn`, `rawComposedUrl` vào deps lưu `localStorage` (`NovelToComicPanel.tsx`).
7. `B07`: Không ghi đè mất tiêu đề đẹp của trang thành `"Trang N"` khi lưu từ `/studio` Canvas (`MangaStudioView.tsx`, `pages/route.ts`).
8. `B08`: `StudioDubbingPlayer` theo dõi `linesSignature` thay vì reference mảng `[lines]` chống ngắt tiếng khi re-render.
9. `B09`: Xác nhận 2 chạm & toast lỗi khi xóa chương Truyện Chữ AI (`NovelWriterPanel.tsx`).
10. `B10`: Alias URL `?tab=novel-to-comic` và `?tab=ai-novel` (`CreateHubView.tsx`).
11. `B11`: Vá fail-open RBAC `undefined < 1` bằng `adminGuard()` trên 4 Admin API + `middleware.ts`.
12. `B12`: Unlink `StudioProject.sourceStoryId` & `StudioComicPage.sourceChapterId` trong `$transaction` xóa/từ chối truyện + báo lỗi toast ở `AdminNovelListView.tsx`.
13. `B13`: Whitelist cột cập nhật ở `admin/story/approve/route.ts` + xác nhận trước khi Từ chối & Xóa ở `AdminDiscoveryView.tsx`.
14. `B14`: Re-check SSRF sau auto-resolve link mục lục & không ghi đè rỗng `author`/`description` trong `admin/scanner/route.ts`.
15. `B15`: `AdminNovelListView.tsx` duyệt truyện không tự đổi `status: 1`.
16. `B16`: `AdminUserView.tsx` xử lý rõ `403` cho Manager và hiển thị `data.message` từ server.
17. `B17`: Đồng bộ giới hạn Upload Avatar `2MB` ở `settings/page.tsx`.
18. `B18`: Không ghi `isCustomStyle` vào global `_chapters/<id>.json` + xác thực đúng `ChapterImage.order` theo `url` (`scan-page/route.ts`, `manga-scan-batch-core.ts`).
19. `B19`: `publish/route.ts` upsert `MangaTranslationJob` (`COMPLETED`) + `MangaPageResult` + cập nhật cache chương.
20. `B20`: Bổ sung `POST /api/manga/translate/job/[id]` + kiểm tra `verifyChapterAccess` trên cả `GET` và `POST`.
21. `B21`: SSE `stream/route.ts` dừng ở `PARTIAL` + cờ `closed` chống unhandled rejection.
22. `B22`: Truyền `AbortSignal` hủy ngay Phase 3A Tier-1 trong `manga-scan-batch-core.ts`.
23. `B23`: `TranslateView.tsx` xóa bản dịch & breakdown cũ khi nạp từ vựng ở chế độ AI.
24. `B24`: Chặn SSRF mọi hop redirect + Playwright route handler + bật `verify=True` trong `ai-service/crawler_engine.py`.
25. `B25`: Kiểm tra `story.isApproved || isAdmin` trong `prefetch-window/route.ts` & `SlidingPrefetchManager.ts`.
26. `B26`: Chỉ lưu cache DB dịch chương khi `failedBatches === 0` (`translate/[chapterId]/route.ts`, `SlidingPrefetchManager.ts`).
27. `B27`: Sửa `NameError: canvas` → `pil_img` trong `ai-service/typesetter.py`.
28. `B28`: Cô lập `tier_cancel` trong `ai-service/tts_engine.py` để Kokoro timeout không làm bẩn `cancel_event`.
29. `B29`: Diệt AB-BA deadlock LaMa + bảo vệ `/api/v1/release-gpu` bằng `GPU_MANGA_SEMAPHORE` và local ref `sess` (`lama_onnx_inpainter.py`, `manga_onnx_detector.py`, `main.py`).
30. `B30`: Sửa kẹt `hasStartedSession` & đua luồng đổi chương (`GlobalAudioContext.tsx`, `AudioPlayer.tsx`).
31. `B31`: Reset `userRating`/`isBookmarked`/`isLiked` khi đổi `novel.id` trong `NovelDetailView.tsx`.
32. `B32`: Miễn trừ `OPTIONS` khỏi `verify_internal_api_key` trong `ai-service/main.py`.
