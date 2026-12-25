# G01 Findings — Bộ mẫu, phép đo và bản đồ hệ thống

- **Run ID:** `20261225_112054_0b2133e58e`
- **Ngày giờ:** `2026-12-25T11:35:25Z`

## F-G01-01 — 3 mô-đun V42 (`panel-direction`, `panel-quality`, `panel-review`) chỉ chạy trong test/script, chưa nối vào luồng sản phẩm thật
- **Mức độ:** P1 (Khoảng trống tích hợp thực tế)
- **Tệp / Hàm:** `src/lib/studio/panel-direction.ts` (`planShot`), `src/lib/studio/panel-quality.ts` (`resolvePanelQuality`), `src/lib/studio/panel-review.ts` (`inspectPanel`, `applyPanelRevision`), `src/lib/studio/v42-flags.ts`
- **Quan sát:** Quét toàn bộ `src/` xác nhận không có API route (`render-panel/route.ts`, `chapter-execution.ts`) hay UI (`NovelToComicPanel.tsx`) nào import 3 mô-đun này; các cờ `V42_DIRECTION`, `V42_LAYOUT`, `V42_QUALITY`, `V42_REVIEW` mặc định tắt và chưa được đọc ở runtime.
- **Kết luận:** Đưa vào đối chứng cụ thể ở G06 và tích hợp có cờ kiểm soát ở G15.

## F-G01-02 — Bộ đo `v43-metrics.mjs` và trace Chromium → API → DB đạt toàn bộ tiêu chí
- **Quan sát:** `summarize([100,200,900], 2 accepted)` trả `medianMs=200`, `msPerAccepted=600`, `p95Ms=null`; `n=20` trả `p95Ms=190` (`ceil(0.95*20)=19`); từ chối đồng hồ âm/NaN/Infinity và 6 dạng secret giả; giữ `provider=null` khi thiếu metadata; trace thật `v43-g01-trace-20261225_112054_0b2133e58e` qua Chromium → `/api/search` → `LuminaV43_QA` tái tính khớp 100% từ `events.ndjson`.
- **Kết luận:** Đủ chuẩn đo lường thống nhất cho G02–G17.
