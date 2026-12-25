# G01 Handoff — Bộ mẫu, phép đo và bản đồ hệ thống

- **Gói / runId / ngày giờ / trạng thái:** `G01` / `20261225_112054_0b2133e58e` / `2026-12-25T11:35:25Z` / **PASS (`5/5`)**
- **Tệp mới tạo:**
  - `scripts/qa/v43-metrics.mjs` (`summarize`, `recomputeFromNdjson`, `detectSecretLeak`)
  - `scripts/qa/v43-fixtures.json` (kịch bản 3 chương + 9 suite G02–G07 với holdout 20% đúng tỷ lệ, 0 ID demo)
  - `scripts/qa/v43-g01-trace.mjs`
  - `src/__tests__/v43-g01.test.ts` (`7/7 PASS`)
  - `docs/qa/v43/20261225_112054_0b2133e58e/G01/{system-map.md,manifest.json,events.ndjson,trace-report.json,gates.json,findings.md,handoff.md}`
- **Cổng kiểm chứng:** `tsc 0`, `vitest 66/66 (398/398 PASS)`, `eslint scoped 0`, `git diff --check 0`, live Chromium trace PASS (`totalMs=2013`, `medianMs=65.5`), PID `19148` đã dừng, cổng `3098` trống, demo SHA-256 bất biến, GPU `0% / 253 MiB / 45°C`.
- **Bước tiếp theo:** `G02 — Scanner AI và tính toàn vẹn mục lục` (`scripts/qa/v43-scanner.mjs`, `src/__tests__/v43-g02.test.ts`, chạy kiểm toán 100 ID trên fixture cục bộ + DB QA `LuminaV43_QA_20261225_112054_0b2133e58e`).
