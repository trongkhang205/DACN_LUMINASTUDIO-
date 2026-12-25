# MA TRẬN TÍCH HỢP THỰC TẾ & TÁI KIỂM TOÁN 90 BƯỚC V43 (`V43.1 R00 + R02`)

- **Run ID:** `20261225_123000_a431b001e9` · **Kiểm chứng lúc:** `2026-12-25T12:30:00Z`
- **Source SHA-256 (`v43-inventory.mjs`):** `8537d571523c962fb5de68d79aa6a93b4955d2989b90a52bbc752345f080b450` (`477` tệp phạm vi)
- **Đối chiếu độc lập với Codex (`REVIEW-20261225-1911.md`):** Xác nhận 5/5 điểm Codex nêu là **chính xác theo mã nguồn thực tế**.

---

## Phần A — Ma Trận Tích Hợp Runtime Của 12 Module V42/V43 (`R02` → Sau Tích Hợp `R03–R13`)

| Module | Hàm cốt lõi | Import trong Test | Import Runtime (Production `src/`) | API / UI / Worker gọi thật | Trạng thái thực tế (Sau R03–R13) | Bằng chứng test tích hợp |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `src/lib/content-coverage.ts` | `assessCoverage`, `findAffectedDerivations` | `v43-g09.test.ts`, `v43-g12.test.ts` | `bubble-translation.ts` (runtime), `translate-bubbles/route.ts` | `/api/studio/translate-bubbles` (qua `mergeBubbleResults`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/content-revision.ts` | `sameRevision`, `assertRevisionMatch`, `bumpEditRevision` | `v43-g09.test.ts` | `translate-bubbles/route.ts` (`assertRevisionMatch`) | `/api/studio/translate-bubbles` (trả `409 STALE`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/services/crawl-progress.ts` | `summarizeCrawl`, `sanitizeCheckpointMetadata`, `mergeStoryMetadataPreservingEdits` | `v43-g10.test.ts` | `CrawlJobManager.ts` (`summarizeCrawl`, `sanitizeCheckpointMetadata`, `mergeStoryMetadataPreservingEdits`) | `CrawlJobManager.ts` (checkpoint đĩa bền vững, 0 cookie) + `AdminScannerView.tsx` (`PARTIAL`, `PAUSED`, nút Thử lại mục thiếu) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/story-context.ts` | `buildContext` | `v43-g11.test.ts` | `translation/translate/[chapterId]/route.ts` (`buildContext`) | `/api/translation/translate/[chapterId]` (chỉ đọc `chapterNumber < current`, không lộ tương lai) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/bubble-translation.ts` | `chooseSource`, `mergeBubbleResults`, `applyBubbleUpdatesGuarded` | `v43-g12.test.ts` | `translate-bubbles/route.ts`, `MangaStudioView.tsx` | `/api/studio/translate-bubbles` + `MangaStudioView.tsx` (`PARTIAL 3/5`, giữ 3 bóng cũ, nút `Thử lại bóng thiếu`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/audio-segment.ts` | `resolveVoice`, `applyPronunciationForTts`, `buildAudioSegmentCacheKey`, `resumeAt` | `v43-g13.test.ts` | `translation/audio/[chapterId]/route.ts` (đủ cả 4 hàm) | `/api/translation/audio/[chapterId]` (2 nam khác giọng, phát âm chỉ áp lên TTS input, chặn `409 REQUIRES_RESELECT`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/studio/character-state.ts` | `stateAt`, `assertUniquePropIntegrity` | `v43-g14.test.ts`, `v43-g15.test.ts` | `render-panel/route.ts` (`stateAt`), `frame-plan.ts` | `/api/studio/novel-to-comic/render-panel` (hồi tưởng không dính thương tích tương lai) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/studio/frame-plan.ts` | `buildFramePlan` | `v43-g15.test.ts` | `render-panel/route.ts` (`buildFramePlan`) | `/api/studio/novel-to-comic/render-panel` (tách `visibleIds` / `offscreenIds`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/studio/panel-direction.ts` | `planShot` | `v42-g03.test.ts` | `render-panel/route.ts` (`planShot`), `frame-plan.ts` | `/api/studio/novel-to-comic/render-panel` (`clock ip=0`, `embrace allowRegionalSplit=false`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/studio/panel-quality.ts` | `enforceSdxlFloor`, `resolvePanelQuality` | `v42-g06.test.ts`, `v43-g15.test.ts` | `render-panel/route.ts` (`enforceSdxlFloor`), `frame-plan.ts` | `/api/studio/novel-to-comic/render-panel` (cưỡng chế sàn `>= 520,000 px`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/studio/panel-review.ts` | `inspectPanel`, `applyPanelRevision` | `v42-g07.test.ts` | `render-panel/route.ts` (`inspectPanel`) | `/api/studio/novel-to-comic/render-panel` (trả `panelReview` + `directionTrace`) | **Đã tích hợp đầy đủ** | `v43_1-r03-r13-integration.test.ts` PASS |
| `src/lib/studio/panel-rhythm.ts` | `suggestRhythm` | `v42-g04.test.ts` | `page-plan.ts` (`suggestRhythm`) | `page-plan.ts` (luồng lập kế hoạch trang Studio) | **Đã tích hợp đầy đủ** | `v42-g04.test.ts` PASS |

> **Kết quả sau Wave 1–2 (`R03–R13`):** **12/12 module V42/V43 đã được nối thật vào đường chạy sản phẩm** (`tsc 0`, `eslint 0`, `vitest 84/84 files / 461/461 PASS`, `py_compile 20/20`). Các bước thực nghiệm thật (`R06`, `R08`, `R10`, `R14–R17`) vẫn tách biệt rõ và chưa đánh dấu `[x]` cho tới khi chạy thật có bằng chứng trên đĩa.

---

## Phần B — Tái Kiểm Toán Trung Thực 90 Bước V43 (`G00 → G17`)

| Gói | Tổng bước | Đã nghiệm thu thật (`[x]`) | Mở lại cần bằng chứng/tích hợp (`[?]` / `[!]`) | Lý do tái phân loại trung thực |
| :---: | :---: | :---: | :---: | :--- |
| **G00** | 5 | **5/5** | 0 | Đủ hồ sơ `G00/*`, DB `LuminaV43_QA` cô lập, `tsc/vitest/py/eslint/build/Chromium` PASS, demo SHA-256 bất biến |
| **G01** | 5 | **5/5** | 0 | Đủ hồ sơ `G01/*`, bản đồ 17 View/74 API, `v43-metrics.mjs`, `v43-fixtures.json`, live Chromium trace khớp `events.ndjson` |
| **G02** | 5 | **4/5** | 1 (`[?]`) | Có `G02/audit-report.json` 100 ID trên QA DB; cần xác nhận thêm qua UI `AdminScannerView` thật sau restart ở R04 |
| **G03** | 5 | **3/5** | 2 (`[?]`) | Có SQL race & scorer `G03/*`; chưa chạy dịch A/B model thật trên 10 chương + 4 ngôn ngữ (đưa sang R06) |
| **G04** | 5 | **2/5** | 3 (`[?]`) | Có `v43-manga.mjs` & code audit `G04/*`; chưa chạy 30 trang ảnh thật qua `:8001` OCR/Inpaint/Typeset (đưa sang R08) |
| **G05** | 5 | **2/5** | 3 (`[?]`) | Có `v43-audio.mjs` & tái hiện lỗi 2 nam; chưa chạy phát 60 phút thật trên trình duyệt (đưa sang R10) |
| **G06** | 5 | **2/5** | 3 (`[?]`) | Có `v43-studio.mjs` & bằng chứng log GPU `7b9c2626`; chưa chạy 6 cảnh khó & 50 cảnh GPU mới (đưa sang R15) |
| **G07** | 5 | **3/5** | 2 (`[?]`) | Có kiểm tra `gpu-7b9c2626.jsonl` (`maxActive=1`); chưa chạy bài tải chồng chéo Audio+Manga+Render trực tiếp (đưa sang R17) |
| **G08** | 5 | **5/5** | 0 | Đủ `BAO_CAO_KIEM_TOAN_TOAN_DIEN_LUMINA_V43.md` & `v43-validate.mjs` |
| **G09** | 5 | **2/5** | 3 (`[?]`) | Có module & test `5/5`, nhưng **thiếu thư mục bằng chứng `G09/`** và `content-revision.ts` chưa gọi ở runtime (đưa sang R03) |
| **G10** | 5 | **2/5** | 3 (`[?]`) | Có `crawl-progress.ts` & vá `CrawlJobManager.ts`, nhưng **thiếu thư mục `G10/`**, `AdminScannerView` thiếu `PARTIAL`, `jobs` vẫn trong RAM (đưa sang R04) |
| **G11** | 5 | **1/5** | 4 (`[?]`) | Có `story-context.ts` & test `2/2`, nhưng **thiếu thư mục `G11/`** và **chưa gọi `buildContext()` trong route dịch thật** (đưa sang R05–R06) |
| **G12** | 5 | **3/5** | 2 (`[?]`) | Đã nối `chooseSource`/`mergeBubbleResults` vào Studio + API, nhưng **thiếu thư mục `G12/`** và chưa kiểm thử 30 trang thật + UI retry riêng 2 bóng (đưa sang R07–R08) |
| **G13** | 5 | **1/5** | 4 (`[?]`) | Có `audio-segment.ts` & test `3/3`, nhưng **thiếu thư mục `G13/`** và **chưa gọi `resolveVoice`/`resumeAt` trong API audio thật** (đưa sang R09–R10) |
| **G14** | 5 | **1/5** | 4 (`[?]`) | Có `character-state.ts` & test `3/3`, nhưng **thiếu thư mục `G14/`** và **chưa tích hợp runtime** (đưa sang R11–R12) |
| **G15** | 5 | **2/5** | 3 (`[?]`) | Đã nối `enforceSdxlFloor` & `unloadAfter=false`, nhưng **thiếu thư mục `G15/`** và `buildFramePlan`/`planShot`/`inspectPanel` **chưa gọi ở runtime** (đưa sang R13–R15) |
| **G16** | 5 | **1/5** | 4 (`[?]`) | Có `v43-recovery.mjs` & test `3/3`, nhưng **thiếu thư mục `G16/`** và chưa chạy kịch bản phục hồi thật (đưa sang R16–R17) |
| **G17** | 5 | **1/5** | 4 (`[!]`) | `v43-g17-verify.mjs` dùng hằng số cứng cho 3 cờ nghiệm thu (`R01` phải sửa ngay) + 4 bài thực nghiệm dài chưa chạy |
| **TỔNG** | **90** | **45/90 thật sự đạt** | **45/90 mở lại `[?]`/`[!]`** | Không cộng dồn bước mới viết unit test vào mức "đã nghiệm thu" |
