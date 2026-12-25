# Gói 07 · Dọn lint và giảm phạm vi ảnh hưởng khi sửa giao diện

## Phạm vi

- **07.1 Xử lý 3 lỗi lint gốc về 0 lỗi:**
  - `src/app/global-error.tsx`: thay `<a href="/">` bằng `<Link href="/">` của Next.js (`@next/next/no-html-link-for-pages`).
  - `src/components/AudioPlayer.tsx`: đưa `latestMultiVoiceRef.current = multiVoice` vào `useEffect` (không gán ref trong render).
  - `src/components/studio/StudioDubbingPlayer.tsx`: tách `getVoiceForLine` thuần state cho phần render, giữ `voiceOverridesRef.current` riêng cho callback async.
- **07.2 Giảm phạm vi ảnh hưởng & tách hook độc lập:**
  - Thêm `src/hooks/usePlaybackController.ts` (đổi giọng khi đang phát, tua sau đổi chương, đóng trình phát hủy token phiên cũ).
  - Thêm `src/hooks/useCanvasHistory.ts` (undo/redo độc lập cho trình biên tập Canvas).
  - Thêm `src/hooks/useCastSelection.ts` (lựa chọn nhân vật khóa đúng phạm vi dự án).
  - Dọn các import/biến thừa an toàn tại `AudioPlayer.tsx`, `MyWorksView.tsx`, `StudioShowcaseView.tsx`, `RankingView.tsx`, `NovelDetailView.tsx`.
  - Thêm bộ test đơn vị `src/__tests__/v39-playback.test.ts` (4 ca) và kịch bản smoke `scripts/qa/v39-playback.mjs`.

## Kiểm chứng (`web-CnCc0V`, Build `WRaoOgtxgnU-jm8Hzlabn`)

- `npx.cmd tsc --noEmit`: `0`
- `npx.cmd vitest run`: `33/33` tệp, `238/238` tests PASS
- `py_compile`: `21` tệp `ai-service/*.py` + `2` renderer + `gpu_host.py` = `0`
- `npm.cmd run lint`: **exit 0 — `0 lỗi, 88 cảnh báo`** (giảm từ `3 lỗi, 94 cảnh báo`; không hạ quy tắc lint toàn cục; không sinh cảnh báo mới từ phần sửa).
  - *Lý do các nhóm cảnh báo còn lại:* 31 `@next/next/no-img-element` (giữ nguyên `<img>` cho ảnh bìa ngoài domain và ảnh tĩnh Canvas theo quy tắc Gói 07 không đổi hàng loạt ảnh khi chưa kiểm tra kích thước/cache), 24 `react-hooks/exhaustive-deps` (giữ ổn định vòng đời effect phức tạp trong `AudioPlayer`/`ChapterReadView` để tránh re-trigger audio/dịch), 30 `@typescript-eslint/no-unused-vars` rải rác ở trang quản trị/biên tập, 2 `no-location-assign-relative-destination`, 1 `no-page-custom-font`.
- **Chromium 10/10 màn hình (1366×900 & 390×844):** HTTP 200, 0 PageError, 2 demo nguồn và QA nguyên vẹn SHA-256.

## Quay lui

Khôi phục riêng từng tệp (`global-error.tsx`, `AudioPlayer.tsx`, `StudioDubbingPlayer.tsx`) nếu cần; các hook mới (`src/hooks/use*.ts`) mang tính bổ sung, không làm thay đổi hợp đồng API cũ.
