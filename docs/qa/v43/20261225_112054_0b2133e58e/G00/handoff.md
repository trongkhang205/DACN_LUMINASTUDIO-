# G00 Handoff — Cô lập QA và chốt đường cơ sở

- **Gói / runId / ngày giờ / trạng thái:** `G00` / `20261225_112054_0b2133e58e` / `2026-12-25T11:31:19Z` / **PASS (`5/5`)**
- **HEAD và hash nguồn:** `7a42f192035e5b4218bea35675126e08dff6946a` · `8183a6fd8451f8cf35f8ce38ccc2a98271657efa26b4a8931b533db0cd635b43` (`434` tệp phạm vi, `25` mục chưa commit giữ nguyên)
- **Môi trường QA đã cô lập:**
  - SQL Server QA DB: `LuminaV43_QA_20261225_112054_0b2133e58e` (`DBCC CHECKDB` OK, verified `SELECT DB_NAME()`, marker `V43_QA_MARKER_20261225_112054_0b2133e58e` tồn tại duy nhất trên QA)
  - Workspace QA: `backups/v43_20261225_112054_0b2133e58e/web` (bản sao `public/uploads` riêng, `public/audio/cache` rỗng riêng, `.next` riêng, `.env` riêng)
  - Cổng QA: `:3098` (Web), `:8099` (AI) — đều đã giải phóng sạch sau kiểm thử
- **Tệp mới tạo:**
  - `scripts/qa/v43-context.mjs`
  - `scripts/qa/v43-g00-bootstrap.mjs`
  - `src/__tests__/v43-g00.test.ts` (`7/7 PASS`)
  - `docs/qa/v43/20261225_112054_0b2133e58e/G00/{manifest.json,events.ndjson,gates.json,findings.md,handoff.md,demo-snapshot-before.json,demo-snapshot-after.json}`
- **DB và demo trước → sau:** `c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604` → khớp 100% (`60` ID con, `55/55` ảnh hợp lệ).
- **PID QA / GPU:** Đã dừng PID `6200` (web) & `16660` (ai); GPU `0%`, `253 MiB` (chỉ có `brave.exe` ngoài QA), `50°C`.
- **Rollback:** Xóa thư mục `backups/v43_20261225_112054_0b2133e58e` và `DROP DATABASE [LuminaV43_QA_20261225_112054_0b2133e58e]` nếu muốn hủy môi trường QA; không có thay đổi nào lên DB hay file production.
- **Bước tiếp theo:** Chuyển sang **G01 — Bộ mẫu, phép đo và bản đồ hệ thống** (`scripts/qa/v43-metrics.mjs`, `scripts/qa/v43-fixtures.json`, `src/__tests__/v43-g01.test.ts`, bản đồ hệ thống và đo 1 yêu cầu Chromium → API → DB chung `traceId`).
