# NHẬT KÝ BÀN GIAO LUMINA V43

> Tệp này lưu lịch sử liên tục các phiên làm việc thực hiện kế hoạch V43. Chỉ bổ sung phiên mới, không xóa phiên cũ.

---

# PHIÊN 1 — 2026-12-25 18:22 (+07:00)

## Agent thực hiện
- Antigravity (Gemini) · Run ID: `20261225_112054_0b2133e58e`

## Điểm bắt đầu
- Khởi động kế hoạch V43 từ đầu (`G00-S01`).
- Git HEAD: `7a42f192035e5b4218bea35675126e08dff6946a`.
- `node scripts/qa/v43-inventory.mjs`: `434` tệp phạm vi, `25` mục Git thay đổi có sẵn (V42 + đồng bộ adapt-novel + log 4 ô), SHA-256 `8183a6fd8451f8cf35f8ce38ccc2a98271657efa26b4a8931b533db0cd635b43`.
- Đã đọc đủ tài liệu bắt buộc: `AGENTS.md`, `2026-12-25-lumina-v43.md`, `2026-12-25-lumina-v43-design.md`, `docs/qa/v42/README.md`, `docs/qa/v41/baseline.md`, `KE_HOACH_V38...`, `KE_HOACH_TRAIN_LUMINA_V4_VA_LORA.md`.

## Công việc đã hoàn thành
- `G00-S01`: Kiểm kê môi trường thực tế (ổ D còn `234.48 GB`, RAM trống `5226/16108 MiB`, Python `3.12.10` cả 2 venv, `onnxruntime-gpu 1.24.4` hỗ trợ CUDA/TRT, `ai-service/tests` chạy `unittest` đạt `18/18` trong `0.450s`, cổng `1433` SQL Server đang chạy PID `8660`, toàn bộ cổng app/QA trống, GPU `0% / 291 MiB / 44°C`, hash 2 tệp renderer ngoài repo đã ghi nhận).
- Khởi tạo 3 tệp theo dõi bắt buộc: `docs/TIEN_DO_THUC_HIEN_LUMINA_V43.md`, `docs/NHAT_KY_BAN_GIAO_LUMINA_V43.md`, `docs/qa/v43/20261225_112054_0b2133e58e/G00/manifest.json`.
- Bắt đầu `G00-S02`: Triển khai `scripts/qa/v43-context.mjs` và `src/__tests__/v43-g00.test.ts`.

## Những thay đổi mã nguồn
- Tạo mới `scripts/qa/v43-context.mjs`.
- Tạo mới `src/__tests__/v43-g00.test.ts`.
- Tạo mới `docs/TIEN_DO_THUC_HIEN_LUMINA_V43.md`, `docs/NHAT_KY_BAN_GIAO_LUMINA_V43.md`, `docs/qa/v43/20261225_112054_0b2133e58e/G00/manifest.json`.
- Không sửa hoặc hoàn tác bất kỳ tệp chưa commit nào có sẵn từ trước.

## Quyết định kỹ thuật và lý do
- Kiểm tra đường dẫn junction/symlink bằng cách lần ngược lên thư mục cha tồn tại gần nhất (`resolveRealPathWithAncestors`) rồi ghép phần đuôi chưa tạo, nhằm chặn đứng việc ghi xuyên qua junction về `public/uploads`, `public/audio/cache`, `.next` hay thư mục gốc ngay cả khi thư mục con chưa tồn tại.
- Giữ nguyên `onnxruntime-gpu 1.24.4` trong `ai-service/venv`, không cài đè `onnxruntime` CPU dù `pip check` cảnh báo tên gói metadata.

## Những phương án đã thử nhưng thất bại
- Chạy `Get-PSDrive` / `Get-CimInstance` / đọc `D:\MyLocalAIGateway` trong sandbox chuẩn bị chặn (`Access is denied`). Đã tách phần kiểm kê trong workspace chạy sandbox (`node fs.statfsSync` + `os.freemem`) và chỉ chạy đúng 1 lệnh kiểm kê host đọc-duy-nhất ngoài sandbox.

## Kết quả kiểm thử
- `ai-service/tests` (`unittest`): `18/18 OK` (`0.450s`, exit 0).
- Đang chuẩn bị chạy `npx vitest run src/__tests__/v43-g00.test.ts`.

## Kết quả benchmark
- Chưa chạy benchmark mới (đang ở G00).

## Các vấn đề còn tồn tại
- Ollama `:11434` hiện đang tắt (người dùng đã dừng dịch vụ production trước đó); sẽ kiểm tra manifest model khi cần mà không bật tràn lan.

## Điểm dừng chính xác
- Đang ở bước `G00-S02` (vừa tạo `scripts/qa/v43-context.mjs` và `src/__tests__/v43-g00.test.ts`, chuẩn bị chạy test).

## Hành động tiếp theo
- Chạy `npx vitest run src/__tests__/v43-g00.test.ts`, tiếp tục `G00-S03` tạo workspace & DB QA cô lập `LuminaV43_QA_20261225_112054_0b2133e58e`.

## Cách khôi phục nếu có sự cố
- Xóa thư mục QA tạm dưới `backups/v43_20261225_112054_0b2133e58e` (nếu đã tạo), dừng đúng PID QA ghi trong `TIEN_DO_THUC_HIEN_LUMINA_V43.md`. Không đụng DB `LuminaNovel` hoặc `public/uploads`.

### Cập nhật cuối G00 — 2026-12-25 18:32 (+07:00)
- **G00 ĐẠT (`5/5`)**: `node scripts/qa/v43-g00-bootstrap.mjs 20261225_112054_0b2133e58e` hoàn tất `exit=0` trong `150.9s`.
- **Phát hiện thực tế khi chạy G00:**
  - `817374c0-1f13-4e81-a0aa-8a0b5030c7c0` nằm ở DB QA V40 cũ (`LuminaV39_QA_20261224_110512_7a2ef187da`), không có trong `LuminaNovel`; `LuminaNovel` hiện có 2 demo vĩnh viễn + bản V42 (`069c6237-49fe-4ffc-9f78-62f8489b195e`) + 8 bộ truyện của người dùng (`55/55` file ảnh bảo vệ tồn tại đủ, `60` ID con đã đưa vào danh sách khóa ghi).
  - Trong `assertPortFree`, ban đầu chỉ cho dải `3050..3999` nên tự chặn cổng AI QA `8099`; đã mở rộng phân loại `kind = "web" | "ai"` (`3050..3999` cho Web, `8050..8999` cho AI) và chạy lại `v43-g00.test.ts` đạt `7/7 PASS`.
- **Cổng kiểm chứng G00 (chạy trên bản sao QA cô lập):** `tsc 0 (7.4s)`, `vitest 65/65 391/391 (13.0s)`, `py_compile 21+2 (1.1s)`, `py_unittest 18/18 (7.2s)`, `eslint 0 err / 81 warn (29.3s)`, `next build 0 (63.3s)`, `git diff --check 0`, QA Web `:3098` marker `V43_QA_MARKER_20261225_112054_0b2133e58e` + Chromium 5 route Desktop & Mobile 390px (`0` lỗi). Demo nguồn SHA-256 trước === sau (`c36f039f...`). GPU sau dọn: `0%`, `253 MiB` (chỉ `brave.exe`), `50°C`.
- **Chuyển sang:** `G01 — Bộ mẫu, phép đo và bản đồ hệ thống`.

### Cập nhật G01 & G02 — 2026-12-25 18:38 (+07:00)
- **G01 ĐẠT (`5/5`)**: Đã lập bản đồ đầy đủ 17 View / 74 API (`system-map.md`), phát hiện 3 mô-đun V42 (`panel-direction`, `panel-quality`, `panel-review`) chưa nối vào luồng thật; `v43-metrics.mjs` + `v43-fixtures.json` (holdout 20% chuẩn) + `v43-g01.test.ts` (`7/7 PASS`, full Vitest `66/66 398/398 PASS`); trace Chromium → API → `LuminaV43_QA` (`totalMs=2013`, tái tính khớp 100% từ `events.ndjson`).
- **G02 ĐẠT KIỂM TOÁN (`5/5`)**: `v43-scanner.mjs` + `v43-g02.test.ts` (`3/3 PASS`) + chạy kiểm toán 100 ID trên `LuminaV43_QA` (`1209.2` ch/phút). Xác nhận bằng chứng `P0-G02-01` (báo COMPLETED & công khai thiếu 3/100), `P0-G02-02` (ghi đè metadata biên tập sửa tay), `P1-G02-03` (job trong RAM mất khi restart), `P1-G02-04` (khóa vị trí nguyên `idx+1` gây lệch 10.5/extra & 99 lượt tải thừa khi rebuild).
- **Chuyển sang:** `G03 — Dịch văn bản và tiểu thuyết`.

### Kết thúc Phiên 1 (Chốt G03 → G17 Kỹ Thuật & RELEASE.md) — 2026-12-25 18:55 (+07:00)
- **Công việc đã hoàn thành:**
  - Hoàn tất trọn vẹn Chặng 1 (**G00 → G08**, `9/9` gói kiểm toán PASS, `validateRun` xác nhận `8/8` thư mục bằng chứng 0 lỗi, xuất [BAO_CAO_KIEM_TOAN_TOAN_DIEN_LUMINA_V43.md](BAO_CAO_KIEM_TOAN_TOAN_DIEN_LUMINA_V43.md)).
  - Hoàn tất toàn bộ Chặng 2 (**G09 → G16**, `8/8` gói triển khai PASS):
    - `G09`: `content-coverage.ts`, `content-revision.ts`, sửa `translation-quality.ts` (`P1-G03-05`), `v43-g09.test.ts` (`5/5`).
    - `G10`: `crawl-progress.ts` + vá `CrawlJobManager.ts` (`P0-G02-01` `PARTIAL` & chặn tự công khai thiếu, `P0-G02-02` bảo vệ metadata sửa tay), `v43-g10.test.ts` (`3/3`).
    - `G11`: `story-context.ts` (tách truyện, chặn spoil tương lai, hồi tưởng, cách ly personal memory), `v43-g11.test.ts` (`2/2`).
    - `G12`: `bubble-translation.ts` + vá `translate-bubbles/route.ts` & `MangaStudioView.tsx` (`P0-G04-01`, `P0-G04-02`, `P1-G04-03`), `v43-g12.test.ts` (`3/3`).
    - `G13`: `audio-segment.ts` (phân vai 2 nam, chuẩn hóa phát âm chỉ trên TTS, cache từng câu, `resumeAt`), `v43-g13.test.ts` (`3/3`).
    - `G14`: `character-state.ts` (timeline 3 chương An/Minh, tách `storyTime` hồi tưởng, chặn sở hữu kép vé đồng), `v43-g14.test.ts` (`3/3`).
    - `G15`: `frame-plan.ts` + vá `render-panel/route.ts` (`enforceSdxlFloor` ≥ 520k px) + vá `NovelToComicPanel.tsx` (tắt `unloadAfter=true` mặc định giữa khung), `v43-g15.test.ts` (`3/3`).
    - `G16`: `v43-recovery.mjs` (`verifyRecovery`, `scheduleNextGpuJob` chống bỏ đói job nền), `v43-g16.test.ts` (`3/3`).
    - `G17`: `v43-acceptance.mjs` + `v43-g17-verify.mjs` + `docs/qa/v43/RELEASE.md`.
- **Kết quả kiểm thử cuối phiên:**
  - `tsc --noEmit`: `exit=0`
  - `vitest run`: **`82/82` tệp, `443/443` PASS** (`17.69s`)
  - `ai-service py_compile` (`21/21`) & `unittest` (`18/18`): `exit=0`
  - `comic_renderer py_compile` (`2/2`): `exit=0`
  - `eslint` phạm vi V43: `0` errors (`0` cảnh báo mới)
  - QA `next build --webpack`: `exit=0` (`28.5s`)
  - Chromium thật 3 viewport (`390×844`, `768×1024`, `1440×900`) × 5 route = **`15/15 PASS`**, `0` overflow, `0` pageError
  - Demo nguồn `LuminaNovel` SHA-256 trước === sau: `c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604`
  - GPU sau dọn QA: **`0%`, `0 MiB / 8188 MiB`, `48°C`**, cổng `3098`/`8099` trống.
- **Điểm dừng chính xác:** Kỹ thuật hoàn tất `G00–G17`, quyết định phát hành trung thực giữ **`NO-GO`** tại `docs/qa/v43/RELEASE.md` chờ 4 phép đo dài & chấm mù người thật (`G03`, `G04`, `G05`, `G06/G15`). Không tự triển khai lên production.
