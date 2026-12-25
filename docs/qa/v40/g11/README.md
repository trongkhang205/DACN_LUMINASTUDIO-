# Hồ sơ nghiệm thu G11 · P1 · Hướng dẫn tương tác lần đầu và thử với người mới

- **Thời gian:** 24/12/2026
- **Bản dựng QA cô lập:** `web-42QeVb` (`Build 4CNxBDgSFJgLW99ZJ2yNb`) tại `backups/20261224_110512_7a2ef187da/web-42QeVb`, cổng `http://127.0.0.1:3098`
- **Thiết bị:** Windows, RTX 4060 Laptop 8GB VRAM, 16GB RAM

## 1. Thay đổi đã triển khai

1. **5 lộ trình tương tác ngắn theo mục tiêu ([tours.ts](../../../src/lib/guide/tours.ts)):**
   - Gồm 5 mục tiêu: `read_translate` (Đọc & dịch), `write_novel` (Viết tiểu thuyết), `create_comic` (Tạo truyện tranh), `lock_characters` (Khóa nhân vật), `publish_work` (Xuất bản).
   - Mỗi bước có `id` ổn định, `targetSelector`, `requiredRole`, `fallbackArticleSlug` trỏ đúng bài G10, `returnPath` hợp lệ và cờ `mutatesServerOrGpu: false` (0 tác vụ GPU, không tạo dự án/xuất bản).
   - Lưu trạng thái theo khóa `(accountId, GUIDE_TOUR_VERSION, goal)` và chặn tự bật khi đang có tác vụ nền (`shouldAutoShowTour`).
   - Hàm `resolveTourStepPresentation` tự chuyển sang `text_fallback` khi thiếu nút mục tiêu, chưa đủ quyền vai trò hoặc màn hình hẹp (`< 420px`).
2. **Giao diện hướng dẫn tương tác ([GuideTour.tsx](../../../src/components/guide/GuideTour.tsx)):**
   - Hỗ trợ **Tiếp**, **Lùi**, **Bỏ qua**, **Hoàn tất**, đóng bằng phím `Esc`, trả tiêu điểm (`focus`) về đúng nút mở khi đóng, mở bài hướng dẫn chữ chi tiết ở tab mới.
   - Tích hợp vào [CreateHubView.tsx](../../../src/views/CreateHubView.tsx), [MyWorksView.tsx](../../../src/views/MyWorksView.tsx) và [ChapterReadView.tsx](../../../src/views/ChapterReadView.tsx).
3. **Sửa lỗi thực tế phát hiện khi kiểm thử G11 ([PageTransitionShell.tsx](../../../src/components/PageTransitionShell.tsx)):**
   - Khi trình duyệt bật `prefers-reduced-motion: reduce`, `useReducedMotion()` từng thay đổi cấu trúc cây DOM giữa SSR và client gây lỗi React `#418` (hydration mismatch). Đã sửa giữ nguyên thẻ wrapper `<motion.div>` và chuyển `initial={false}` + `duration: 0` khi giảm chuyển động.

## 2. Kết quả cổng kiểm tra bắt buộc (Mục 6)

| Cổng kiểm tra | Lệnh | Mã thoát | Kết quả thực tế |
|---|---|---|---|
| TypeScript | `npx.cmd tsc --noEmit` | `0` | 0 lỗi |
| ESLint | `npm.cmd run lint` | `0` | 0 lỗi, 81 cảnh báo (giữ nguyên trần `<= 81`) |
| Vitest | `npx.cmd vitest run` | `0` | `53/53` tệp, `355/355` PASS (thêm 3 ca `src/__tests__/v40-g11.test.ts`) |
| Python AI (`:8001`) | `py_compile` + `unittest` | `0` | `21/21` tệp sạch, `9/9` unit test OK |
| Python GPU (`:8002`) | `py_compile` | `0` | `2/2` tệp sạch |
| Production Build QA | `v39-baseline.mjs --gates` | `0` | `web-42QeVb` (`4CNxBDgSFJgLW99ZJ2yNb`), `10/10` màn hình Chromium |
| E2E riêng G11 | `node scripts/qa/v40-g11.mjs 20261224_110512_7a2ef187da` | `0` | `V40 G11 E2E PASS` — `prefers-reduced-motion: reduce` 0 PageError, bước tiếp/lùi, `Esc` đóng & trả tiêu điểm, reload giữ trạng thái đã đóng, màn hình 360px tự mở `text_fallback` 0 tràn ngang, 0 HTTP 5xx |
| Nghiệm thu 3 vai trò | `node scripts/qa/v39-acceptance.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098` | `0` | Author + Reader + Admin PASS (`emptyPublishGuard: 422`) |
| Demo vĩnh viễn | SHA-256 trước/sau | `0` | 2 bộ Demo giữ nguyên 100% |
| GPU sau dọn | `nvidia-smi` | `0` | `47°C / 0% / 294 MiB / 8188 MiB`, 0 tiến trình QA còn sót |

## 3. Ghi chú trung thực về mục thử với 5 người mới (G11.5)

- **Trạng thái G11.5:** **Chưa đo — chưa có người thử thực tế.** Hiện mới có kiểm thử tự động Chromium (`v40-g11.mjs`) và **không dùng E2E thay cho đánh giá tính dễ dùng thực tế với 5 người mới tự nguyện**. Mục `G11.5` được giữ nguyên `[ ]` để chủ dự án tổ chức phiên thử thực tế (tạo nháp, nối 5 trang, tìm cách sửa thoại) khi có người tham gia.

## 4. Cách quay lui

- Gỡ `<GuideTour />` khỏi `CreateHubView.tsx`, `MyWorksView.tsx`, `ChapterReadView.tsx` và xóa `src/lib/guide/tours.ts`, `src/components/guide/GuideTour.tsx`, `src/__tests__/v40-g11.test.ts`; giữ lại bản vá hydration của `PageTransitionShell.tsx`.
