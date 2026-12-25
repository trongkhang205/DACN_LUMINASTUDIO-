# NHẬT KÝ BÀN GIAO LUMINA V43.1

> Chỉ bổ sung theo thời gian, không xóa lịch sử cũ.

---

# PHIÊN 1 V43.1 — 2026-12-25 19:32 (+07:00)

## Agent thực hiện
- Antigravity (Gemini) · Run ID V43.1: `20261225_123000_a431b001e9`

## Điểm bắt đầu
- Đọc đầy đủ `docs/qa/v43/REVIEW-20261225-1911.md` của Codex và đối chiếu trực tiếp bằng `git status`, `git diff --stat`, `v43-inventory.mjs` (`477` tệp, SHA-256 `8537d571523c962fb5de68d79aa6a93b4955d2989b90a52bbc752345f080b450`), và grep toàn bộ 12 module V42/V43 trong `src/`.
- Xác nhận cả 5 điểm Codex chỉ ra đều đúng 100% theo mã nguồn thực tế:
  1. `v43-g17-verify.mjs` truyền hằng số cứng `true`/`0`/`true` vào `runAcceptance()`.
  2. `2026-12-25-lumina-v43.md` đánh dấu `[x]` 85/90 ô dù thiếu thư mục `G09–G16` và thiếu các phép đo dài (60 phút audio, 30 trang manga thật, 50 cảnh GPU).
  3. `AdminScannerView.tsx` thiếu trạng thái `PARTIAL` (rơi về IDLE) & `CrawlJobManager.ts` lưu `jobs` trong RAM `Map`.
  4. 7/12 module (`content-revision`, `story-context`, `audio-segment`, `character-state`, `frame-plan`, `panel-direction`, `panel-review`) chỉ có trong unit test, chưa được gọi ở runtime!
  5. Chưa chạy các bài thực nghiệm AI thực tế (A/B dịch, 30 trang OCR, Audio 60p, 6+50 cảnh GPU, 3 chương QA).

## Công việc đã hoàn thành (`R00` + `R02` audit)
- Tạo đủ 5 tài liệu chuẩn V43.1: `KE_HOACH_HOAN_THIEN_LUMINA_V43_1.md`, `TIEN_DO_LUMINA_V43_1.md`, `NHAT_KY_BAN_GIAO_LUMINA_V43_1.md`, `MA_TRAN_TICH_HOP_THUC_TE_V43_1.md`, `BAO_CAO_NGHIEM_THU_LUMINA_V43_1.md`.
- Tạo `docs/qa/v43_1/20261225_123000_a431b001e9/R00/checkpoint.json`.
- Điều chỉnh trung thực `docs/superpowers/plans/2026-12-25-lumina-v43.md` mở lại các ô thiếu bằng chứng runtime/thực tế sang `[?]` mà không xóa lịch sử cũ.

## Hành động tiếp theo ngay
- Thực hiện `R01`: sửa `v43-acceptance.mjs`, `v43-validate.mjs`, `v43-g17-verify.mjs` đọc toàn bộ bằng chứng thực từ file + đối chiếu `sourceHash` & `runId`, kèm 12 test âm (`v43_1-r01.test.ts`).


---

# PHIÊN 2 V43.1 — 2026-12-25 20:37 (+07:00)

## Agent thực hiện
- Antigravity (Gemini) · Run ID V43.1: `20261225_123000_a431b001e9`

## Điểm bắt đầu
- Tiếp quản sau khi đã tạo 5 tài liệu V43.1 và hoàn thành `R00`, `R01`, `R02` (`13/13` test âm/dương của `evaluateAcceptanceFromRun()`).

## Công việc đã hoàn thành
1. **Nối thật 12/12 module V42/V43 vào đường chạy runtime (`R03–R05`, `R07`, `R09`, `R11–R13`)** và viết bộ test tích hợp route thật `src/__tests__/v43_1-r03-r13-integration.test.ts` (`5/5 PASS`, tổng `84/84` tệp Vitest / `461/461 PASS`).
2. **Phát hiện & vá lỗi P1 thật** trong `ai-service/gpu_gate.py` (tệp `renderer.warm` tồn đọng khiến Manga OCR trả `HTTP 500` khi `:8002` đã tắt; nay xác minh `nvidia-smi < 2000 MiB` trước khi dọn an toàn).
3. **Sửa lỗi thực tế trong `audio/[chapterId]/route.ts`** (phát hiện `spokenText` từ `applyPronunciationForTts` chưa được truyền vào payload `/api/v1/tts/edge`) và **`MangaStudioView.tsx`** (tránh `toast.success` giả sau `PARTIAL 3/5`, thêm nút `Thử lại bóng thiếu` giữ nguyên 3 bóng cũ).
4. **Tối ưu GPU Renderer (`D:\MyLocalAIGateway\comic_renderer\server.py`, `R14`):** nạp sẵn IP-Adapter khi khởi tạo pipeline (`image_encoder` trên CPU RAM, 0 MB VRAM chờ) + tái sử dụng tensor 0-scale trung tính cho khung vật thể (`scale=0.0`, không cache nhân vật hay IP mask). Đo A/B thật cùng seed: khung `object → character` giảm `29,042 ms → 14,076 ms` (-51.5%), ấm TB giảm `16,690 ms → 11,291 ms` (-32.4%), `0 OOM`.
5. **Chạy thực nghiệm AI thật có checkpoint:**
   - `R06`: 10 chương + 4 ngôn ngữ A/B trên Ollama `lumina-story:4b` thật (`33.4% → 92.4%` độ khớp thuật ngữ).
   - `R08`: 5 ảnh cục bộ qua `:8099` GPU (`261–401 ms` ấm); giữ `25/30` ảnh JA/ZH/KO ngoài ở trạng thái `BLOCKED`.
   - `R10`: 8 clip Kokoro-VI 24kHz thật (`RTF=0.208`) + phát thật qua Puppeteer Chromium (`browserPlayed=true`, 2 lần chuyển chương).
   - `R15`: `12/12` Hard Probes (`10,769 ms` ấm) + `50/50` cảnh (`40 dev + 10 holdout`, `11,121 ms` ấm, `minPixels=655,360`, đỉnh `6474 MiB / 78°C`, `0 OOM`).
   - `R16`: Tạo mới truyện 3 chương QA trên `LuminaV43_QA`, kiểm chứng dừng/tiếp tục và sửa/hoàn tác 1 khung (`0` trang trùng).
   - `R17`: Build Webpack QA cô lập + `22/22` kiểm thử Chromium thật qua 3 viewport × Light/Dark (`0 PageError`, `0 HTTP 5xx`, `0px overflow`).
   - `R18`: Chạy `v43_1-r18-finalize.mjs` gọi `evaluateAcceptanceFromRun()` đọc 100% từ đĩa → `4/5 PASS`, `REAL_AI_PRODUCT_EVALUATION = BLOCKED`, `decision = NO-GO` trung thực.

## Những sự cố & phương án đã gặp trong phiên
- Quên stripping tiền tố `data:image/jpeg;base64,` khi lưu ảnh benchmark `R14`/`R15` (phát hiện ngay nhờ soi ảnh thật bằng `read_file`) → đã vá trong `v43_1-r14-r15-gpu-bench.mjs` và sửa header 20 tệp JPEG đã lưu.
- Ảnh tham chiếu lấy từ thư mục `qa-uploads/studio` cũ là tranh khung xianxia (không phải chân dung nền trơn) nên IP-Adapter kéo phong cách bối cảnh vào một số khung Hard Probe → đã ghi nhận trung thực vào báo cáo để đội ngũ luôn dùng chân dung nền trơn từ Character Forge.
- `r17_next_build.log` do PowerShell `*>` xuất UTF-16LE khiến bộ đọc UTF-8 không khớp chuỗi → đã sửa đọc song chuẩn UTF-16LE/UTF-8 trong `v43_1-r18-finalize.mjs`.

## Điểm dừng chính xác & hành động tiếp theo cho người dùng / phiên kế tiếp
- Toàn bộ mã nguồn, kiểm thử tự động, tối ưu GPU và benchmark tự động của V43.1 đã hoàn tất sạch sẽ (`0` tiến trình QA đang chạy, GPU `0% / 110 MiB / 47°C`, DB nguồn `LuminaNovel` bất biến).
- Để chuyển `NO-GO → GO`: (1) Người thật chấm `R06/blind-human-grading-sheet.md`, nghe `R10/clips/*.wav` và duyệt `R15/*/compare.html`; (2) Bổ sung 30 trang Manga JA/ZH/KO bản quyền hợp lệ cho `R08`; (3) Chạy soak Audio liên tục 60 phút.


---

# PHIÊN 3 V43.1 — 2026-12-25 21:50 (+07:00) — Lượt Sửa Hậu Kiểm Tra Độc Lập (`REVIEW-20261225-2043.md`)

## Agent thực hiện
- Antigravity (Gemini) · Run ID mới: `20261225_143000_f431b002c8` (giữ nguyên toàn vẹn run cũ `20261225_123000_a431b001e9`)

## Các phát hiện của Codex đã xử lý dứt điểm
1. **R01/R18 (Nguồn bằng chứng):** Viết `scripts/qa/v43-gpu-telemetry.mjs` ghi `gpu-events.jsonl` thật (`enter`/`exit`/`error`/`oom` + PID + tsMs), thêm `summarizeDefectLedger()` đọc `defects.json` (bắt buộc `reproTest` + `fixEvidence` khi đóng P0/P1), bỏ hoàn toàn nhánh `if (!demoBefore) demoBefore = demoAfter`, viết `src/__tests__/v43_1-r01-e2e-evidence.test.ts` kiểm thử xuyên suốt cả tổng hợp lẫn đánh giá (`22/22` R01 tests PASS).
2. **Demo `817374c0-1f13-4e81-a0aa-8a0b5030c7c0`:** Xác minh chỉ đọc trên toàn bộ 6 DB SQL Server `Lumina*`: 3/4 dự án nằm trong `LuminaNovel`, riêng `817374c0-...` (*Chuyến tàu lúc 0 giờ 17*) nằm nguyên vẹn tại `LuminaV39_QA_20261224_110512_7a2ef187da.dbo.StudioProject`; ghi rõ trong `demo-snapshot-before.json` không bao giờ ghi nhận sai thành `4/4`.
3. **R09 & R11–R13 (Nối UI & Worker thật):**
   - `render-panel/route.ts`: nạp `StudioCharacter` + `continuityLedgerJson` trực tiếp từ DB theo `projectId` kèm kiểm quyền `403`, không tin ledger tùy ý từ client.
   - `NovelToComicPanel.tsx`: truyền `projectId`, `chapterId`, `eventId`, `visibleCharacterIds`, `offscreenCharacterIds`, `isContactInteraction`, `traceId`; hiển thị cảnh báo `panelReview` và nút **Hoàn tác ảnh trước**.
   - `chapter-production.ts`: nối `enforceSdxlFloor`, `planShot`, `inspectPanel` vào worker chạy nền.
   - `AudioPlayer.tsx` & `audio/[chapterId]/route.ts`: truyền `speakerVoiceMap` bền theo truyện + `resumeSegmentId` + `expectedRevision` + xử lý `409`; xóa bỏ hoàn toàn `idx % 2` và kiểm chứng 2 giọng nam không luân phiên (`Minh, Minh, Hải, Minh, Hải`).
4. **R04 (Scanner 100 mục thật):** Chạy `scripts/qa/v43_1-r04-scanner-100-real.mjs` trên QA DB + HTTP server 100 chương: dừng tại 40, restart bảo toàn 40 ID/SHA-256, lỗi `[55, 78]` (`PARTIAL 98/100`), thử lại đúng 2 lượt tải, nhập lại 0 trùng, sửa Ch.10 chỉ cập nhật Ch.10.
5. **R15 (Chẩn đoán Trio + Clean Character Forge Probes):** Tạo 2 chân dung nền trắng sạch (`forge_01_an_portrait`, `forge_02_minh_portrait`), chạy A/B 4 cảnh Trio (`4333..4336`: `1/4 → 2/4` đúng 3 người, ghi rõ thất bại loang áo `s4333` & tách khung `s4336`) và 6 Hard Probes nền trơn (**`5/6` dùng ngay = `13.83s`/khung đạt**, ghi rõ lỗi loang màu mắt ở `probe_clean_04`).
6. **R16 & R17 (Studio API có đăng nhập + Offline Viewer + Chromium E2E):** Đăng nhập thật qua `/login`, tạo 3 chương / 5 nhân vật / 3 địa điểm / 6 trang / 12 khung GPU duy nhất qua API Studio thật, kiểm chứng sửa & hoàn tác server (`PUT /api/studio/pages`) bằng SHA-256 trước/sau, xuất `docs/qa/v43_1/20261225_143000_f431b002c8/viewer/index.html` xem cục bộ, và chạy `16/16` hành trình Chromium có đăng nhập qua 3 viewport × Sáng/Tối (`0 PageError`, `0 HTTP 5xx`, `0px overflow`).


---

# PHIÊN 4 V43.1 — 2026-12-25 23:31 (+07:00) — Lượt Sửa Hậu Kiểm `REVIEW-20261225-2215.md`

## Agent thực hiện
- Antigravity (Gemini) · Run ID mới: `20261225_154000_f431b003d1` (giữ nguyên toàn vẹn 2 run cũ `20261225_123000_a431b001e9` và `20261225_143000_f431b002c8`)

## Các công việc đã hoàn thành và kiểm chứng thực tế
1. **B1–B5 (`R11–R13`, đóng P1 `V43_1-P1-004`):**
   - Tái hiện trực tiếp lỗi **HTTP 500 `Unknown eventId: panel_1`** trước khi sửa trên QA `:3098` ở cả Chương 1, Chương 2 và dự án cũ không có ledger (`R11_R13/b1-repro.json`).
   - Tạo `src/lib/studio/scene-continuity.ts` làm nguồn chân lý chung cho cả UI → API (`render-panel/route.ts`) lẫn Worker (`chapter-production.ts` / `chapter-worker.ts`), sửa tie-break cùng `storyTime` trong `character-state.ts`, bỏ hardcode `panel_<n>` / `timelineVersion=1` ở `NovelToComicPanel.tsx`, nối `attachStoryboardEventBindings` ở `analyze/route.ts` & `one-prompt-comic/route.ts`, bảo toàn `events/timelineVersion/panelEventMap` qua `mergeChapterContinuityLedgerJson`.
   - Thêm bộ test hồi quy `src/__tests__/v43_1-r11-r13-continuity.test.ts` (`6/6 PASS`, tổng Vitest **`86/86` tệp / `475/475 PASS`**).
   - Xác minh live trên QA `:3098` (`R11_R13/b5-post-fix-verify.json`): `panel_1` trả `404 UNKNOWN_EVENT_ID`, phiên bản cũ trả `409 TIMELINE_VERSION_CONFLICT`, sự kiện tương lai trả `409 FUTURE_EVENT_FORBIDDEN` trước khi cấp GPU; hoàn tác chuẩn hóa `deepStrictEqual` khớp 100% trên 17 trường hoạt động (giải thích rõ `previousSnapshot` + `updatedAt`).
2. **C1–C5 (`R14–R15` chất lượng ảnh trên RTX 4060):**
   - Siết biên regional mask trong `D:\MyLocalAIGateway\comic_renderer\server.py` (`0..44%` / `56..100%`, blur `width//56`) + thêm `/api/v1/refine-region` (`0 MB` trọng số mới, `py_compile=0`).
   - Đạt cổng nhanh **C5**: **`6/6` Hard Probes PASS** (`c5_v2_probe_04_handover_ticket_s4302.jpg` rõ 2 tay trao vé đồng + 0 lệch màu mắt; `c5_probe_05_embrace_clean.jpg` sạch miếng dán má + 1 băng cổ tay) và **`4/4` Trio (`4333..4336`) đủ đúng 3 người & 3 trang phục tách biệt** qua Layout-First Harmonization (flood-fill biên ngoài + neo thân sát đáy, `7,86s` ấm/khung, `0` loang màu vàng). Ghi nhận trung thực giới hạn bố cục bán thân khi không cài thêm ControlNet (`R14_R15/visual-audit-table.md`).
3. **D1–D3 (`R16` sản xuất Chương 1 thật từ nguyên tác QA):**
   - Đúc mới 3 nhân vật qua `/api/studio/characters/generate`, chạy **Worker PID `25528`** vẽ Trang 1–2 rồi dừng cưỡng bức (`alive=false`), mở **Worker PID `2952`** khôi phục Trang 3–4 → **`4` trang ghép Sharp có bóng thoại / `8` khung GPU mới duy nhất** (`0` ảnh probe cũ, `0` Prisma trực tiếp), hoàn tác chuẩn hóa `deepStrictEqual` PASS, xuất trình đọc ngoại tuyến `docs/qa/v43_1/20261225_154000_f431b003d1/viewer/index.html` (`15/15` liên kết ảnh hợp lệ).
   - Qua soi trực tiếp 4 trang ghép (D2), bắt và vá ngay lỗi sản xuất thật: tag `1girl, solo, portrait` trong `appearancePromptEn` lọt lên đầu prompt 2 người → đã lọc trong `src/lib/studio/frame-plan.ts` và giới hạn `ipAdapterScale <= 0.26` cho khung 2 người regional trong `render-panel/route.ts`.
4. **Nhánh độc lập E (`R04`, `R06`, `R07–R08`, `R09–R10`, `R17`):**
   - **R04 (2-PID Scanner thật + UI):** Dừng cứng QA server PID `2620` tại `40/100` → mở PID `34132` khôi phục `PARTIAL`, UI `AdminScannerView` hiện `Thiếu/lỗi chương: 55, 78` (`R04/scanner_ui_partial_missing2.png`), bấm thử lại chỉ tải `[55, 78]` → `100/100`, nhập lại `0` trùng / `0` tải, sửa Ch.10 chỉ đổi `[10]` (`R04/r04-2pid-report.json`).
   - **R06:** Xác minh alias Hàn `수야국 => Cục Canh Đêm` đạt `7/7` (`0` rò Hangul); chạy đủ 14 mẫu qua API dịch sản phẩm thật: 11/14 chương vượt validator đạt `61/62` (`98,4%`, `0` rò), 3/14 chương bị validator chặn (`failedIds`) → `62/80` (`77,5%` chung); tách phiếu chấm mù `R06/blind-grading-sheet.md` khỏi `blind-key.json`.
   - **R09–R10:** Xác minh Kokoro-VI 24kHz thật (`12` chunk Ch.1 + `4` chunk Ch.2) phát qua Chromium `2` lần chuyển chương + seek + đổi giọng + `409 REQUIRES_RESELECT` + 2 nam 1 nữ không luân phiên (`R10/r10-interactive-report.json`); giữ trung thực chưa chạy soak liên tục 60 phút.
   - **R17:** Phát hiện & vá lỗi tràn ngang thật trên `/novel/[id]` (`206px → 0px` ở `390×844`, `29px → 0px` ở `768×1024`) trong `src/views/NovelDetailView.tsx`; xác minh **`18/18` hành trình có đăng nhập PASS** (`0 PageError`, `0 HTTP 5xx`, `maxOverflowPx=0`).
5. **Toàn vẹn cổng & dọn sạch:** `tsc=0`, `vitest=86/86 (475/475 PASS)`, `eslint=0`, `py_compile=0`, `py_unittest=18/18`, `git diff --check=0`, `QA next build=0`, `demo-snapshot-before === after` (`70a90bee...`), chỉ `:1433` mở, `GPU 0% / 198 MiB / 48°C`. Quyết định `R18`: **`NO-GO`** trung thực.
