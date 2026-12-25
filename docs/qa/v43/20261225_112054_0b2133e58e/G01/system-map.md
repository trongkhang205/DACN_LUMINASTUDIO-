# Bản Đồ Hệ Thống Toàn Diện — LuminaNovel & Lumina Creative Studio (V43 G01)

- **Run ID:** `20261225_112054_0b2133e58e`
- **Ngày lập:** `2026-12-25T11:35:00Z` (đối chiếu trực tiếp mã nguồn thực tế, gồm cả 25 tệp chưa commit)

---

## 1. Ma Trận Màn Hình → API → Dịch Vụ → Model Thực → Bảng/File → Hiển Thị

| Màn hình / Route | API Route(s) | Dịch vụ / Mô-đun lõi | Model / Engine thực dùng | Bảng DB / Tệp lưu | Nơi hiển thị & Chủ sở hữu mô-đun |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/` (`HomeView`), `/ranking`, `/search`, `/genre/[slug]`, `/novel/[id]` | `/api/search`, `/api/health`, `/api/user/*` | `src/lib/prisma.ts`, `src/lib/algorithm.ts` | Không gọi AI (SQL Server `:1433`) | `Story`, `Chapter`, `User`, `Bookmark`, `ReadingHistory`, `StoryRating` | Trang chủ / Chi tiết truyện (Frontend & Backend Core) |
| `/admin/scanner` (`AdminScannerView`) | `/api/admin/scanner`, `/api/admin/scanner/jobs`, `/api/admin/scanner/mangadex-search`, `/api/admin/story/scrape` | `src/services/CrawlJobManager.ts`, `src/lib/scraper.ts`, `ai-service/crawler_engine.py`, `mangadex_adapter.py`, `lncrawl_adapter.py` | HTTP/curl_cffi + LLM tóm tắt (`lumina-story:4b` / Gemini / Groq) | `Story`, `Chapter`, `ChapterImage`, `public/uploads/` + **in-memory Map** trong `CrawlJobManager` *(mất khi restart!)* | Bảng tiến độ Scanner & Danh mục truyện (Scanner Module) |
| `/translate` (`TranslateView`) | `/api/translate/text`, `/api/translate/image`, `/api/translate/tts`, `/api/translate/pronunciation` | `src/lib/gemini.ts`, `src/lib/manga-translator/nmt-translator.ts`, `src/lib/translation-quality.ts`, `ai-service/main.py` | Mode `fast`: Google NMT miễn phí (hoặc local khi `AI_LOCAL_ONLY=1`); Mode `ai`: `lumina-story:4b` (`:11434`, mặc định `local_first`) → Gemini (`gemini-flash-lite-latest`, 5 keys) → Groq (`llama-3.3-70b-versatile` [404!] → `openai/gpt-oss-120b`) | `localStorage` lịch sử dịch & sổ cá nhân V41 (`V41_PERSONAL_MEMORY`), không ghi DB | Khung dịch nhanh & song ngữ (Translation Module) |
| `/read/[novelId]/[chapterId]` (`ChapterReadView`) | `/api/translation/translate/[chapterId]`, `/api/translation/audio/[chapterId]`, `/api/translation/prefetch-window`, `/api/reader/ai-assistant` | `src/lib/chapter-translation-cache.ts`, `src/lib/audio-emotion.ts`, `src/services/SlidingPrefetchManager.ts`, `src/context/GlobalAudioContext.tsx`, `ai-service/tts_engine.py`, `kokoro_vi_engine.py` | Dịch: `lumina-story:4b` / Gemini / Groq / NMT; Audio: **Kokoro-VI 24kHz ONNX (CPU)** → Kokoro-Multi → Piper ONNX → Edge-TTS → FPT/Google TTS | `Chapter`, `ChapterTranslation`, `StoryGlossary`, SQL view `dbo.V39ChapterText` + trigger `V39GlossaryRevision`; `public/audio/cache/*.ndjson` | Trình đọc chương + Karaoke highlight + Thanh nghe toàn cục (Reader & Audio Module) |
| `/studio`, `/studio/[chapterId]` (`MangaStudioView`) | `/api/manga/translate/scan-page`, `/api/manga/translate/scan-batch`, `/api/manga/translate/start`, `/api/manga/translate/job/[id]`, `/api/manga/translate/page/[id]`, `/api/manga/glossary`, `/api/studio/translate-bubbles`, `/api/studio/rewrite-bubble` | `src/lib/manga-scan-batch-core.ts`, `src/services/MangaTranslationService.ts`, `src/services/MangaPreTranslateManager.ts`, `ai-service/{pipeline,detector,ocr,sorter,inpainter,typesetter,translator}.py` | Detector: `CTD + RT-DETR-v2` ONNX (GPU `:8001`); OCR: `RapidOCR / Manga-OCR`; Inpaint: `LaMa-Manga ONNX` (GPU); Dịch bóng: `lumina-story:4b` / Gemini / Groq / NMT | `MangaTranslationJob`, `MangaPageResult`, `StoryGlossary`, `StudioComicPage` (`panelsJson` v2 + `rawComposedUrl`), `public/uploads/` | Canvas biên tập truyện tranh & dịch đa ngôn ngữ (Manga Localization Module) |
| `/create` (`CreateHubView` → `NovelToComicPanel`, `CharacterForgePanel`, `ChapterProductionQueueBar`), `/my-works` (`MyWorksView`), `/showcase` (`StudioShowcaseView`) | `/api/studio/projects`, `/api/studio/characters/generate`, `/api/studio/novel-to-comic/analyze`, `/api/studio/novel-to-comic/render-panel`, `/api/studio/one-prompt-comic`, `/api/studio/chapter-beats`, `/api/studio/jobs`, `/api/studio/pages`, `/api/studio/gpu-focus`, `/api/studio/dubbing` | `src/lib/studio/{image-gen,styles,layout-geometry,page-composer,page-payload,page-plan,panel-cast,chapter-beat-planner,chapter-production,chapter-execution,chapter-worker,creation-mode}.ts`, `D:\MyLocalAIGateway\comic_renderer\{server,face_detector}.py` | Kịch bản: `lumina-story:4b` / Groq / Gemini; Vẽ ảnh: **Animagine XL 4.0 + Hyper-SD + IP-Adapter Plus SDXL + Dual-CLIP + ONNX Face Refine** (`:8002`, RTX 4060 8GB) | `StudioProject`, `StudioComicChapter`, `StudioComicPage`, `StudioCharacter`, `StudioNovelChapter`, `StudioRenderJob`, `public/uploads/studio/` | Xưởng Sáng Tạo, Kho của tôi, Cộng đồng Showcase (Creative Studio Module) |
| `/guide`, `/guide/[slug]` (`GuideCenterView`, `GuideTour`, `GuideAssistant`) | Không gọi API ngoài (100% local grounded) | `src/lib/guide/{catalog,tours,answer}.ts` | Rule-based + tìm kiếm tiếng Việt không dấu (0 GPU) | `public/guide/v40/*.svg` | Trung tâm Hướng dẫn & Trợ lý nhanh (Guide Module) |

---

## 2. Tính Năng Chỉ Có Trong Test / Cờ Tắt / Chưa Nối Vào Luồng Chạy Thật (Phát hiện thực tế G01)

| Thành phần / Cờ | Trạng thái thực tế trong mã nguồn | Ghi chú kiểm toán |
| :--- | :--- | :--- |
| `src/lib/studio/panel-direction.ts` (`planShot`) | **CHỈ CÓ TRONG TEST & SCRIPT V42** (`v42-g03.test.ts`, `v42-real-showcase.mjs`) | Chưa được import trong `render-panel/route.ts`, `chapter-execution.ts` hay `NovelToComicPanel.tsx`! |
| `src/lib/studio/panel-quality.ts` (`resolvePanelQuality`) | **CHỈ CÓ TRONG TEST** (`v42-g06.test.ts` + constant dùng bởi `panel-review.ts`) | Chưa nối vào `render-panel/route.ts` hay `image-gen.ts`! |
| `src/lib/studio/panel-review.ts` (`inspectPanel`, `applyPanelRevision`) | **CHỈ CÓ TRONG TEST** (`v42-g07.test.ts`) | Chưa nối vào API/UI sửa từng khung! |
| `src/lib/studio/v42-flags.ts` (`V42_DIRECTION`, `V42_LAYOUT`, `V42_QUALITY`, `V42_REVIEW`) | **MẶC ĐỊNH TẮT** (`=== "1"`) và chưa có API route nào đọc | Cần G06/G15 tích hợp có kiểm soát cờ |
| `src/lib/studio/panel-rhythm.ts` (`suggestRhythm`) | Đã import trong `src/lib/studio/page-plan.ts`, nhưng cần kiểm tra UI/worker có truyền `rhythm` hay dùng mặc định cũ | Xác minh tại G06 |
| `src/lib/v41-flags.ts` (`V41_PERSONAL_MEMORY`) | **MẶC ĐỊNH TẮT** (`=== "1"`) | Kiểm tra cả 2 nhánh bật/tắt tại G03 |
| `V43_COVERAGE` | **CHƯA TỒN TẠI** | Dự kiến tạo tại G09 |

---

## 3. Đường Dự Phòng (Fallback) & Điểm Chuyển Dữ Liệu Ra Ngoài Máy (Outbound)

| Đường gọi ngoài máy | Tệp nguồn | Điều kiện kích hoạt | Cách khóa khi QA / Local-only |
| :--- | :--- | :--- | :--- |
| Google Gemini API (`generativelanguage.googleapis.com`) | `src/lib/gemini.ts`, `ai-service/key_router.py` | Khi `AI_LOCAL_ONLY` tắt & Ollama lỗi/timeout (hoặc `AI_PRIORITY_MODE=cloud_first`) | `AI_LOCAL_ONLY=1` + firewall socket `v39-offline.cjs` |
| Groq Cloud API (`api.groq.com`) | `src/lib/gemini.ts`, `ai-service/key_router.py`, `src/app/api/studio/chapter-beats/route.ts` | Khi Gemini lỗi/quota hoặc tạo beat-sheet | `AI_LOCAL_ONLY=1` |
| Google Translate Free NMT (`translate.googleapis.com`) | `src/lib/manga-translator/nmt-translator.ts` | Chế độ dịch `fast` hoặc fallback cứu bóng thiếu | Ném lỗi khi `AI_LOCAL_ONLY=1` |
| Edge-TTS / FPT TTS / Google TTS | `ai-service/tts_engine.py`, `src/app/api/translation/audio/[chapterId]/route.ts` | Fallback khi Kokoro-VI timeout (`>10s`) hoặc Piper lỗi | Kokoro-VI + Piper chạy 100% local CPU |
| Nguồn Crawl Internet (MangaDex / Web Novel) | `ai-service/{crawler_engine,mangadex_adapter,lncrawl_adapter}.py`, `src/lib/scraper.ts` | Khi Admin chạy Scanner trên URL thật | Kiểm tra SSRF `url-security.ts` + dùng fixture adapter cục bộ khi QA |
