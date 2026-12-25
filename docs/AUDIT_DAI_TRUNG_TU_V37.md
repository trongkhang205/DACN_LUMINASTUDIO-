# HỒ SƠ TỔNG RÀ SOÁT ĐẠI TRÙNG TU TOÀN DỰ ÁN (V37 — COMPLETE EVIDENCE REGISTER)
> **Ngày hoàn tất rà soát:** 2026-12-21
> **Trạng thái:** **HOÀN TẤT 5/5 PHÂN KHU (100% MÃ NGUỒN NEXT.JS + PRISMA + PYTHON AI-SERVICE :8001 + GPU RENDERER :8002)**
> **Tổng số phát hiện đã xác minh (`file:line`, đã khử trùng lặp):**
> - **12** Hạng mục nâng cấp & cải tiến cốt lõi đã chốt cùng người dùng (`A01 → A12`)
> - **10** Lỗi nghiêm trọng **CRITICAL** (`C01 → C10`)
> - **49** Lỗi ưu tiên cao **HIGH** (`H01 → H49`)
> - **45** Lỗi trung bình **MEDIUM** (`M01 → M45`)
> - **5** Lỗi nhỏ / tối ưu **LOW** (`L01 → L05`)
> - **Tổng cộng: 121 hạng mục (109 lỗi kỹ thuật + 12 hạng mục nâng cấp kiến trúc).**

---

## PHẦN I — 12 HẠNG MỤC NÂNG CẤP CỐT LÕI (`A01 → A12`)

### Nhóm 1 — Ghép Chap Truyện Tranh & Quản Trị Tác Phẩm
- [ ] **A01 — Kiến trúc 3 tầng Chương (Chap) cho Truyện Tranh (`StudioProject → Chap → Pages`):** Nâng cấp `StudioComicPage` thêm `chapterNumber` (default `1`) và `chapterTitle` (nullable), chọn Chap đích ngay ở `/create`, tự gắn số Chap & tên Chap khi nạp từ Đạo diễn Đa Chương (`ArcPlannerPanel`), bộ công cụ **Quản lý Chap (Tạo Chap / Đổi tên Chap / Chuyển trang sang Chap khác / Đổi thứ tự trang / Gộp Chap)** ở `/my-works`, và thanh chọn Chap + nút **Chương trước / Chương sau** trong Trình đọc Full Màn Hình (`/my-works` & `/showcase`).
- [ ] **A02 — Bỏ cắt cụt `/showcase` (4 trang / 3 chương):** `src/app/showcase/page.tsx:39-58` và `src/app/api/studio/showcase/route.ts:42-58` đang dùng `pages: { take: 4 }` và `novelChapters: { take: 3 }`. Chuyển danh sách sang chỉ tải metadata + `_count`, tạo `GET /api/studio/showcase/[id]` trả trọn bộ theo từng Chap khi người dùng bấm đọc.
- [ ] **A03 — Quản trị tác phẩm đầy đủ ở `/my-works`:** Đổi tên/mô tả tác phẩm (`PATCH /api/studio/projects/[id]`), chọn bất kỳ trang nào làm ảnh bìa (`coverUrl`), và tải trọn 1 Chap (ghép dải Webtoon dọc hoặc gói ảnh).
- [ ] **A04 — Cộng đồng `/showcase` đầy đủ:** API tăng lượt xem (`POST /api/studio/showcase/[id]/view`), ô tìm kiếm trực tiếp, deep-link chia sẻ `?work=<id>`, và nút **Xuất bản lên Kho Truyện Chính (`Story / Chapter / ChapterImage`)**.
- [ ] **A05 — Gỡ trần cắt cứng `6.000` ký tự chuyển thể Tiểu thuyết:** `src/app/api/studio/novels/route.ts:39` (`rawText.slice(0, 6000)`). Nâng lên tối đa `60.000` ký tự + bộ chọn phân đoạn (Phần 1 / Phần 2 / Phần 3) ngay trên `NovelToComicPanel`.
- [ ] **A06 — Tiện ích Phòng Biên Tập `/studio`:** Thêm nút **"Dọn bàn / Tạo phiên mới"** và nút **Xóa riêng từng trang** trên danh sách trang bên trái.

### Nhóm 2 — Lồng Tiếng & Dịch Thuật
- [ ] **A07 — Nối dây trọn vẹn `breathCue` (V35) & `shape: "whisper"` vào Lồng tiếng:** `src/lib/studio/dubbing.ts:86-100,427,524-561` + `src/components/studio/StudioDubbingPlayer.tsx:196-205` — truyền đầy đủ `breathCue` và giữ nguyên `shape: "whisper"` lên `POST /api/studio/dubbing` để tăng độ biểu cảm nhịp thở chiến đấu và thì thầm.
- [ ] **A08 — Lồng tiếng đa ngôn ngữ tự động:** `src/app/api/studio/dubbing/route.ts:91-97` & `StudioDubbingPlayer.tsx:316` — dùng `detectLanguageQuick` tự chọn giọng Edge Neural & Web Speech đúng ngôn ngữ (`vi-VN`, `en-US`, `ja-JP`, `ko-KR`, `zh-CN`...) thay vì khóa cứng Tiếng Việt.
- [ ] **A09 — Sửa sai nhãn Engine khi chuyển sang `Trình duyệt (0 tải)`:** `StudioDubbingPlayer.tsx:360,505-516` đang hiển thị sai thành `Kokoro-VI Offline` và giữ tên giọng Kokoro.
- [ ] **A10 — Lưu bền vững phân vai giọng (`voiceOverrides`) + Nhảy thẳng tới câu thoại:** Lưu `voiceOverrides` theo `projectId` vào `localStorage`, sửa stale closure giữa chừng (xem `H14`), và thêm danh sách bấm nhảy thẳng tới câu thoại bất kỳ trong `StudioDubbingPlayer`.
- [ ] **A11 — Dịch bóng thoại (`/api/studio/translate-bubbles`) không chết `502` & giữ xưng hô:** `src/app/api/studio/translate-bubbles/route.ts:118-163` — thêm fallback sang `SmartFreeTranslator` (NMT) khi LLM lỗi, truyền kèm tên `speaker` để AI giữ đúng xưng hô Tiếng Việt.
- [ ] **A12 — Ưu tiên `Referer` TruyenQQ khi quét OCR Manga cào:** `src/app/api/manga/translate/scan-page/route.ts:50-59` — ưu tiên `https://truyenqq.com.vn/` đầu tiên cho CDN `cc3t.net` / `hinhhinh.com` / `truyenvua.com` và nâng timeout từ `8s` lên `15s`.

---

## PHẦN II — 10 LỖI NGHIÊM TRỌNG CRITICAL (`C01 → C10`)

- [ ] **C01 [Zone 1+2 — Bảo mật SSRF/TLS/Puppeteer]:** Chuỗi SSRF nhiều hướng + tắt xác thực TLS (`rejectUnauthorized: false`) + không kiểm tra redirect/link `<a href>` chương cào được + cờ Puppeteer `--disable-web-security` tại `src/app/api/admin/scanner/route.ts`, `src/app/api/admin/importer/route.ts`, `src/services/crawler/CrawlJobManager.ts`, `src/services/crawler/PuppeteerService.ts:31-37`.
- [ ] **C02 [Zone 2 — Đọc Truyện Chữ hỏng Dark Mode & Cài đặt chữ]:** `src/app/globals.css:371-382` khóa cứng `.novel-content-text p { line-height: 2.4; color: rgba(26,10,20,0.85); }` và `.novel-content-text span { font-family: ... }`, vô hiệu hóa cỡ chữ/giãn dòng/font người dùng chọn và làm chữ tối thui trên nền Dark/Slate/OLED.
- [ ] **C03 [Zone 3 — Mất chữ vĩnh viễn khi dịch chương dài]:** `src/app/api/translation/translate/[chapterId]/route.ts:288` dùng regex `/[\s\S]{1,1400}(?:\n|$)/g` âm thầm **xóa mất phần đầu của mọi đoạn văn >1.400 ký tự** rồi lưu đè bản cụt vào SQL Server.
- [ ] **C04 [Zone 3 — Nát định dạng ngoặc kép mọi chương dịch]:** `src/services/translation/text-preprocessor.ts:124-136` (`splitDialogues()`) đưa dấu ngoặc kép đóng (`"`, `”`) vào tập tách đoạn, chèn `\n\n` trước mọi dấu ngoặc đóng và tách nhầm dấu gạch nối giữa câu.
- [ ] **C05 [Zone 3 — Treo Event Loop FastAPI `:8001`]:** `ai-service/main.py` & `ai-service/crawler_engine.py` gọi đồng bộ `socket.getaddrinfo()` và giải mã CPU nặng `cv2.imdecode` (tới 6×15MB ảnh) ngay trên asyncio event loop.
- [ ] **C06 [Zone 3 — Nghẽn dịch văn bản vì khóa nhầm GPU Semaphore]:** `ai-service/main.py:267` endpoint dịch chữ thuần `/api/v1/translate` chiếm `GPU_MANGA_SEMAPHORE(1)` thay vì `TEXT_TYPESET_SEMAPHORE(12)` → đứng hình toàn bộ chức năng đổi ngôn ngữ khi đang dịch Manga; `/health` báo sai giới hạn `3`.
- [ ] **C07 [Zone 4 — Lỗi HTTP 400 đúc nhân vật khi chọn chế độ GPU Nháp]:** `src/components/studio/NovelToComicPanel.tsx:669` gửi `quality: "draft"` lên `POST /api/studio/characters/generate`, trong khi `src/app/api/studio/characters/generate/route.ts:32` chỉ chấp nhận `z.enum(["fast", "ultra"])` → vỡ ngay luồng 1-Bấm & Vẽ khóa mặt ở chế độ "Nháp (~9s)".
- [ ] **C08 [Zone 5 — Toàn bộ 56 class `dark:*` bị vô hiệu trong Tailwind v4]:** `src/app/globals.css:1` thiếu `@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));`, khiến 56 class `dark:*` trên 15 tệp bám theo OS thay vì nút đổi Light/Dark của web.
- [ ] **C09 [Zone 5 — Phụ thuộc bóng ma `framer-motion`]:** `package.json` chỉ khai báo `motion` nhưng 10+ component UI import trực tiếp `"framer-motion"` (rủi ro gãy build khi cài sạch `node_modules`).
- [ ] **C10 [Zone 5 — Trang `/settings` hoàn toàn vô tác dụng]:** `src/app/settings/page.tsx:54-67,131-147` ghi khóa `lumina_voice`/`lumina_autoplay`/`lumina_fontsize` và không gọi `/api/user/settings`, trong khi `AudioPlayer` đọc `nebula_*` → đổi cài đặt không có hiệu lực.

---

## PHẦN III — 49 LỖI ƯU TIÊN CAO HIGH (`H01 → H49`)

### 3.1 Bảo mật, Xác thực & Cơ sở dữ liệu (9 lỗi — Zone 1)
- [ ] **H01 (`url-security.ts:6-46`):** Lỗ hổng vượt SSRF: IPv4-mapped IPv6 dạng hex rút gọn (`[::ffff:a10:1]`), CGNAT `100.65..127.x.x`, multicast/reserved/NAT64, và DNS rebinding TOCTOU.
- [ ] **H02 (`/api/assistant/chat`, `/api/reader/ai-assistant`, `rate-limit.ts:19-30`, `auth.ts:36-41`):** Endpoint AI tốn tài nguyên không yêu cầu đăng nhập + giả mạo IP dễ dàng qua header `CF-Connecting-IP`/`X-Forwarded-For`.
- [ ] **H03 (`rate-limit.ts:44-50`):** Bộ dọn bucket xóa mọi khóa sau 10 phút bất kể `windowMs`, làm hết hạn sớm khóa chống brute-force 15 phút/60 phút.
- [ ] **H04 (`auth.ts:80-108`):** Google OAuth tự ghép tài khoản theo email mà không kiểm tra `email_verified === true` (nguy cơ chiếm tài khoản trước khi xác minh).
- [ ] **H05 (`auth.ts:149-153`):** Tài khoản đã bị xóa vẫn giữ JWT hợp lệ (`token.id` không bị xóa); Admin bị hạ quyền vẫn giữ quyền tối đa 5 phút và fail-open khi DB lỗi.
- [ ] **H06 (`auth/forgot-password`, `auth/reset-password`, `password-reset.ts:222`):** Đổi/reset mật khẩu không thu hồi JWT 7 ngày cũ (thiếu `tokenVersion`); `forgot-password` làm lộ tài khoản (`404`/`GOOGLE_ONLY`), thiếu rate-limit theo email & chỉ giữ 1 OTP hiệu lực; HTML email nhúng `username` chưa escape (HTML injection).
- [ ] **H07 (`api/proxy/route.ts:151,198-227`):** Proxy mở không xác thực cho phép tải tới 8MB/300rpm, không kiểm tra magic-byte ảnh (`detectSafeImageExt`), regex MangaDex không neo đầu cuối, VÀ **trả HTTP 415 ngay ở lần thử đầu gặp trang HTML chặn hotlink, hủy toàn bộ vòng lặp Referer & mirror dự phòng**.
- [ ] **H08 (`admin/novels/[id]/route.ts:88-145`, `admin/story/approve/route.ts:37-87`):** Vỡ giới hạn 2.100 tham số SQL Server (`{ in: chapterIds }`) khi xóa/từ chối truyện ≥2.100 chương; `rebuild` xóa chương đụng FK `Transaction.chapterId` (`NoAction`); xóa truyện/đổi avatar để lại tệp rác trên đĩa.
- [ ] **H09 (`api/user/library/route.ts:16-26`, `admin/novels`, `admin/users`, `admin/story/pending`):** `findMany` không phân trang + truy vấn thừa `NVarChar(Max)` (tải toàn bộ nội dung text mọi chương trong lịch sử đọc rồi vứt bỏ).

### 3.2 Dịch thuật, Manga OCR, Âm thanh & `ai-service :8001` (11 lỗi — Zone 3)
- [ ] **H10 (`karaoke-matcher.ts:83-88`, `AudioPlayer.tsx:845,981,1377`):** Bấm chữ để tua (click-to-seek) và tô sáng Karaoke bị lệch hoàn toàn ở chế độ Radio Drama (`multiVoice`).
- [ ] **H11 (`AudioPlayer.tsx:1214-1275,1280-1349`):** Race condition gọi `audio.play()` 2 lần khi chuyển đoạn + vòng lặp `requestAnimationFrame` quay 60 FPS liên tục ngay cả khi đang tạm dừng.
- [ ] **H12 (`ai-service/tts_engine.py:490-577`):** `kokoro_multi_engine.py` chưa được nối dây — mọi ngôn ngữ ngoài Tiếng Việt bị bỏ qua Kokoro-82M local và rơi thẳng xuống `gtts`.
- [ ] **H13 (`public/audio`, `public/uploads`, `cleanup-cache.js`):** Phình 1,92 GB rác đĩa (`public/audio` 901MB + `public/uploads` 1,017MB gồm cả `vitest_tmp`), ghi đồng bộ không atomic, `cleanup-cache.js` chỉ chạy 1 lần lúc khởi động và bỏ qua `studio`/`avatars`.
- [ ] **H14 (`StudioDubbingPlayer.tsx:161,196-205`):** Stale closure khiến đổi giọng nhân vật (`voiceOverrides`) giữa lúc đang phát bị bỏ qua + `cacheRef` giữ vô hạn base64 WAV gây rò RAM.
- [ ] **H15 (`translate/[chapterId]/route.ts:39-41`, `SlidingPrefetchManager.ts:57`):** `detectContentLanguage` / `detectQuickLang` nhận nhầm Tiếng Pháp/Tây Ban Nha/Anh có dấu thành Tiếng Việt → **bỏ qua không dịch!**
- [ ] **H16 (`MangaTranslationService.ts`):** Header `multipart/form-data` đặt tay mất boundary, tọa độ pixel lưu nhầm thành `%`, trang kẹt trạng thái `PROCESSING` mãi mãi, `getLatestJobByChapter` trả bản nháp CŨ NHẤT thay vì mới nhất, `memoryJobs` phình vô hạn.
- [ ] **H17 (`job/[id]/publish/route.ts`, `manga-chapter-cache.ts:17,46`):** Đường dẫn `/api/uploads/manga/published/` bị `manga-chapter-cache.ts` từ chối (không bao giờ đồng bộ sang Trình đọc!), cắt chuỗi `job_draft_` sai, thiếu parser kích thước WebP.
- [ ] **H18 (`ai-service/{typesetter,inpainter,key_router,main,tts_engine}.py`):** Lỗi đa luồng & VRAM Python: `FreeTypeFont` dùng chung không khóa lock giữa các thread, `SimpleLama` không lock/không xả VRAM, cờ `_INIT_FAILED = True` đóng băng vĩnh viễn engine khi gặp OOM thoáng qua, `_DNS_SAFE_CACHE` & `key_router.py` thiếu lock khởi tạo.
- [ ] **H19 (`ai-service/ocr.py:42-49`):** Khóa cứng model đã khai tử trả 404 (`gemini-2.5-flash`), chỉ dùng 1 key duy nhất, không xoay vòng/fallback.
- [ ] **H20 (`manga-translator/algorithm.ts:74-93,255`, `job/[id]/stream/route.ts`):** SSRF kiểm tra sơ sài + còn sót regex debug xóa bóng thoại bắt đầu bằng `wistria|sword|wand`; SSE `stream` có `cancel()` rỗng gây zombie Prisma interval + thiếu `verifyChapterAccess()`.

### 3.3 Kho Truyện Chính, Trình Đọc, Cào Truyện & Admin (9 lỗi — Zone 2)
- [ ] **H21 (`read/[novelId]/[chapterId]/page.tsx:135-138`):** Lược bỏ `contentOriginal` trên truyện đã dịch → người đọc chuyển về Bản gốc (`auto`) vẫn hiện Tiếng Việt.
- [ ] **H22 (`LibraryView.tsx:88-90`, `library/page.tsx`, `history/page.tsx`):** Nút Xóa trong Tủ truyện không có `onClick`; `library` & `history` truyền nguyên đối tượng Prisma chưa ánh xạ vào `NovelCard` (hỏng trạng thái, mất tổng chương, mất link đọc tiếp `chapterId`) và truy vấn theo `email` thay vì `id`.
- [ ] **H23 (`/ranking`, Trang chủ Spotlight):** Lấy top N toàn cục trộn lẫn Novel & Manga trước khi lọc client → tab Manga có thể trống trơn (0 truyện).
- [ ] **H24 (`scrapeStory`):** Coi HTTP 301/302 là cào rỗng thành công, làm rớt `tags`/`mainCharacter`, tạo trùng truyện chờ duyệt.
- [ ] **H25 (`CrawlJobManager`):** Bấm Hủy không abort hầu hết lệnh axios và ghi đè trạng thái hủy thành `FAILED`.
- [ ] **H26 (`CrawlJobManager`):** Lỗi vỡ font GBK truyện chữ Trung ở nhánh Node fallback + sai thứ tự chương khi mục lục giảm dần / đuôi số URL.
- [ ] **H27 (`admin/importer`):** Âm thầm kẹp tối đa 10 chương (giao diện ghi 20) và để truyện 0 chương ở trạng thái đã duyệt.
- [ ] **H28 (Admin Novel Create/Edit):** Xóa trắng ô ngày ở Sửa truyện gây crash `RangeError`; Tạo/Sửa thiếu trường `category`/`sourceUrl`/validation + gắn sai nhãn `status=2`.
- [ ] **H29 (Cache Revalidation):** `revalidateTag("rankings")` không bao giờ được gọi; mọi thao tác Admin thêm/sửa/xóa truyện không gọi `revalidatePath` cho `/`, `/ranking`, `/genre`.

### 3.4 Xưởng Sáng Tạo AI, Engine Truyện & GPU Renderer `:8002` (13 lỗi — Zone 4)
- [ ] **H30 (`canvas-renderer.ts:127-164`, `StudioBubbleOverlay.tsx:66-114`, `MangaStudioView.tsx:2772-2780`):** Bóng thoại `shape: "whisper"` vẽ ra bị tàng hình (chỉ thấy đuôi tam giác lơ lửng) trong `/studio` Canvas & Overlay, thiếu tùy chọn trong bộ chọn hình dáng.
- [ ] **H31 (`api/studio/pages/route.ts:124-156`, `page-payload.ts:74-120`, `page-composer.ts:152-238`):** Lệch tọa độ và hình dáng bóng thoại giữa Sharp SVG Composer và HTML Canvas Renderer trên 5 mẫu bố cục (`manga_establishing`, `manga_dialogue_rhythm`, `manga_impact_splash`, grid lẻ) + `snugBh`/`cloud` không đồng nhất.
- [ ] **H32 (`MangaStudioView.tsx:541-702,1502-1657`, `api/studio/pages/route.ts:201-480`):** Undo/Redo không xóa khi đổi trang (Ctrl+Z ở Trang 2 dán đè bóng Trang 1!), side-effect trong React state updater chạy 2 lần ở StrictMode, bấm Lưu trang 0 bóng thoại bị bỏ qua không lưu DB, Khôi phục trang cũ tạo bóng 2 lớp, mất sạch `mangakaMeta` mỗi lần lưu/khôi phục.
- [ ] **H33 (`api/studio/pages/route.ts:165-252`, `prisma/schema.prisma:388-421`):** `POST /api/studio/pages` thiếu kiểm tra `existing.projectId === project.id` (ghi đè chéo dự án), deduplication báo nhầm khi cố tình tạo trang mới cùng khung ảnh, và tính `nextNum` không nằm trong transaction + thiếu unique constraint.
- [ ] **H34 (`pages/route.ts`, `characters/generate/route.ts`, `characters/[id]/route.ts`, `projects/[id]/route.ts`):** Dọn snapshot bỏ sót `panels[i].imageUrl` + reroll/trim variant để rác ảnh trên đĩa + thiếu truyền `userId` vào `deleteStudioUploadSafely` + xóa nhân vật gốc làm chết ảnh biến thể (`variantsJson`) của mọi bản Remix.
- [ ] **H35 (`NovelWriterPanel.tsx:31,261-365`, `api/studio/novels/write/route.ts:106-119`):** `NOVEL_DRAFT_KEY` dùng chung giữa các bộ tiểu thuyết + thiếu kiểm tra `existing.projectId === project.id` → đổi sang bộ rỗng và bấm Lưu sẽ ghi đè nhầm chương của bộ cũ; sửa tay không cập nhật lại `summaryVi`.
- [ ] **H36 (`NovelToComicPanel.tsx:825,1049-1182,1402-1406,1770-1778`, `ArcPlannerPanel.tsx:114-125,375-387`):** Stale closure `layoutTemplate` trong 1-Bấm, cắt mất Trang 6 của chương 6 trang, `handleLoadSavedPage` bỏ rơi 3 bố cục V35, `ArcPlannerPanel` không truyền `scriptQualityMode`/`voiceBible`/`nextLedger`, `adaptiveIpScale` là mã chết không gửi lên server.
- [ ] **H37 (`src/lib/studio/comic-ai.ts:456-460,632-642,953-963,1168-1467`):** `polishComicScriptDialogues` thiếu `existingCast` (biến toàn bộ thoại nhân vật đã khóa thành hộp dẫn chuyện vàng!) VÀ chạy SAU `auditAndPolishMangakaBubbles` khiến kết quả polish không được kiểm duyệt.
- [ ] **H38 (`src/lib/gemini.ts:263,392,471-535,696-829`):** Gọi `/api/v1/unload` vô điều kiện 2 lần làm gỡ mất Animagine XL 6GB ngay giữa mẻ vẽ nhiều khung; `askGroqText` phớt lờ `cloudBudgetMs` gây treo >45s làm bỏ qua Local Ollama fallback; Tier-3 Ollama bỏ qua `passesQualityGate`; cache rỗng `probeOllamaModels` 30s.
- [ ] **H39 (`render-panel/route.ts:20-56,163-179`, `styles.ts:601,730-757`):** `render-panel` biên dịch kép `imagePromptEn` nhưng thiếu `subjectCountTag` → làm cảnh 2 nhân vật sụp về `1boy, male focus` hoặc lặp tag `fighting`.
- [ ] **H40 (`comic_renderer/server.py:306,1167-1211`):** Phục hồi CUDA OOM gọi `_unload_pipeline()` làm VRAM trống >6000MB nên lần thử lại tiếp tục chọn `gpu_unet` thay vì `cpu_offload` → dính OOM y hệt lần 2!
- [ ] **H41 (`comic_renderer/server.py:1121-1216`):** Nếu lần vẽ đầu tiên lỗi non-OOM, `_last_used_at` vẫn là `0.0` → ghim chết 6GB VRAM mãi mãi; `_idle_watchdog` không có `try/except`; `_unload_pipeline` đồng bộ chặn event loop `/health`; `@app.on_event("startup")` đã deprecated.
- [ ] **H42 (`comic_renderer/server.py:432-470,566-648,868-902,1040-1079`):** Biến local `pe/npe/ppe/nppe` vẫn giữ tensor trên GPU trong lúc chạy Face Detailer & kiểm tra VRAM spill; nhánh fallback Dual-CLIP nạp đồng thời cả 2 text encoder lên GPU cùng UNet → chắc chắn OOM trên 8GB VRAM.

### 3.5 Giao diện Toàn Cục, Theme, Hiệu năng & Vận hành (7 lỗi — Zone 5)
- [ ] **H43 (`NovelCard.tsx:44`):** `bg-white/90` không có override Dark Mode → badge điểm đánh giá chữ trắng trên nền trắng không đọc được.
- [ ] **H44 (`src/app/not-found.tsx`, `src/app/global-error.tsx`, `novel/[id]`, `read/`):** Thiếu trang 404 & global error chuẩn Next.js; lỗi không tìm thấy truyện hoặc mất DB trả HTTP 200 kèm màn lỗi cứng `#0D0D0D`.
- [ ] **H45 (Theme & FOUC):** Kiến trúc theme bị xé lẻ (`next-themes` class vs `data-theme` vs 11 hook `MutationObserver` + `<Toaster>` luôn sáng) + nháy trắng FOUC khi tải trang ở Dark Mode (`Header`, `AuthShell`, `loading.tsx`, `BannerCarousel`, `MobileBottomNav`).
- [ ] **H46 (`Header.tsx:135-197`):** Header trong suốt đè chữ khi cuộn, thuộc tính `drag` không giới hạn cho phép kéo Header bay ra ngoài màn hình, ẩn mất link menu desktop ngay khi `scrollY > 20`.
- [ ] **H47 (`AdminSidebar`):** `hidden lg:block` khóa hoàn toàn menu Admin trên màn hình `<1024px` + khớp đường dẫn tuyệt đối làm mất highlight ở trang con.
- [ ] **H48 (`GlobalAudioHost`):** Gói tĩnh toàn bộ `AudioPlayer` (2.393 dòng) + `AudioSceneVisualizerModal` vào `RootLayout` tải trên mọi trang web.
- [ ] **H49 (`start_production.bat`, `/api/health`, `/`):** Script khởi động khóa cứng đường dẫn, không kiểm tra `.next\BUILD_ID`/venv/cổng (vòng lặp crash 2 giây vô hạn); thiếu endpoint `/api/health`; trang chủ `/` cache trạng thái rỗng 60s khi SQL Server tạm ngắt.

---

## PHẦN IV — 45 LỖI TRUNG BÌNH MEDIUM (`M01 → M45`) & 5 LỖI NHỎ LOW (`L01 → L05`)

### Medium (`M01 → M45`)
- **Bảo mật & API (Zone 1):** `M01` `session.update()` tin tưởng `name`/`image` tùy ý; `M02` `PATCH /api/user/settings` và cập nhật `chapterImage` không atomic; `M03` `user/comment` cho phép gán `chapterId` chéo truyện / truyện chưa duyệt; `M04` Map phình vô hạn (`concurrency-guard`, `MangaPreTranslateManager`, `password-reset`); `M05` SSE scanner không dừng khi client ngắt + `uploads/[...path]` dùng `fs.readFileSync` đồng bộ thiếu `Range`; `M06` rò `error.message` + `Number(undefined)→NaN` ở `PUT admin/novels/[id]` + `req.json()` không bọc `try/catch` + `P2002`/`P2025` + `401` vs `403`.
- **Đọc truyện, Danh mục & Admin (Zone 2):** `M07` Trang chủ "Mới nhất" vô tác dụng + truy vấn thừa `completedNovels`; `M08` Trang Thể loại "Mới nhất" sắp xếp theo số chương; `M09` `failedMangaPages` kẹt khi đổi chế độ; `M10` `ChapterReadView.tsx:2568` kiểm `"original"` thay vì `"auto"`; `M11` Quét lại trang manga lỗi thiếu `pageIdx`/cache/dubbing; `M12` Màu highlight Karaoke bị khóa cứng CSS `#E91E8C`; `M13` Dịch chương lỗi không khôi phục `selectedLang`; `M14` `NovelDetailView` đánh giá không cập nhật điểm hiển thị & nút đọc bỏ qua `lastReadChapterId`; `M15` Admin danh sách cũ sau mutate / double-click từ chối / `catch` im lặng ở manga-jobs / nút 3 chấm dòng user chết.
- **Dịch thuật, Âm thanh & `ai-service` (Zone 3):** `M16` `AudioPlayer` "Hình dung" cắt sai vị trí chương; `M17` `engine="GOOGLE"` không định tuyến tới Google TTS & `pendingSeekTargetRef` có thể đóng băng Karaoke; `M18` `kokoro_vi_engine.py` đọc sai `1,000`/`3.5` & gán nhầm thoại ngoặc >360 ký tự; `M19` `NMTBaseTranslator` thiếu trần ký tự mỗi batch; `M20` `typesetter.py` thiếu bảo vệ tương phản chữ sáng trên nền sáng & tính độ rộng đa chữ viết; `M21` `ai-service/main.py:692` khóa cứng `reload=True`; `M22` `/api/translate/text` gom mất `\n\n`; `M23` `/api/manga/upload` để lại file rác khi upload lỗi nửa chừng.
- **Studio, AI & GPU Renderer (Zone 4):** `M24` `client-page-composer.ts` bỏ qua các bố cục Manga & tải file JPEG dưới đuôi `.png`; `M25` `syncCanvasBubblesBackToPanels` lệch chỉ số khi có khung chưa vẽ; `M26` Chuyển đoạn trích Audio → Studio bị fetch chương ghi đè; `M27` `showcase/like` race condition & `likesCount` cũ; `M28` Hàng đợi `StudioRenderJob` chưa có worker xử lý; `M29` Prefetch thừa ở `/studio` standalone & sub-panel lưu tạo nhầm trang DB; `M30` `POST /api/studio/dubbing` không kiểm soát quota/cache đĩa; `M31` Trùng từ đơn Tiếng Việt trong `matchCastCharactersForPanel` (như `"tuyết"`, `"phong"`, `"minh"`); `M32` `arc-planner.ts` vứt bản Batch 1 khi Batch 2 lỗi & nhầm tiêu đề mục lục; `M33` `extractJsonObject` cắt ngoặc dễ gãy + `image-gen.ts` `force=true` probe / thiếu tham số trong cache key / chỉ dùng 1 Gemini key / thiếu unload toàn bộ model Ollama; `M34` `server.py` khóa 1 chiều IP-Adapter (tối ưu bằng cache zero-embed) + mã chết Hyper-SD & nhãn UI sai; `M35` `server.py` thiếu `try/except` giải mã base64 + giữ IP embed cũ khi retry refine + `_release_ollama_vram` chưa gọi `/api/ps`; `M36` `face_detector.py` phớt lờ `LUMINA_COMIC_MODEL_DIR` & trả hộp 0 diện tích.
- **UI, Hiệu năng & QA (Zone 5):** `M37` Thiếu `/placeholder-cover.jpg` (404); `M38` `ReaderSkeleton` màu cam cũ & `novel/[id]/loading.tsx` thiếu padding/dark mode; `M39` `/settings` giới hạn avatar 2MB lệch với API 5MB; `M40` `/login` phớt lờ `callbackUrl` & `error`; `M41` Lỗ hổng WCAG/a11y (`Footer` link trống & tương phản 2.0:1, thiếu `Escape`/ARIA ở 6 modal); `M42` `AIEngineStatusPanel` poll 8s ngay cả khi ẩn tab & chưa giám sát `:8002`; `M43` `BannerCarousel` chồng chữ mobile & thiếu pause-on-hover; `M44` `scripts/qa/e2e-smoke.mjs` đụng cổng `8002`; `M45` Chưa có bộ test tích hợp API/Engine cho các luồng mới.

### Low (`L01 → L05`)
- `L01`: `AITranslationLog` thiếu `@@index([createdAt])`; `StudioRenderJob.projectId` thiếu khóa ngoại.
- `L02`: Lỗi chương số `0` falsy (`||` → `??`), tách thể loại `', '` dễ sai, trang chi tiết nạp toàn bộ danh sách chương không giới hạn.
- `L03`: Rò `error.message` ở nhánh dịch/audio & `nextPrewarmedRef` không xóa khi đổi giọng/engine.
- `L04`: Hydration bản nháp `NovelToComicPanel` bỏ sót `"draft"`, nút reset bỏ sót `setRawComposedUrl(null)`, dùng chung bucket rate-limit giữa `characters/generate` và `render-panel`.
- `L05`: 25 cảnh báo ESLint (`loading.tsx`, `layout.tsx`, `AudioPlayer`, hotlink Google SVG).
