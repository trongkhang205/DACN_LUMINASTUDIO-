# KẾ HOẠCH NÂNG CẤP TOÀN DIỆN & TỔNG DUYỆT A→Z TRƯỚC BUỔI DEMO (V30 — BẢN CHỐT ĐẦY ĐỦ 100%)

> **Tệp bàn giao liên tài khoản:** `d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src\docs\HANDOFF_NOTE_DEMO_V30.md`
> **Mục tiêu:** Giải quyết **100% toàn bộ vấn đề còn tồn đọng** (nâng cấp + sửa lỗi logic + đánh bóng UX + kiểm thử như người dùng thật trên trình duyệt Chrome có lưu tác phẩm mẫu trong SQL Server + kiểm chứng Offline/Local-Only + đo thời gian thực) để buổi **Demo mẫu ngày mai** trơn tru tuyệt đối, không xảy ra bất kỳ sơ suất nào.

---

## PHẦN 1 — 6 GÓI THỰC THI CHÍNH XÁC (THEO ĐÚNG THỨ TỰ AN TOÀN)

### Gói 0 — Chốt điểm an toàn trước khi sửa (Safety Checkpoint)
- Kiểm tra `git status` trong `LuminaNovel1_src`, không động chạm `.env` thật.
- Kiểm tra nhanh `npm run lint` toàn dự án (đảm bảo `eslint.config.mjs` đã loại `ai-service/**` và xử lý gọn nếu còn lỗi lint thật trong `src/` như `AudioPlayer.tsx` / `ChapterReadView.tsx` / `algorithm.ts`).

---

### Gói 1 — Chỉnh sửa & Vẽ lại từng khung ảnh của Trang/Chương đã lưu
- **Nền tảng đã có sẵn:** `StudioComicPage.panelsJson` đã lưu đủ `panels[]` (prompt, seed, imageUrl, bubbles, sceneType) và `POST /api/studio/pages` (`src/app/api/studio/pages/route.ts:120-140`) đã hỗ trợ ghi đè theo `pageId` + tự cập nhật bìa.
- **Việc cần làm:**
  1. `src/components/studio/NovelToComicPanel.tsx`:
     - Thêm thanh **"Trang đã lưu của bộ truyện (`Trang 1`, `Trang 2`, ...)"** (lấy từ `activeProject.pages`) + nút **`+ Trang mới`** ngay trên bảng Storyboard.
     - Khi bấm vào 1 trang đã lưu → giải mã `parseStudioPagePayload(page.panelsJson)`, nạp đủ `panels[]`, `savedPageId`, `comicTitle`, `layoutTemplate`, `composedUrl`, `rawComposedUrl` lên Storyboard → cho phép sửa mô tả/prompt/thoại, bấm **`Vẽ lại riêng khung này`**, rồi bấm **`Cập nhật lại trang này`** (ghi đè đúng `pageId` trong DB, không sinh trang trùng!).
  2. `src/views/MyWorksView.tsx`:
     - Thêm nút **`Sửa khung ảnh`** bên cạnh nút *Sửa & Dịch* trên thẻ truyện tranh → lưu `{ projectId, pageId }` vào `sessionStorage` (`lumina_edit_comic_page`) và mở thẳng `/create` tự động nạp trang đó vào Storyboard.

---

### Gói 2 — Bỏ giới hạn khắt khe cho mọi form mô tả chi tiết (Nhân vật, Bộ truyện, Cốt truyện, Kịch bản, Truyện chữ)
- **Nguyên tắc:** Người đọc mô tả càng chi tiết càng tốt — **không chặn ở mức `300`, `1.000`, `2.500`, `4.000` ký tự** gây lỗi `400`; chỉ giữ trần an toàn chống DoS (`50.000 – 500.000` ký tự), đồng thời giữ bộ **Smart Context Compaction (`buildCompactContextBrief`) + CLIP-75** khi gọi Ollama `4B` & `Animagine XL 4.0` để AI vẫn xử lý nhanh, không timeout và giữ đủ chi tiết trong SQL Server.
- **Tệp cập nhật:**
  - `src/app/api/studio/characters/expand-prompt/route.ts` & `characters/generate/route.ts`: `userPromptVi: 50_000`, `personality: 10_000`, `catchphrase: 2_000`, `appearancePromptEn: 8_000`, `customVariantPrompt: 2_000`.
  - `src/app/api/studio/projects/route.ts` & `projects/[id]/route.ts`: `description: 100_000` (dùng làm **Story Bible — Kinh Thánh Cốt Truyện** cho toàn bộ truyện).
  - `src/app/api/studio/one-prompt-comic/route.ts`: `ideaPromptVi: 200_000`, `previousEpisodeSummary: 5_000`.
  - `src/app/api/studio/novel-to-comic/analyze/route.ts`: `excerpt: 200_000`, `previousPageSummary: 5_000`.
  - `src/app/api/studio/novels/write/route.ts`: `promptVi: 50_000`, `manualContent: 500_000`, `previousSummaryVi: 5_000`.
  - `src/lib/studio/comic-ai.ts`: Cập nhật `CharacterSheetSchema` tương ứng + thêm `buildCompactContextBrief(text, maxChars)` giữ trọng tâm khi đưa vào LLM.
  - `src/components/studio/NovelToComicPanel.tsx` & `CharacterDesignerPanel.tsx`: Hiển thị bộ đếm mềm (`X ký tự • Hỗ trợ mô tả chi tiết dài`) thay vì cảnh báo chặn gắt.

---

### Gói 3 — Vá triệt để 5 lỗi Đồng bộ & Nâng cấp toàn diện `TT từ 1 Prompt`
1. **3A — Chống lặp hành động trên `6–8` khung (`src/lib/studio/comic-ai.ts`):**
   - Áp dụng **Story Beat Blueprint** bắt buộc đa nhịp cho từng khung (`3..8` ô) — VD với 8 ô: *K1 Toàn cảnh/Dị tượng → K2 Nhân vật xuất hiện & biểu cảm → K3 Quan sát/phát hiện đối thủ hoặc bảo vật → K4 Đối thoại căng thẳng → K5 Giao tranh mở màn → K6 Biến cố bất ngờ / phản đòn → K7 Cận mặt cảm xúc / tung tuyệt chiêu → K8 Cao trào & kết mở*.
   - Thêm kiểm tra tất định cấm lặp `combat` 4–5 khung liên tiếp như lỗi *"Lâm Đen"* và cấm lặp câu thoại xuyên suốt `P1 → PN`.
2. **3B — Tự động đúc & khóa tối đa 2 nhân vật chính + Vá Stale State xuyên Trang 1 → N (`NovelToComicPanel.tsx`):**
   - Trong `handleOneClickFullComic`, dùng biến cục bộ **`rollingCast`** (`Array<{ id, name, avatarUrl, appearancePromptEn }>`) và **`lockedEnvAnchor`** thay vì đọc React state bị trễ.
   - Trang 1 tự đúc & khóa tối đa **2 nhân vật chính** (tận dụng Regional Mask trái/phải có sẵn trên `:8002`); khi vẽ khung có 2 nhân vật, truyền đủ mảng `refs` 2 ảnh avatar!
   - Trang 2 → N nhận đủ `selectedCharacterIds` của cả 2 nhân vật vừa đúc + `lockedEnvironmentAnchorEn` + `storyBibleVi` (`activeProject.description`) + `rollingSummary`.
3. **3C — Truyền & khóa `storyBibleVi` + `lockedEnvironmentAnchorEn` ở API kịch bản (`one-prompt-comic/route.ts`, `novel-to-comic/analyze/route.ts`, `comic-ai.ts`):**
   - Bảo đảm xuyên suốt tông màu, thời tiết, bối cảnh và quy tắc thế giới từ Trang 1 đến Trang N.
   - Sau khi tạo xong trang đầu tiên của 1 bộ truyện mới (từ 1 câu ngắn), tự lưu tóm tắt mạch cốt truyện & neo bối cảnh để Tập 2, Tập 3 nối tiếp không bị đứt mạch.
4. **3D — Cô lập bản nháp `localStorage` theo từng `projectId` (`NovelToComicPanel.tsx`):**
   - Đổi khóa lưu nháp sang `lumina_comic_draft_v4_${workspaceMode}_${activeProject?.id || "new"}` → đổi bộ truyện ở dropdown hoặc bấm *Tạo truyện mới* **tuyệt đối không trộn nhầm ảnh/thoại của bộ cũ**.
5. **3E — Đồng bộ ngược 2 chiều `/studio` ↔ Storyboard `/create` ↔ Lồng tiếng (`src/app/api/studio/pages/route.ts`):**
   - Trong `PATCH /api/studio/pages`, thêm `syncCanvasBubblesBackToPanels(oldPanels, canvasBubbles, panelBounds)` ánh xạ các bóng thoại đã sửa trong `/studio` ngược về đúng `panels[i].bubbles` theo tọa độ tâm bóng trong `panelBounds`.
   - Đảm bảo `/studio`, `/create`, `/my-works`, `/showcase` và `<StudioDubbingPlayer />` luôn đọc **cùng 1 phiên bản lời thoại & ảnh mới nhất**, đồng thời gọi `onProjectsChanged()` sau mọi thao tác lưu/sửa.

---

### Gói 4 — Tinh gọn Giao diện `/create` dễ nhìn & Gợi ý Lồng tiếng Manga tự cào (Giữ nguyên bảng màu Light/Dark `#E91E8C`)
1. **`src/components/studio/NovelToComicPanel.tsx`:**
   - Nhóm thanh tùy chọn dưới ô Prompt thành các nhóm có nhãn rõ ràng: **`Phong cách`**, **`Số khung & Số trang`**, **`Chất lượng`**.
   - Trên từng thẻ Storyboard: **thu gọn mặc định** ô *Prompt vẽ khung tiếng Anh (Nâng cao)* trong nút toggle nhỏ (`Chi tiết prompt AI`), làm nổi bật **Ảnh khung**, **Mô tả cảnh tiếng Việt**, và **Lời thoại bóng thoại**.
   - Tự cuộn mượt (`scrollIntoView`) xuống bảng Storyboard ngay sau khi tạo xong kịch bản.
2. **`src/views/ChapterReadView.tsx`:**
   - Trên chương Manga tự cào chưa từng dịch AI (`mangaDubbingLines.length === 0`), hiện nút gợi ý rõ ràng **`Dịch AI để mở Lồng tiếng`** (bấm vào kích hoạt luôn dịch/quét bóng thoại để mở `<StudioDubbingPlayer />`), giúp người dùng & giảng viên thấy ngay hệ thống hỗ trợ lồng tiếng cho Manga Internet!

---

### Gói 5 — Kiểm tra Tĩnh, Unit Test V30 & Build Production Sạch
- Tạo `src/__tests__/v30-sync-and-limits.test.ts` test:
  - `syncCanvasBubblesBackToPanels` (đồng bộ ngược 2 chiều).
  - `buildCompactContextBrief` & schema cho mô tả siêu chi tiết `15.000+` ký tự (không lỗi `400`, CLIP-75 `<= 75`).
  - `Story Beat Blueprint` chống lặp trên 6–8 khung & truyền xuyên `storyBibleVi` + `lockedEnvironmentAnchorEn`.
- Xác minh toàn bộ gate bắt buộc:
  - `npx tsc --noEmit` (`0` lỗi)
  - `npm run lint` (`0` error toàn dự án)
  - `npx vitest run` (`100%` PASS)
  - `python -m py_compile` (toàn bộ `ai-service/` + `comic_renderer/server.py`)
  - `npm run build` (`exit 0`)

---

### Gói 6 — KIỂM THỬ THỰC TẾ NHƯ CON NGƯỜI TRÊN TRÌNH DUYỆT CHROME THẬT + LƯU TÁC PHẨM DEMO TRONG SQL SERVER + ĐO THỜI GIAN THỰC + TEST OFFLINE

> **Nguyên tắc vàng:**
> - **Đóng vai người dùng thật 100%:** Mở trình duyệt Chrome thật (`browser` subagent hoặc Playwright Chromium) tại `http://localhost:3000`, tự đăng nhập, tự gõ prompt, bấm từng nút, chờ ảnh vẽ xong, xem trực quan ảnh, bấm F5 kiểm tra lưu bền trong SQL Server!
> - **GIỮ LẠI TÁC PHẨM DEMO ĐẸP TRONG DATABASE:** Lưu các bộ tác phẩm mẫu hoàn chỉnh vào tài khoản chính của người dùng (hoặc tài khoản demo theo yêu cầu) để **ngày mai mở lên thuyết trình ngay lập tức** mà không phải chờ vẽ từ đầu! (Chỉ xóa rác lỗi nếu có, KHÔNG xóa bộ Demo đẹp!)
> - **Gặp bất kỳ lỗi nào:** Dừng ghi ngay vào Mục 4 của `HANDOFF_NOTE_DEMO_V30.md` → Phân tích sâu nguyên nhân gốc → Sửa triệt để → Build & xác minh lại trực tiếp!

#### Bộ Dữ Liệu Mẫu Chuẩn (D1 → D6)
- **D1 (Nhân vật siêu chi tiết ~1.500 ký tự):** Kiếm tu Lâm Phong mô tả kỹ ngoại hình, trang phục, vũ khí Băng Phách Kiếm, tiểu sử & tính cách → kiểm chứng không bị giới hạn form + giữ mặt IP-Adapter + tạo biến thể.
- **D2 (1-Prompt ngắn 2 trang xuyên suốt — LƯU LÀM BỘ DEMO CHÍNH!):** *"Nam kiếm tu áo đen tóc trắng tiến vào cổ đài tuyết đêm dưới cửu trọng tử lôi để phá giải cổ trận vàng kim, đối đầu ma tướng áo đỏ."* (Tạo 2 trang × 4 ô, kiểm tra xuyên suốt nhân vật + bối cảnh + 0 lặp hành động + vẽ thật trên RTX 4060 + chia sẻ công khai `/showcase`).
- **D3 (Kịch bản chi tiết chia sẵn `TRANG 1..5` Avatar ~5.300 ký tự):** Kiểm chứng tự nhận diện `5 trang`, tách đúng `TRANG 1`, `TRANG 2`, `TRANG 3`, giữ nguyên thoại trong ngoặc kép.
- **D4 (Tiểu thuyết → Truyện tranh *Huyết Nguyệt Thanh Vân* + Truyện Chữ AI đề cương dài):** Kiểm chứng chuyển thể dị tượng huyết nguyệt/vạn kiếm, thoại gốc, sáng tác truyện chữ, và **Lồng tiếng 6 sắc thái cảm xúc (`165–620ms`)**.
- **D5 (Manga tự cào thật trên DB + ảnh nền tối `#182244`):** Kiểm chứng nút gợi ý *"Dịch AI để mở Lồng tiếng"*, quét OCR/LaMa, dịch V3 `0%` CJK, nút **`Tiệp màu nền ảnh`**, lưu F5, và **Lồng tiếng Manga Internet**.
- **D6 (URL chặn WAF `https://www.anime-planet.com/manga/read-online/`):** Kiểm chứng trả `HTTP 422 LICENSED_PLATFORM` sạch, gợi ý MangaDex / tải ảnh vào `/studio`.

#### 45 Kịch Bản Kiểm Thử Tổng Duyệt (`DEMO-01` → `DEMO-45`) — Đo Thời Gian Thực Từng Nhóm
1. **Tầng 0 (`DEMO-01..05`):** Khởi động 4 lớp (`:3000`, `:8001`, `:8002`, `:11434`), SQL Server (`30` truyện / `3.199` chương), Dual-Model (`4b` + `4b-v3`), `X-Internal-API-Key` `401`, SSRF `403`.
2. **Tầng 1 (`DEMO-06..10`):** Auth, RBAC, Path Traversal, JSON hỏng 6 API (`0` lỗi `500`).
3. **Tầng 2 (`DEMO-11..16`):** Public, Search (Việt + SQLi/XSS), Novel Reader, Dịch ZH→VI, Trợ lý AI (`<12s`), Audio Karaoke + **Radio Drama 3 giọng**.
4. **Tầng 3 (`DEMO-17..22`):** Manga Reader + gợi ý Lồng tiếng, OCR/LaMa, Dịch V3, `/studio` + **`Tiệp màu nền ảnh`** + `Nền trong suốt` + F5 + **Lồng tiếng Manga**.
5. **Tầng 4 (`DEMO-23..26`):** Đúc & khóa nhân vật bằng **Mẫu D1 (`>1.500` ký tự)** + tạo biến thể cảm xúc + kiểm tra lưu DB.
6. **Tầng 5 (`DEMO-27..31`):** Thao tác trực tiếp trên Chrome thật ở `/create`: chạy **Mẫu D2** (2 trang xuyên suốt, mở ảnh thật kiểm chứng, **LƯU BỀN VÀO DB**), test kịch bản **6–8 ô** không lặp hành động, test **Mẫu D3** (Avatar tách đúng `TRANG 1..3`), test **4 khung Siêu Nét 22 bước + IP-Adapter** VRAM `< 7.5 GB` (`0` timeout).
7. **Tầng 6 (`DEMO-32..35`):** **Mẫu D4** Tiểu thuyết → Truyện tranh (mở ảnh dị tượng thật kiểm chứng) + Sáng tác Truyện Chữ AI đề cương dài + Lồng tiếng 6 cảm xúc.
8. **Tầng 7 (`DEMO-36..39`):** Trên Chrome thật: mở lại **Trang 1 đã lưu** lên Storyboard `/create` → sửa prompt Khung #2 → bấm **Vẽ lại riêng Khung #2** → bấm **Cập nhật trang** → kiểm tra ảnh Trang 1 đổi mới đúng khung #2 trên `/my-works` & `/showcase`; mở Trang 1 vào `/studio` sửa thoại → Lưu → kiểm tra đồng bộ ngược về `/create` & Lồng tiếng; đổi bộ truyện kiểm tra không trộn bản nháp.
9. **Tầng 8 (`DEMO-40..45`):** 5 trang `/admin/*`, **Mẫu D6** WAF `422`, **Test chế độ Offline / Local-Only (`AI_LOCAL_ONLY=1`)** xác nhận không cần Cloud vẫn chạy sạch, Chromium Desktop `1440×900` & Mobile `390×844` Light/Dark (`0px` tràn ngang, `0` console error), Stress-test **15 user đồng thời** (60 req `100% 200 OK`), giữ nguyên tác phẩm Demo đẹp trong DB, chạy `stop_production.bat --no-pause` xác nhận **5/5 cổng CLOSED** và RTX 4060 về **`0%`**.

---

## PHẦN 2 — KỊCH BẢN DEMO MẪU 10 PHÚT NGÀY MAI
1. **Phút 0–1:** Bật sẵn `start_production.bat`, mở sẵn 3 tab (`http://localhost:3000`, `/create`, `/my-works`).
2. **Phút 1–3:** Mở 1 chương Tiểu thuyết → Trợ lý AI (`~7s`) → bật **Radio Drama đa giọng** khớp Karaoke.
3. **Phút 3–5:** Mở 1 chương Manga tự cào → minh họa nút Lồng tiếng Manga & Phòng Studio (`/studio`) quét/dịch V3 (`~2–5s`), bấm **`Tiệp màu nền ảnh`**.
4. **Phút 5–8:**
   - Mở bộ **Demo 2 trang đã tạo sẵn** trong `/my-works` → đọc + bật Lồng tiếng 6 cảm xúc + minh họa bấm **`Sửa khung ảnh`** quay lại `/create` vẽ lại riêng 1 khung rồi cập nhật ngay lập tức.
   - Bấm vẽ live 1 trang **`4 ô × Nhanh (~5s)`** (~1 phút) ngay trước mặt giảng viên để chứng minh AI vẽ thật trên RTX 4060.
5. **Phút 8–10:** Mở `/showcase` + `/admin` + trình bày kiến trúc 4 lớp Local-First 0đ (`lumina-story:4b` V2 + V3 trên ổ D, `Animagine XL 4.0`, `Kokoro-VI`, Cloud dự phòng khi đông người, chịu tải 15+ user).
