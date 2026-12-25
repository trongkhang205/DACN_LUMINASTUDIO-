# Hồ sơ nghiệm thu G10 · P1 · Trung tâm Lumina Guide và trợ giúp tại chỗ

- **Thời gian:** 24/12/2026
- **Bản dựng QA cô lập:** `web-zbbgU1` (`Build rWEqf9z67B9tSBiR6difs`) tại `backups/20261224_110512_7a2ef187da/web-zbbgU1`, cổng `http://127.0.0.1:3098`
- **Thiết bị:** Windows, RTX 4060 Laptop 8GB VRAM, 16GB RAM

## 1. Thay đổi đã triển khai

1. **Danh mục Lumina Guide ([catalog.ts](../../../src/lib/guide/catalog.ts)):**
   - Khai báo `GuideArticle` đầy đủ 10 nhóm chủ đề bắt buộc (*Bắt đầu*, *Đọc, dịch và nghe*, *Tiểu thuyết*, *Nhân vật*, *Truyện tranh*, *Quản lý Chap*, *Canvas*, *Dùng AI*, *Xuất bản*, *Khắc phục sự cố*), mỗi bài có mục tiêu, điều kiện, thao tác theo tên nút thật, ảnh minh họa đã loại thông tin riêng (`public/guide/v40/*.svg`), `screenshotAlt`, kết quả, cách sửa lỗi, thao tác quay lại, `reviewedBuild: "v40-g10"`.
   - Khóa danh sách tuyến nội bộ cho phép (`ALLOWED_GUIDE_ROUTE_PREFIXES`, `isAllowedGuideRoute`) và kiểm tra vai trò (`canRoleAccessGuideArticle`).
   - Tìm kiếm tiếng Việt có/không dấu qua `foldVietnameseText` kết hợp từ đồng nghĩa (`chap/chương`, `khung/panel`, `vẽ tiếp/nối trang`, `dịch/translate`, `nghe/tts/audio`...); khi không có kết quả trả về 4 chủ đề nền tảng gần nhất và nút quay về danh mục.
2. **Giao diện Trung tâm Guide & Trợ giúp tại chỗ:**
   - Trang `/guide` ([page.tsx](../../../src/app/guide/page.tsx), [GuideCenterView.tsx](../../../src/components/guide/GuideCenterView.tsx)) và trang chi tiết `/guide/[slug]` ([page.tsx](../../../src/app/guide/[slug]/page.tsx)) hoạt động 100% khi AI cục bộ tắt.
   - Thành phần [HelpHint.tsx](../../../src/components/guide/HelpHint.tsx): mở bằng chạm/click/bàn phím, đóng bằng `Esc`, giải thích rõ *Để làm gì*, *Khi nào dùng*, *Ảnh hưởng thời gian/chi phí*, mở bài đầy đủ trong tab mới (`target="_blank" rel="noopener noreferrer"`) nên **không làm mất bản nháp**.
   - Tích hợp vào [Header.tsx](../../../src/components/Header.tsx), [CreateHubView.tsx](../../../src/views/CreateHubView.tsx) và [ChapterReadView.tsx](../../../src/views/ChapterReadView.tsx).

## 2. Kết quả cổng kiểm tra bắt buộc (Mục 6)

| Cổng kiểm tra | Lệnh | Mã thoát | Kết quả thực tế |
|---|---|---|---|
| TypeScript | `npx.cmd tsc --noEmit` | `0` | 0 lỗi |
| ESLint | `npm.cmd run lint` | `0` | 0 lỗi, 81 cảnh báo (giữ nguyên trần `<= 81`) |
| Vitest | `npx.cmd vitest run` | `0` | `52/52` tệp, `352/352` PASS (thêm 4 ca `src/__tests__/v40-g10.test.ts`) |
| Python AI (`:8001`) | `py_compile` + `unittest` | `0` | `21/21` tệp sạch, `9/9` unit test OK |
| Python GPU (`:8002`) | `py_compile` | `0` | `2/2` tệp sạch |
| Production Build QA | `v39-baseline.mjs --gates` | `0` | `web-zbbgU1` (`rWEqf9z67B9tSBiR6difs`), `10/10` màn hình Chromium |
| E2E riêng G10 | `node scripts/qa/v40-g10.mjs 20261224_110512_7a2ef187da` | `0` | `V40 G10 E2E PASS` — `/guide` tải 10/10 bài khi AI tắt, tìm `chuong` ra `quan-ly-chap`, tìm rỗng hiện fallback gợi ý, `/guide/quan-ly-chap` 200, `HelpHint` mở popover + liên kết tab mới + đóng bằng `Esc`, mobile 360px 0 tràn ngang, 0 PageError, 0 HTTP 5xx |
| Nghiệm thu 3 vai trò | `node scripts/qa/v39-acceptance.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098` | `0` | Author + Reader + Admin PASS (`emptyPublishGuard: 422`) |
| Demo vĩnh viễn | SHA-256 trước/sau | `0` | 2 bộ Demo giữ nguyên 100% |
| GPU sau dọn | `nvidia-smi` | `0` | `47°C / 0% / 335 MiB / 8188 MiB`, 0 tiến trình QA còn sót |

## 3. Cách quay lui

- Gỡ liên kết `Hướng dẫn` trong `Header.tsx`, `<HelpHint />` trong `CreateHubView.tsx` & `ChapterReadView.tsx`, và xóa thư mục `src/app/guide/`, `src/lib/guide/`, `src/components/guide/`, `public/guide/v40/`; không có thay đổi DB.
