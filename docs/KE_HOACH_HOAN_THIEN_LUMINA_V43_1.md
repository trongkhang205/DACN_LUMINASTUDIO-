# KẾ HOẠCH HOÀN THIỆN LUMINA V43.1 (R00 → R18)

- **Run ID V43.1:** `20261225_123000_a431b001e9`
- **Nguồn gốc:** Kế thừa V43 (`20261225_112054_0b2133e58e`) và xử lý triệt để toàn bộ 5 nhóm phát hiện trong báo cáo kiểm tra độc lập của Codex ([REVIEW-20261225-1911.md](qa/v43/REVIEW-20261225-1911.md)).
- **Môi trường QA kế thừa (đã xác minh cô lập):** DB `LuminaV43_QA_20261225_112054_0b2133e58e`, workspace `backups/v43_20261225_112054_0b2133e58e/web`, tuyệt đối không chạm `LuminaNovel`, `public/uploads`, `public/audio/cache`, `.next` production hay 4 tác phẩm bảo vệ (`348ce9d3...`, `77913623...`, `817374c0...`, `069c6237...`).

## Quy ước đánh dấu
- `[ ]` Chưa thực hiện · `[~]` Đang thực hiện · `[?]` Đã triển khai nhưng chưa đủ bằng chứng · `[!]` Lỗi / bị chặn · `[x]` Hoàn thành và đã kiểm chứng

## Danh sách 19 gói tuần tự (R00 → R18)

### R00 — Tái kiểm toán 90 bước V43
- [x] `R00-S01` Đọc đủ 13 tài liệu bắt buộc gồm `REVIEW-20261225-1911.md`, chạy `git status`, `git diff --stat`, `git rev-parse HEAD`, `node scripts/qa/v43-inventory.mjs` (`477` tệp, SHA-256 `8537d571523c962fb5de68d79aa6a93b4955d2989b90a52bbc752345f080b450`).
- [x] `R00-S02` Rà soát toàn bộ 90 bước G00–G17 trong `2026-12-25-lumina-v43.md`, phân loại trung thực 7 cấp độ trong `MA_TRAN_TICH_HOP_THUC_TE_V43_1.md` và mở lại các ô `[x]` thiếu bằng chứng thành `[?]` (không xóa lịch sử).
- [x] `R00-S03` Khởi tạo 5 tài liệu V43.1 và checkpoint `docs/qa/v43_1/20261225_123000_a431b001e9/R00/checkpoint.json`.

### R01 — Sửa hệ thống nghiệm thu và loại bỏ PASS giả
- [ ] `R01-S01` Refactor `scripts/qa/v43-acceptance.mjs` & `scripts/qa/v43-g17-verify.mjs` loại bỏ hoàn toàn hằng số giả (`technicalGatesAllPass: true`, `openP0P1CodeCount: 0`, `gpuCleanAndSingleFlight: true`), đọc trực tiếp từ `gates.json`, `events.ndjson`, `gpu-*.jsonl`, `demo-snapshot-*.json` và đối chiếu `runId` + `sourceHash`.
- [ ] `R01-S02` Bổ sung đủ **12 test âm** trong `src/__tests__/v43_1-r01.test.ts` (thiếu log, thiếu artifact, 0 test, exit ≠ 0, GPU overlap, còn P0, còn P1, sai `sourceHash`, mock gắn nhãn real, chưa có đánh giá AI thật, thiếu mẫu số, fallback không khai báo).
- [ ] `R01-S03` Chạy test & lưu bằng chứng `docs/qa/v43_1/20261225_123000_a431b001e9/R01/`.

### R02 — Kiểm tra tích hợp toàn bộ 12 module V43
- [ ] `R02-S01` Ghi nhận đầy đủ nơi import (type vs runtime, test vs production) cho toàn bộ 12 module & 13 hàm cốt lõi vào `MA_TRAN_TICH_HOP_THUC_TE_V43_1.md`.
- [ ] `R02-S02` Lập kế hoạch tích hợp runtime cụ thể cho 7 module đang test-only (`content-revision`, `story-context`, `audio-segment`, `character-state`, `frame-plan`, `panel-direction`, `panel-review`) để gắn thật ở R03–R13.

### R03 — Hoàn thiện hợp đồng dữ liệu và phiên bản
- [ ] `R03-S01` Tích hợp runtime `sameRevision` / `assertRevisionMatch` / `bumpEditRevision` vào API/UI lưu chỉnh sửa (`MangaStudioView` & `/api/manga/translate/page/[id]` hoặc `/api/studio/pages` & `/api/studio/translate-bubbles`).
- [ ] `R03-S02` Test tích hợp xung đột 2 tab, phản hồi AI về muộn, lưu phiên bản cũ trả 409/STALE trên DB QA thật.

### R04 — Đại tu Scanner AI (Bền vững + UI `PARTIAL` + Restart 40/100)
- [ ] `R04-S01` Thêm trạng thái `PARTIAL` + `PAUSED` vào `AdminScannerView.tsx` (sửa lỗi dòng 53 & 881–890 rơi về IDLE), hiển thị rõ số mục lỗi/thiếu và nút thử lại riêng phần lỗi.
- [ ] `R04-S02` Lưu checkpoint bền vững xuống disk (`backups/scanner-checkpoints/*.json`, lọc sạch `customCookie` qua `sanitizeCheckpointMetadata`) và tự khôi phục trạng thái job + `summarizeCrawl()` khi khởi động lại `CrawlJobManager`.
- [ ] `R04-S03` Tích hợp kiểm thử 100 mục trên DB QA thật (ngắt 40/100 → khởi động lại → giữ nguyên 40 mục → lỗi 2 mục hiện `PARTIAL` → thử lại 2 mục lỗi → chạy lại 0 trùng → sửa 1 mục chỉ cập nhật mục đó).

### R05 — Hoàn thiện Dịch văn bản và tiểu thuyết
- [ ] `R05-S01` Tích hợp runtime `buildContext()` (`src/lib/story-context.ts`) vào `src/app/api/translation/translate/[chapterId]/route.ts` (lấy tóm tắt các chương trước `< chapterNumber`, glossary đã duyệt, chặn spoil tương lai, tách sổ cá nhân) + trả `provider` thực từng đoạn.
- [ ] `R05-S02` Khắc phục `P1-G03-02` (`chapter-translation-cache.ts` hỗ trợ xác minh bền vững không mất 100% cache khi restart trong cùng cấu hình).
- [ ] `R05-S03` Test tích hợp & hồi quy `src/__tests__/v43_1-r05.test.ts`.

### R06 — Thực nghiệm Dịch tiểu thuyết (A/B thật 10 chương + 4 ngôn ngữ)
- [ ] `R06-S01` Chạy dịch thật A (không `buildContext`) vs B (có `buildContext`) qua Ollama local `lumina-story:4b` (hoặc provider thực) trên 10 chương + 4 ngôn ngữ Trung/Nhật/Hàn/Anh → Việt trong QA.
- [ ] `R06-S02` Đo TTFT, ký tự/giây, thời gian/chương, tỷ lệ thuật ngữ, thiếu/lặp đoạn, RAM/VRAM và xuất phiếu chấm mù song ngữ cho người thật.

### R07 — Hoàn thiện Dịch Manga và OCR
- [ ] `R07-S01` Xác minh tích hợp `assessCoverage` / `chooseSource` / `mergeBubbleResults` đồng nhất trên `translate-bubbles`, `MangaStudioView`, `scan-page`, `scan-batch`; thêm luồng UI thử lại riêng 2 bóng lỗi trong trang `3/5` giữ nguyên 3 bóng đã duyệt.
- [ ] `R07-S02` Test tích hợp `3/5 → PARTIAL → retry 2 missing → 5/5 COMPLETE` và không ghi cache đủ khi còn thiếu.

### R08 — Thực nghiệm 30 trang Manga thật
- [ ] `R08-S01` Kiểm tra kho ảnh manga thực hợp lệ (10 JA, 10 ZH, 10 KO); chạy pipeline OCR/Inpaint/Typeset thực qua AI Service QA `:8099`, lưu đầy đủ ảnh gốc/detect/mask/inpaint/final + `compare.html` + đo CER/thời gian/VRAM (ghi rõ `BLOCKED` nếu thiếu nguồn ảnh hợp lệ cho ngôn ngữ nào, không thay bằng ảnh giả).

### R09 — Hoàn thiện Audio và Phân vai
- [ ] `R09-S01` Tích hợp runtime `resolveVoice()`, `applyPronunciationForTts()`, `buildAudioSegmentCacheKey()`, `resumeAt()` vào `src/app/api/translation/audio/[chapterId]/route.ts` và `src/lib/audio-emotion.ts` (sửa lỗi dòng 263–264 chọn giọng nhị phân theo giới tính; tách giọng 2 nhân vật nam khác `speakerId`).
- [ ] `R09-S02` Kiểm tra hủy prefetch cũ & từ chối phát audio phiên bản bản dịch cũ trong `GlobalAudioContext.tsx`, viết test tích hợp 2 nam khác ID + sửa 1 câu.

### R10 — Thực nghiệm Audio 60 phút thật
- [ ] `R10-S01` Tạo audio thật qua Kokoro-VI `:8099` trên QA và chạy bài kiểm thử phát liên tục + telemetry (ghi rõ thời lượng phát thật, RTF, khoảng im, sai lệch tô sáng, pause/resume/seek/đổi tốc độ/đổi chương/đổi bản dịch, phân biệt rõ TTS tạo file vs trình duyệt phát vs người thật nghe).

### R11 — Hoàn thiện Character Design Studio
- [ ] `R11-S01` Tích hợp runtime `stateAt()` và `listAffectedFramesOnAppearanceChange()` vào luồng quản lý nhân vật & render (`CharacterForgePanel` / `NovelToComicPanel` / `/api/studio/novel-to-comic/render-panel`).

### R12 — Hoàn thiện Story Memory và Logic Chương
- [ ] `R12-S01` Tích hợp truyền trạng thái đầu/cuối chương (`continuityLedgerJson`) vào chuyển thể 3 chương (An áo vàng 2 mắt hổ phách, vé đồng, Minh qua radio, trao vé + vết thương cổ tay trái chương 2, hồi tưởng chưa bị thương, cảnh ôm).

### R13 — Chuyển thể tiểu thuyết và Storyboard
- [ ] `R13-S01` Tích hợp runtime `buildFramePlan()`, `planShot()`, `suggestRhythm()`, `inspectPanel()` vào `src/app/api/studio/novel-to-comic/render-panel/route.ts` và `src/lib/studio/chapter-execution.ts` (có trace chứng minh chạy thật từ UI đến payload renderer!).

### R14 — Tối ưu Model AI, Tốc độ và Chất lượng Hình ảnh
- [ ] `R14-S01` Đọc & kiểm tra `D:\MyLocalAIGateway\comic_renderer\server.py`: xác minh nguyên nhân reload khi chuyển `ip=True ↔ ip=False` và `unload_after`, áp dụng giữ nóng pipeline an toàn (không vượt 8GB VRAM, giữ ≥520k px, cấm cache IP mask, giữ thermal guard `82°C/76°C`).
- [ ] `R14-S02` Đo A/B & B/A thực tế trên RTX 4060 tách cold start / warm start / cache hit.

### R15 — Benchmark 6 Cảnh Khó + 50 Cảnh GPU Thực Tế
- [ ] `R15-S01` Chạy 6 cảnh khó trước (An cầm vé, Minh radio, đồng hồ, trao vé, ôm, hồi tưởng), ghi checkpoint từng khung.
- [ ] `R15-S02` Chạy bộ 50 cảnh (40 dev + 10 holdout) trên RTX 4060 với checkpoint từng ảnh + tạo `compare.html` + bảng số đo thật (ms/khung đạt, VRAM, nhiệt độ, tỷ lệ đạt).

### R16 — Sản xuất 1 Bộ Truyện Thực Nghiệm 3 Chương (~45 trang / ~90 khung) trên QA
- [ ] `R16-S01` Tạo tác phẩm QA mới qua API sản phẩm thật trên `LuminaV43_QA`, thử ngắt giữa chương + resume + sửa 1 khung + hoàn tác, cung cấp link xem trên web QA.

### R17 — Kiểm thử Toàn Hệ Thống & Trải Nghiệm (Chromium 3 Viewport + Light/Dark + Hành động nghiệp vụ)
- [ ] `R17-S01` Chạy kịch bản Chromium thật trên 3 viewport (`1440×900`, `768×1024`, `390×844`), Light/Dark, thực hiện thao tác nghiệp vụ thật (đăng nhập, tìm kiếm, dịch, audio, scanner, studio, create) + kiểm tra tranh chấp tài nguyên & phục hồi.

### R18 — Nghiệm thu Cuối Cùng V43.1
- [ ] `R18-S01` Chạy toàn bộ cổng kỹ thuật cuối cùng, tính toán `docs/qa/v43_1/RELEASE.md` hoàn toàn tự động từ bằng chứng (0 hằng số giả), cập nhật `BAO_CAO_NGHIEM_THU_LUMINA_V43_1.md`, dọn sạch PID QA và xác minh GPU + 4 tác phẩm bảo vệ.
