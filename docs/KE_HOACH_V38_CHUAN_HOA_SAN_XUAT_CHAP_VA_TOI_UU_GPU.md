# KẾ HOẠCH TỔNG THỂ V38 — CHUẨN HÓA SẢN XUẤT CHAP THEO ĐỊNH DẠNG THỰC TẾ & TỐI ƯU TỐC ĐỘ GPU RTX 4060 8GB

> **V38 ngày 22/12/2026** — Đã triển khai 6 gói và kiểm tra production. Mục 5 cuối tệp ghi số liệu thực và hai mục tiêu chưa đạt về tốc độ và VRAM.
>
> **Mốc xuất phát đã khóa cứng sau V37**
> - **Mã nguồn & Kiểm thử:** `npx tsc --noEmit = 0 lỗi`, `npx vitest run = 23/23 tệp (132/132 PASS)`, `py_compile = 20/20 ai-service + 2/2 comic_renderer (0 lỗi)`, `npm run build --webpack = BUILD_EXIT 0 (63/63 route)`, **9/9 kiểm thử E2E Chromium thật PASS (0 PageError, 0 HTTP 5xx)**.
> - **2 Tác phẩm Demo vĩnh viễn trong SQL Server (TUYỆT ĐỐI KHÔNG XÓA / KHÔNG GHI ĐÈ HỎNG):**
>   1. `Phá Vây Hủy Diệt (Breakout Protocol)` — ID: `348ce9d3-e705-4555-ae68-16de7b09b625` (1 chap, 3 trang, 4 nhân vật khóa: Kael, Vex, Sera, Draven)
>   2. `Thanh Vân Tử Lôi Kiếm (Demo V30)` — ID: `77913623-5454-4f11-a7e6-a581d3ba68a6` (1 chap, 4 trang, 1 nhân vật khóa: Lâm Phong)
> - **Phần cứng mục tiêu:** Windows, RTX 4060 Laptop **8GB VRAM**, **16GB RAM**, SQL Server `:1433`, Next.js `:3000`, Python AI `:8001`, Comic Renderer `:8002` (`Animagine XL 4.0 + DPM++ 2M SDE Karras + IP-Adapter Plus + Dual-CLIP + ONNX Face Refine`), Ollama `:11434` (`lumina-story:4b`).
> - **Không cần Migration SQL Server mới:** Toàn bộ hạ tầng `StudioComicChapter`, `StudioComicPage` và `StudioRenderJob` đã đầy đủ cột (`payloadJson`, `resultJson`, `continuityLedgerJson`, `readingMode`, `arcTitle`, `publishedStoryId`) từ V37.

---

## 1. Mục tiêu & Triết lý thiết kế V38 ("Nhanh hơn 2×–2.5×, Mát máy hơn, Chuẩn xuất bản, Rủi ro ≈ 0%")

1. **Giải quyết đúng điểm nghẽn phần cứng 8GB VRAM (Tầng Xanh — 0% giảm nét):**
   - Triệt tiêu vòng đẩy **1.62 GB** `CLIP-L + OpenCLIP-G` qua PCIe lặp đi lặp lại trên từng khung tranh (tái dùng `prompt_embeds` lưu trên CPU-RAM chỉ ~1.9 MB/khung cho cả Base pass lẫn Face Detailer + Batch Pre-Encode theo trang).
   - Bỏ vòng 2 Face Detailer ở những khung không có khuôn mặt hoặc khuôn mặt đã cực lớn/sắc nét sẵn.
   - Gắn **Thermal Guard** đọc nhiệt độ GPU thực tế qua `nvidia-smi` để tự nghỉ tản nhiệt khi ≥ 82°C, bảo vệ laptop khi chạy chap dài.
2. **Mở khóa sản xuất Chap đúng chuẩn xuất bản thực tế (chọn Webtoon làm định dạng chủ lực #1):**
   - Hỗ trợ **Bộ Preset Định Dạng Chap (`ChapterFormatPreset`)**:
     - `quick_demo`: 1–5 trang (4–24 khung, ~1–3 phút) — giữ nguyên trải nghiệm demo nhanh.
     - `webtoon_standard` *(Chủ lực #1 cho RTX 4060)*: **15–25 màn hình dọc × 1–2 khung** = **30–50 khung** (~4–7 phút ở chế độ Draft/Fast tối ưu).
     - `manga_weekly`: **16–20 trang × 4–5 khung** = **80–100 khung** (~7–12 phút với chế độ Hybrid Draft-to-Hero).
     - `comic_us`: **20–24 trang × 4–5 khung** = **90–120 khung** (nhịp màu điện ảnh).
     - `manga_monthly_batched`: **35–45 trang** chia tự động thành 4 đợt × 10 trang vào cùng 1 Chap (không chạy 1 lèo 250 khung Ultra trên 1 laptop).
3. **Chia làm 2 Chặng độc lập — Dừng ở bất kỳ Gói nào hệ thống vẫn 100% sẵn sàng Production:**
   - **CHẶNG 1 (Gói 1 → Gói 2 → Gói 3):** Tầng Xanh tăng tốc GPU + Layout Webtoon chuẩn 1–2 khung dọc + Xuất Chap dài không tràn `<canvas>` + Dynamic Resolution ngưỡng an toàn SDXL có kiểm chứng A/B bằng mắt.
   - **CHẶNG 2 (Gói 4 → Gói 5 → Gói 6):** Hierarchical Beat Sheet 4–6 Phân cảnh có Cổng duyệt trước khi vẽ + Scene Location Lock + Background Chapter Queue có Checkpoint/Resume (`StudioRenderJob`) + Hybrid Draft-to-Hero + Dữ liệu Demo Đa Chap thật & E2E Chromium toàn diện.

---

## 2. Chi tiết kỹ thuật 6 Gói thực thi (Checklist từng tệp & hàm)

> **Quy tắc bắt buộc trước khi thực thi (`d:\ĐỒ ÁN CHUYÊN NGÀNH\GEMINI.md`):**
> - Đọc các `SKILL.md` liên quan (`incremental-implementation`, `code-review-and-quality`, `performance-optimization`, `frontend-ui-engineering`, `webapp-testing`).
> - Sau MỖI gói phải vượt qua **Verification Gate** riêng trước khi sang gói tiếp theo.
> - Giữ nguyên bảng màu Light/Dark (`#E91E8C` / `#0B0D17`) và bố cục gốc của sản phẩm.

---

### CHẶNG 1 — TỐI ƯU GPU AN TOÀN, BỐ CỤC WEBTOON & XUẤT CHAP DÀI

#### [x] GÓI 1 — Tối ưu `:8002` GPU Comic Renderer (Tầng Xanh: 0% giảm chất lượng, giảm 25–35% thời gian)
**Phạm vi tệp:**
- `D:\MyLocalAIGateway\comic_renderer\server.py`
- `d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src\src\lib\studio\image-gen.ts`

**Hạng mục cụ thể:**
1. **CPU-RAM Prompt Embeds LRU Cache (`_TEXT_EMBED_CACHE`):**
   - Tạo bộ đệm LRU trong `server.py` lưu `(prompt_embeds_cpu, neg_prompt_embeds_cpu, pooled_cpu, neg_pooled_cpu)` theo khóa `sha256(prompt + "\n|||\n" + negative_prompt)`.
   - **Ràng buộc an toàn tuyệt đối:**
     - **CHỈ cache text tensor (~1.9 MB/mục trên CPU-RAM, 0 MB trên VRAM)** — **TUYỆT ĐỐI KHÔNG** cache `ip_adapter_image_embeds` hay `cross_attention_kwargs` masks (tránh 100% lỗi lệch kích thước mask hoặc nhầm mặt nhân vật).
     - Giới hạn cứng: `MAX_EMBED_CACHE = 24` mục (~45 MB RAM tối đa), `TTL = 120s`, và tự xả sạch trong `_unload_pipeline()`.
2. **Tái sử dụng `prompt_embeds` từ Base Pass sang Face Detailer (0 lần đẩy CLIP thứ 2):**
   - Tại `_run_inference_sync` (`server.py` ~L935–979): thay vì `del prompt_embeds...` rồi để `_run_face_detailer_sync` chạy lại `_encode_prompts_low_vram` (đẩy lại 1.62 GB CPU→GPU→CPU), chuyển ngay các tensor sang CPU (`t.to("cpu")`) trước khi `empty_cache()`, sau đó truyền thẳng vào `_run_face_detailer_sync` (khi Face Detailer chạy thì `.to("cuda")` đúng 1.9 MB đó — mất <1ms!).
3. **Endpoint `POST /api/v1/preencode-batch`:**
   - Nhận danh sách `items: [{ prompt, negative_prompt }]` (tối đa 12 khung/lần).
   - Nạp `CLIP-L` **1 lần duy nhất** → mã hóa cả danh sách → hạ CPU; nạp `OpenCLIP-G` **1 lần duy nhất** → mã hóa cả danh sách → hạ CPU → lưu vào `_TEXT_EMBED_CACHE`.
   - Trong `src/lib/studio/image-gen.ts`, thêm helper `preencodeComicBatchPrompts(items)` gọi không chặn (best-effort, lỗi thì fallback mã hóa bình thường) trước vòng vẽ các khung của 1 trang.
4. **Selective Face Detailer thông minh:**
   - Trong `_run_inference_sync`: bỏ qua Face Detailer khi:
     - `len(faces) == 0` hoặc `scene_category in ("object", "phenomenon", "scenery", "creature")` (đã có phần lớn, củng cố log rõ `face_refine_skipped_reason`).
     - Khuôn mặt đã **cực lớn & sắc nét sẵn**: `face_w >= 240` VÀ `(face_w * face_h) / (image.width * image.height) >= 0.16` (chỉ áp dụng khi `req.quality != "ultra"` hoặc `req.smart_face_skip == True`).
5. **Thermal Guard (Bảo vệ phần cứng Laptop RTX 4060):**
   - Thêm hàm `_read_gpu_temp_c()` gọi `nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader,nounits` (cache kết quả 5 giây, timeout 1s, thất bại trả `None`).
   - Thêm cấu hình env `COMIC_THERMAL_LIMIT_C=82` và `COMIC_THERMAL_RESUME_C=76`.
   - Trước khi bắt đầu vẽ khung mới trong chuỗi dài: nếu `temp >= 82°C`, tự tạm nghỉ từng nhịp 5s (tối đa 30s) đến khi `<= 76°C` và ghi log `[ComicRenderer] Thermal guard cooldown...`; trả thêm trường `gpu_temp_c` trong `/health` và kết quả render.

**Verification Gate Gói 1:**
- `python -m py_compile` trên `server.py` & `face_detector.py` = `0 lỗi`.
- Benchmark A/B cùng 1 seed cố định (`seed=424242`) cho 4 khung liên tiếp: đo tổng thời gian trước/sau (mục tiêu giảm **≥ 25%**), đỉnh VRAM ≤ 7.4 GB, RAM ổn định không leak sau 12 khung, ảnh đầu ra giữ nguyên 100% chất lượng nét mắt & khuôn mặt.

---

#### [x] GÓI 2 — Bố cục Webtoon Chuẩn 1–2 Khung Dọc & Xuất File Chap Dài Không Tràn `<canvas>`
**Phạm vi tệp:**
- `src/lib/studio/layout-geometry.ts`
- `src/lib/studio/page-composer.ts`
- `src/lib/studio/client-page-composer.ts`
- `src/lib/studio/page-payload.ts`
- `src/components/studio/NovelToComicPanel.tsx`
- `src/components/studio/StudioChapterReaderModal.tsx`
- `src/__tests__/v38-chapter-production.test.ts` (mới)

**Hạng mục cụ thể:**
1. **Thêm 3 bố cục Webtoon chuyên dụng vào `PageLayoutTemplate` trong `layout-geometry.ts`:**
   - `webtoon_solo_cinematic` (`860×1360`, 1 khung dọc điện ảnh + lề thở trên/dưới tạo nhịp cảm xúc cho cảnh cao trào/tiết lộ).
   - `webtoon_duo_breath` (`860×1680`, 2 khung dọc xen **khoảng thở trắng/đen rộng 140px** đúng nhịp Naver/Kakao Webtoon — khung 1 thiết lập, khung 2 cận cảnh biểu cảm/hành động).
   - `webtoon_trio_flow` (`860×2280`, 3 khung cuộn dọc với chiều cao biến thiên nhịp nhàng: vừa → lớn nhấn mạnh → hẹp chuyển cảnh).
   - Vì `page-composer.ts`, `client-page-composer.ts` và `page-payload.ts` đều dùng chung `computePanelLayout()` (đã thống nhất từ V37), tọa độ bong bóng thoại trên Server, Canvas `/studio` và Reader khớp **100%** tự động!
2. **Mở rộng nút chọn số khung trong `NovelToComicPanel.tsx`:**
   - Cho phép chọn `1 ô`, `2 ô` (gắn nhãn rõ *Chuẩn Webtoon*), `3 ô`, `4 ô`, `6 ô`, `8 ô` (Chuẩn Manga/Comic).
   - Khi người dùng chọn chế độ đọc Chap = `webtoon_scroll` hoặc số khung = `1` / `2`, tự động chọn `webtoon_solo_cinematic` / `webtoon_duo_breath` làm bố cục mặc định.
3. **Nâng cấp xuất file Chap dài an toàn trong `StudioChapterReaderModal.tsx`:**
   - Hiện tại nút `Tải Chap` nối tất cả trang vào 1 `<canvas>` đơn (`canvas.height = totalH`). Với chap 15–40 trang, `totalH` vượt quá trần trình duyệt (~16.384px) gây trắng ảnh/lỗi.
   - Sửa cơ chế tải thông minh:
     - Nếu `totalH <= 13500px` (≤ ~8 trang): xuất **1 dải `.jpg` liền mạch** như cũ.
     - Nếu `totalH > 13500px`: tự động cắt thành các **dải an toàn (`Part 1`, `Part 2`..., mỗi dải ≤ 12.000px)** hoặc cung cấp thêm tùy chọn **"Tải từng trang / In thành PDF chuẩn (`window.print()` print-stylesheet không mất nét)"** kèm thông báo rõ số phần đã xuất.

**Verification Gate Gói 2:**
- Viết unit test trong `src/__tests__/v38-chapter-production.test.ts` kiểm tra hình học 3 layout Webtoon mới (0 chồng lấn, `xPct/yPct/wPct/hPct` trong `[0..100]`, tổng chiều cao chuẩn).
- `npx tsc --noEmit = 0`, `npx vitest run` 100% PASS.

---

#### [x] GÓI 3 — Dynamic Panel Resolution Ngưỡng An Toàn SDXL (Tầng Vàng — Bắt buộc có Benchmark đối chiếu mắt thật)
**Phạm vi tệp:**
- `src/lib/studio/layout-geometry.ts` (thêm helper `getRecommendedRenderSizeForPanel(rect, pageW, pageH, quality, adaptiveEnabled)`)
- `src/lib/studio/image-gen.ts`
- `src/app/api/studio/novel-to-comic/render-panel/route.ts`
- `D:\MyLocalAIGateway\comic_renderer\server.py`

**Hạng mục cụ thể:**
1. **Quy tắc tính độ phân giải thích ứng TUYỆT ĐỐI an toàn cho Animagine XL 4.0 (SDXL):**
   - **Ngưỡng sàn cứng (Hard Floor):** Tổng số pixel **KHÔNG BAO GIỜ dưới 0.52 MP** (tối thiểu `768×640`, `640×832`, `768×768` — bội số của 64). **CẤM TUYỆT ĐỐI** hạ về `512×512` (gây vỡ mắt anime / lệch IP-Adapter).
   - **Phân loại theo diện tích hiển thị thật của ô khung trên trang (`rect.width * rect.height`):**
     - **Ô nhỏ/lưới 4–8 khung** (`areaRatio <= 0.28`): render ở vùng **~0.58–0.62 MP** theo đúng tỷ lệ khung (`832×640` ngang, `640×832` dọc, `768×768` vuông) → nhanh hơn **~1.7× – 2.0×**.
     - **Ô trung bình / Webtoon 2 khung** (`0.28 < areaRatio <= 0.55`): render ở vùng **~0.75–0.82 MP** (`896×832`, `768×1024`, `1024×768`).
     - **Ô lớn / Splash / Webtoon Solo / Impact Frame** (`areaRatio > 0.55` hoặc `cameraAngle` là Splash/Full-bleed): giữ nguyên full **~0.95–1.05 MP** (`832×1152`, `1152×832`, `1024×1024`).
2. **Công tắc Opt-out rõ ràng trên UI (`adaptiveResolution`, mặc định `true`):**
   - Cho phép tác giả tắt khi muốn ép 100% mọi khung đều chạy 1.0 MP cho bản in chất lượng tối đa.

**Verification Gate Gói 3 (Cổng bắt buộc):**
- Render song song **A/B cùng 1 seed** (1 ô lưới nhỏ vẽ ở `832×640` vs `1024×768`, kèm nhân vật khóa IP-Adapter), ghép lên trang 6 khung bằng `sharp`, **mở ảnh bằng mắt thật để kiểm tra đồng tử mắt, ngón tay, đường lineart và độ giống nhân vật**.
- Nếu thấy mờ mắt ở bất kỳ tỷ lệ nào → nâng sàn lên `0.68 MP` ngay trước khi chốt!

---

### CHẶNG 2 — HỆ THỐNG SẢN XUẤT CHAP CHUẨN XUẤT BẢN (BEAT SHEET + BACKGROUND QUEUE + CHECKPOINT)

#### [x] GÓI 4 — Bộ Preset Định Dạng Chap + Hierarchical Beat Sheet (4–6 Phân cảnh) + Scene Location Lock
**Phạm vi tệp:**
- `src/lib/studio/chapter-rules.ts`
- `src/lib/studio/chapter-beat-planner.ts` (mới)
- `src/app/api/studio/chapter-beats/route.ts` (mới)
- `src/components/studio/ChapterBeatReviewPanel.tsx` (mới)
- `src/components/studio/NovelToComicPanel.tsx`

**Hạng mục cụ thể:**
1. **Định nghĩa `CHAPTER_FORMAT_PRESETS` trong `chapter-rules.ts`:**
   - `quick_demo`: 1–5 trang, 4 khung/trang, `manga_page`, ước lượng 1–3 phút.
   - `webtoon_standard` *(Đề xuất mặc định cho Chap chuẩn)*: 15–25 trang dọc (`webtoon_duo_breath` / `webtoon_solo_cinematic`), **30–50 khung**, `webtoon_scroll`, 4–5 phân cảnh.
   - `manga_weekly`: 16–20 trang (`manga_establishing` / `manga_dynamic` / `manga_impact_splash`), 4–5 khung/trang = **80–100 khung**, `manga_page`, 5 phân cảnh.
   - `comic_us`: 20–24 trang, 4–5 khung/trang = **90–120 khung**, `manga_page`, 5–6 phân cảnh.
   - `manga_monthly_batched`: 36–40 trang, tự chia 4 đợt × 10 trang vào cùng 1 Chap (chạy nối tiếp an toàn theo từng đợt).
2. **Engine Phân Rã Kịch Bản 3 Tầng (`chapter-beat-planner.ts` & `POST /api/studio/chapter-beats`):**
   - Đầu vào: `projectId`, `chapterId`, `formatPreset`, `chapterIdeaVi` (ý tưởng ngắn hoặc văn bản truyện dài), `lockedCharacters[]`, `previousChapterLedger`.
   - Đầu ra JSON có kiểm định bằng Zod (`ChapterBeatSheet`):
     - `chapterTitleVi`, `arcTitle`, `colorMood`, `totalPlannedPages`, `estimatedPanels`,
     - `scenes[]` (4–6 phân cảnh), mỗi phân cảnh chứa:
       - `sceneIndex`, `sceneTitleVi`, `pageStart`, `pageEnd`,
       - `locationAnchorEn` *(Cụm khóa bối cảnh tiếng Anh chuẩn bị sẵn: kiến trúc, ánh sáng, thời tiết, bảng màu — ép chèn nhất quán vào mọi khung trong phân cảnh này để không bị nhảy nền!)*,
       - `castNames[]`, `pacingGoal` (`setup | escalation | twist | climax | cliffhanger`),
       - `summaryVi`, `keyDialogueBeatVi`, `heroSplashPage` (chỉ định trang nào là trang cao trào cần vẽ `Ultra` / `webtoon_solo_cinematic`).
   - **Chiến lược gọi AI không chiếm VRAM máy:** Ưu tiên Groq Cloud (`0.8–2s`, 0MB VRAM) nếu có key; nếu Local-Only thì gọi 1 lượt `lumina-story:4b` duy nhất rồi xả ngay VRAM.
3. **Cổng Duyệt Bắt Buộc (`ChapterBeatReviewPanel.tsx`):**
   - Hiển thị danh sách 4–6 phân cảnh gọn gàng, cho phép người dùng sửa tiêu đề, tóm tắt, bối cảnh (`locationAnchorEn`), số trang từng cảnh hoặc đánh dấu trang cao trào **TRƯỚC KHI** bật GPU.
   - Khi biên kịch chi tiết cho Phân cảnh $i+1$, tự động nạp `lastPageSummaryVi` + `rollingContinuityLedger` của Phân cảnh $i$ để mạch thoại nối tiếp 100% trong cùng 1 Chap dài.

**Verification Gate Gói 4:**
- Unit test validate schema `ChapterBeatSheet`, tính toán đúng số trang/phân cảnh cho cả 5 preset, và đảm bảo `locationAnchorEn` được nối đúng vào prompt từng khung trong cùng phân cảnh.
- `tsc = 0`, `vitest` 100% PASS.

---

#### [x] GÓI 5 — Background Chapter Queue + Checkpoint Từng Trang + Hybrid Draft-to-Hero (`StudioRenderJob`)
**Phạm vi tệp:**
- `src/lib/studio/chapter-worker.ts` (mới — bộ điều phối hàng đợi chạy nền + Single-Flight GPU Lock + Lease Timeout)
- `src/app/api/studio/jobs/route.ts` (mở rộng `jobType` thêm `"chapter_production"`)
- `src/app/api/studio/jobs/[id]/route.ts` (hỗ trợ `GET` tiến độ live, `PATCH` hành động `pause | resume | cancel | upgrade_hero_pages`)
- `src/components/studio/ChapterProductionQueueBar.tsx` (mới — thanh theo dõi tiến độ chạy nền đặt ở `/create` & `/my-works`)

**Hạng mục cụ thể:**
1. **Kiến trúc Hàng đợi Nền an toàn (KHÔNG cần migration DB — dùng ngay `StudioRenderJob`):**
   - `payloadJson`: lưu `projectId`, `chapterId`, `formatPreset`, `beatSheet` (đã được tác giả duyệt), `renderMode` (`"draft_all" | "fast_all" | "hybrid_draft_hero"`), `adaptiveResolution`, `artStyle`, `lockedCharacterIds`.
   - `resultJson`: lưu **Checkpoint nguyên tử từng trang**:
     ```json
     {
       "completedPageNumbers": [1, 2, 3, 4],
       "pageIds": ["uuid-1", "uuid-2", "uuid-3", "uuid-4"],
       "currentSceneIndex": 2,
       "rollingLedger": { "...": "..." },
       "heroPageNumbers": [4, 12, 18],
       "upgradedHeroPages": [],
       "lastHeartbeatAt": "2026-12-22T09:40:00Z",
       "gpuTempC": 71
     }
     ```
2. **4 Lớp bảo vệ sống còn chống sập / OOM / Zombie Job:**
   - **Single-Flight GPU Mutex:** Tại 1 thời điểm chỉ đúng **1** job GPU được phép ở trạng thái `RENDERING`; các job khác đứng ở `QUEUED` với chỉ báo `Vị trí hàng đợi #2`.
   - **Tách 2 pha sạch VRAM:**
     - Pha 1 (`SCRIPTING`): viết kịch bản tuần tự từng phân cảnh trong `beatSheet` và lưu ngay vào `resultJson.scriptsByPage` (lúc này chưa bật `:8002`).
     - Xả sạch Ollama (`/api/generate` `keep_alive: 0`) **1 lần duy nhất**.
     - Pha 2 (`RENDERING`): gọi `preencode-batch` cho từng trang → vẽ từng khung qua `:8002` (có nghỉ tản nhiệt 1.5s/khung + Thermal Guard 82°C) → ghép trang bằng `sharp` → lưu ngay `StudioComicPage` gắn `chapterId` vào SQL Server → cập nhật `progressPct` & `lastHeartbeatAt`!
   - **Chống Zombie Job (Lease Timeout 90s):** Khi gọi `GET /api/studio/jobs` hoặc khởi động worker, mọi job `RENDERING / SCRIPTING` có `updatedAt` quá `90 giây` mà không có worker sống sẽ tự chuyển thành `PAUSED` (`"Tạm dừng do ngắt kết nối — bấm Chạy tiếp để vẽ từ Trang X"`).
   - **Resume 0 lãng phí:** Bấm **Chạy tiếp** sẽ đọc `completedPageNumbers` từ `resultJson` và nhảy thẳng sang trang kế tiếp, **tuyệt đối không vẽ lại trang đã xong**.
3. **Progressive Live Reading & Hybrid Draft-to-Hero:**
   - Ngay khi Trang 1 hoàn tất (~18–25s), nút **"Đọc ngay (1/18 trang)"** hiện lên trên `ChapterProductionQueueBar` để mở thẳng `StudioChapterReaderModal` đọc cuốn chiếu trong lúc GPU tiếp tục vẽ các trang sau.
   - Ở chế độ **`Hybrid Draft-to-Hero`**: toàn bộ các trang thường vẽ ở `draft/fast` thích ứng (~3–4s/khung), còn các trang được đánh dấu `heroSplashPage` (hoặc trang người dùng bấm chọn thủ công sau khi duyệt) sẽ tự động render ở mức **`ultra` 1.0 MP**!

**Verification Gate Gói 5:**
- Unit test mock `:8002` & LLM cho: Single-Flight Lock (2 job cùng gửi → job 2 phải chờ), Checkpoint sau mỗi trang, mô phỏng crash giữa Trang 2/4 → Zombie Recovery chuyển `PAUSED` → Resume tiếp đúng từ Trang 3/4 (không vẽ trùng Trang 1–2).
- `tsc = 0`, `vitest` 100% PASS.

---

#### [x] GÓI 6 — Thực nghiệm Dữ liệu Đa Chap thật, Benchmark Đo Đạc & E2E Chromium Toàn Diện
**Hạng mục cụ thể:**
1. **Bảo toàn 100% 2 tác phẩm Demo cũ**, đồng thời thực hành chạy dây chuyền V38 trên dữ liệu thật trong SQL Server:
   - Sản xuất thật ít nhất **1 Chap Webtoon chuẩn** (hoặc **Chap 2 cho *Phá Vây Hủy Diệt***) sử dụng `Beat Sheet` + `Background Queue Checkpoint` + `Tầng Xanh :8002`, ghi lại **bảng đo thời gian thực tế** (giây/khung, tổng thời gian/chap, đỉnh VRAM MB, đỉnh nhiệt độ GPU °C).
   - Thực hiện kiểm thử **Xuất bản 1-1 ra Danh mục chính `/`** cho 1 bộ truyện tranh Studio nhiều Chap và xác minh đọc mượt ở cả `/showcase` lẫn Trang chủ `/` & BXH `/ranking`.
2. **Cổng nghiệm thu cuối cùng (Bắt buộc 100% PASS):**
   - `npx tsc --noEmit` = `0`
   - `npx vitest run` = `100% PASS` (toàn bộ 23 bộ cũ + `v38-chapter-production.test.ts`)
   - `python -m py_compile` cho `ai-service/*.py` và `comic_renderer/{server.py,face_detector.py}` = `0`
   - `npm run build --webpack` = `BUILD_EXIT=0`
   - Chạy kiểm thử E2E Chromium thật trên bản Production (`:3000`, `:8001`, `:8002`, `:1433`):
     - Kiểm tra `/create` (Preset Webtoon/Manga, Beat Sheet Review, Queue Bar, Progressive Reading)
     - Kiểm tra `/my-works` (nhiều Chap thật, tách/gộp, `StudioChapterReaderModal` Webtoon & Manga, tải chap dài không lỗi `<canvas>`)
     - Kiểm tra `/showcase` & `/` (truyện AI xuất bản xuất hiện đẹp ở cả Light & Dark Mode)
     - Chụp ảnh minh chứng thực tế (`qa_v38_*.png`) và soi kỹ bằng mắt.
   - Tắt sạch tiến trình QA tạm và xác nhận `nvidia-smi` trả RTX 4060 về **`0% GPU / 0 MiB VRAM`**.

---

## 3. Ranh giới an toàn — Những gì TUYỆT ĐỐI KHÔNG LÀM trong V38

1. **Không hạ SDXL xuống `512×512`** (tránh vỡ mắt anime / lệch IP-Adapter).
2. **Không cache IP-Adapter masks giữa các khung khác nhau** trong `server.py`.
3. **Không chạy song song > 1 job GPU trên 1 RTX 4060 8GB** (tránh CUDA OOM).
4. **Không bấm 1 nút vẽ liền 250 khung `Ultra`** trên 1 laptop (với Nguyệt san 35–45 trang luôn chia 4 đợt × 10 trang vào cùng 1 Chap).
5. **Không xóa hoặc làm hỏng 2 bộ Demo vĩnh viễn** (`348ce9d3-e705-4555-ae68-16de7b09b625` và `77913623-5454-4f11-a7e6-a581d3ba68a6`).

---

## 4. Câu lệnh bàn giao sẵn cho phiên làm việc / tài khoản tiếp theo

Khi bạn nạp lại hạn mức hoặc chuyển sang tài khoản mới, chỉ cần dán nguyên đoạn sau là agent sẽ tiếp tục chuẩn xác 100% không mất ngữ cảnh:

> Hãy đọc đầy đủ 2 tệp: (1) `d:\ĐỒ ÁN CHUYÊN NGÀNH\GEMINI.md` và (2) `d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src\docs\KE_HOACH_V38_CHUAN_HOA_SAN_XUAT_CHAP_VA_TOI_UU_GPU.md`. Kế hoạch V38 đã được mình duyệt. Hãy thực hiện lần lượt từng gói chưa hoàn thành (`[ ]`) từ **Gói 1 → Gói 6** (ưu tiên hoàn tất và kiểm chứng sạch **Chặng 1: Gói 1–3** kèm benchmark A/B ảnh thật trước khi sang **Chặng 2: Gói 4–6**). Tuyệt đối bảo toàn 2 tác phẩm Demo trong SQL Server, kiểm chứng đủ `tsc`, `vitest`, `py_compile`, `npm run build` và E2E trình duyệt thật, sau đó tắt sạch tiến trình trả GPU RTX 4060 về 0%.


### Nhật ký Gói 1 — kiểm tra mã

tsc 0 · Vitest 132/132 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm src/components/NovelCard.tsx, D:/MyLocalAIGateway/comic_renderer/server.py và src/lib/studio/image-gen.ts. Bỏ cả cache ảnh trắng IP cũ, dùng lại bốn tensor text CPU cho Face Detailer. Quá 30 giây vẫn nóng thì trả 429 và giữ ngưỡng 76°C. Đã thử 82 → 81 → 77 → 76, TTL và LRU. Helper preencode dành cho vòng trang của Gói 5.

Seed 424242, 4 prompt khác nhau, fast 16 bước 832×640, loại vòng khởi động. A 27,382 s, B gồm preencode 25,663 s (−6,28%), hai lần lặp khi cache nóng 24,810 và 24,844 s. Đỉnh PyTorch reserved 6764 → 6762 MiB. B mã hóa 4 → 0 → 0. RAM khả dụng 4274 → 4421 MiB sau 12 khung, chưa thấy giảm liên tục. Chỉ số RSS nội bộ bằng 0 nên không dùng. So ảnh cùng seed thấy mắt và viền rõ, tư thế tay và biểu cảm khác, không đồng nhất pixel. Chưa đạt mục tiêu −25% trong phép đo này. Phần lớn thời gian nằm ở 16 bước khử nhiễu, Fast vốn chỉ làm nét mặt bằng CPU. Không hạ số bước để lấy điểm tốc độ.


### Nhật ký Gói 2 — kiểm tra mã

tsc 0 · Vitest 136/136 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Đã sửa layout-geometry.ts, page-composer.ts, client-page-composer.ts, page-payload.ts, styles.ts, comic-ai.ts, API pages, one-prompt-comic, novel-to-comic/analyze, NovelToComicPanel.tsx, StudioChapterReaderModal.tsx và v38-chapter-production.test.ts. Phát hiện Sharp tự tính lại % khác làm tròn và hai API chặn dưới 2/3 ô. Dùng chung tọa độ, kiểm tra 860×1360/1680/2280 và rãnh 140 px. 13.500 px giữ một ảnh, 13.501 px thành 12.000 + 1.501 px. Tải nhiều tệp tùy quyền trình duyệt.


### Nhật ký Gói 3 — kiểm tra mã

tsc 0 · Vitest 137/137 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm layout-geometry.ts, image-gen.ts, novel-to-comic/render-panel/route.ts, NovelToComicPanel.tsx, server.py, v38-chapter-production.test.ts. Kiểm tra IP-Adapter thật, seed 424242, 16 bước, ghép Sharp 6 ô. 832×640 mất 7,578 s so với 1024×768 mất 11,961 s (−36,6%, kể cả khác biệt một lần làm nét mặt). 896×704 mất 9,579 s, 960×768 mất 10,399 s. Đỉnh bộ nhớ PyTorch reserved 7608 MiB khi có IP. Đồng tử, viền tóc rõ, cùng dáng tóc/mắt, ngón tay chưa chuẩn cả hai cỡ, không chứng minh đồng nhất tuyệt đối. Sàn số học ưu tiên hơn ví dụ 768×640 chỉ có 491.520 pixel. Ô nhỏ thực dùng 0,586–0,590 MP, Ultra và tắt thích ứng giữ 0,958–1,049 MP. Đã bỏ scale lần hai ở Draft.


### Nhật ký Gói 4 — kiểm tra mã

tsc 0 · Vitest 142/142 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm chapter-rules.ts, chapter-beat-planner.ts, chapter-ai.ts, gemini.ts, chapter-beats/route.ts, ChapterBeatReviewPanel.tsx, NovelToComicPanel.tsx và v38-chapter-production.test.ts. 5 preset sinh 4/4/5/6/6 cảnh. Với Demo 1–3 trang, nhiều cảnh chia sẻ một trang. Webtoon 18 trang, một trang solo cho 35 khung. Mỗi lần sửa nội dung hủy duyệt, quyền project/chap/cast kiểm tra phía máy chủ. Mô hình local dùng một lần generate với keep_alive 0 cho dàn ý.


### Nhật ký Gói 5 — kiểm tra mã

tsc 0 · Vitest 146/146 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa gồm chapter-execution.ts, chapter-production.ts, chapter-worker.ts, image-gen.ts, API chapter-beats, jobs và jobs/[id], ChapterBeatReviewPanel.tsx, ChapterProductionQueueBar.tsx, CreateHubView.tsx, MyWorksView.tsx, v38-chapter-production.test.ts. Dùng StudioRenderJob, khóa SQL UPDLOCK/HOLDLOCK lúc nhận việc, kiểm tra mã phiên trong giao dịch lưu trang, nhịp 15 giây, khôi phục sau 90 giây. Unit test đo một lượt worker tối đa, lỗi trang 3/4 sau hai checkpoint, tiếp tục chỉ trang 3–4, cổng duyệt và điều kiện job cũ. Chưa dùng kết quả mock thay cho nghiệm thu production.


### Nhật ký Gói 6 — kiểm tra mã

tsc 0 · Vitest 150/150 (tất cả bộ V37) · py_compile 20 + 2 tệp, exit 0.

Tệp sửa và thêm gồm `src/__tests__/v38-chapter-production.test.ts`, `scripts/qa/v38-production.mjs`, các API Studio `projects/[id]`, `merge`, `publish-catalog`, `jobs`, `jobs/[id]`, `chapter-beats`, cùng `chapter-ai.ts`, `chapter-worker.ts`, `chapter-execution.ts`, `chapter-production.ts` và `image-gen.ts`. Minh chứng ở [docs/qa/v38](qa/v38/) và [nhật ký kiểm chứng](loop/evidence/). Bản thay đổi [renderer.patch](qa/v38/renderer.patch) lưu chênh lệch của server.py đã áp dụng ngoài thư mục Git.

Rà soát phát hiện một Chap có thể bị xuất bản giữa lúc worker đang ghi trang, khiến các lần lưu kế tiếp bị từ chối. API hiện trả 409 khi còn việc chưa kết thúc. Worker kiểm tra danh sách trang khi tiếp tục và khi hoàn tất, kiểm tra phiên bản trước khi nâng nét, giữ lịch sử hoàn tác và tóm tắt cuối Chap. Khi AI dự phòng chuyển sang Ollama, worker yêu cầu xả renderer trước. Danh sách ưu tiên công việc đang chạy hoặc chờ tiếp tục. Kiểm tra hồi quy V38 có 18 ca. Không đổi schema, không migration, không huấn luyện hay sửa tts_service.py.

## 5. Kết quả nghiệm thu trên máy thật ngày 22/12/2026

Dấu [x] ở các gói ghi nhận phần triển khai và phép thử đã chạy. Hai mục tiêu đo dưới đây vẫn chưa đạt. Chưa đủ điều kiện xác nhận toàn bộ V38 đạt 100%.

- [ ] Tầng Xanh giảm ít nhất 25% thời gian của bốn khung cùng cấu hình. Đo được 6,28%. Đánh giá ảnh bằng mắt chưa chứng minh mức giảm chất lượng bằng 0.
- [ ] GPU toàn máy về 0 MiB. Đã dừng toàn bộ QA, ảnh chụp lúc 19 giờ 10 ghi 0% và 326 MiB. Lần kiểm tra sau khi lưu hồ sơ ghi 0% và 423 MiB. Cả hai lần chỉ còn Brave trong danh sách tiến trình của trình điều khiển. Không đóng ứng dụng người dùng.

### Tốc độ và chất lượng

| Phép thử seed 424242 | Trước | Sau | Nhận xét |
|---|---:|---:|---|
| 4 prompt khác nhau, Fast 16 bước, 832×640 | 27,382 s | 25,663 s | −6,28%, đã tính preencode và loại lần khởi động cả hai phía |
| 4 prompt lặp lại khi cache nóng | 27,382 s | 24,810 và 24,844 s | Khoảng −9,3%, số prompt mã hóa mới là 0 ở mỗi lần lặp |
| Đỉnh bộ nhớ PyTorch dành trước, không IP | 6.764 MiB | 6.762 MiB | Không thấy tăng theo 12 khung của B |
| IP-Adapter 16 bước, cùng seed và ảnh tham chiếu | 1024×768 mất 11,961 s | 832×640 mất 7,578 s | −36,6%, khung lớn có thêm một lần làm nét mặt nên chưa tách riêng tác động của độ phân giải |

Với bốn prompt mới, B vẫn cần mã hóa cả bốn. Cache tiết kiệm thời gian chuyển bộ mã hóa và tính lại embedding, còn vòng khử nhiễu trên GPU vẫn đủ 16 bước. Ảnh đối chứng [Fast](qa/v38/qa_v38_benchmark.jpg) và [IP-Adapter](qa/v38/qa_v38_ip.jpg) giữ viền tóc, mắt và tương phản rõ. Bố cục và tay thay đổi giữa các lần so sánh. Ảnh tham chiếu IP có đỉnh PyTorch reserved 7.608 MiB. Số này khác với tổng bộ nhớ GPU lấy mẫu qua nvidia-smi. Độ phân giải 832×640 dùng để khảo sát gần sàn 520.000 pixel. Ô nhỏ tự động của ứng dụng dùng 768×768, 832×704 hoặc 1024×576.

### Mẫu SQL Server riêng

**Ngọn Đèn Sau Bão · Webtoon V38** nằm trong project `af90d86e-b44f-464d-8284-c72a0f763b51`, ánh xạ một Story tại `/novel/f5d7ead7-9f71-4f46-9c17-ca0c3a59a7d7`. Tài khoản QA là tác giả thường. Script gọi API xuất bản, đặt `isApproved` bằng Prisma cho riêng bản ghi mẫu cục bộ khớp ID, tác giả và tên truyện, sau đó gọi lại API. Không kiểm thử thao tác bấm duyệt của quản trị viên. Các lần đồng bộ đều giữ một Story, hai Chap và 30 URL trang theo thứ tự. Dữ liệu mẫu được giữ lại sau QA.

| Chap | Trang / khung | Thời gian render trung bình mỗi khung | Tổng thời gian job | Trang đầu sau | Đỉnh GPU lấy mẫu | Nhiệt độ cao nhất |
|---|---:|---:|---:|---:|---:|---:|
| Tín hiệu xanh · Draft | 15 / 30 | 7,389 s | 800,898 s | 63,494 s | 7.168 MiB | 75°C |
| Bình minh trở về · Hybrid | 15 / 30 | 8,260 s | 367,321 s | 57,288 s | 7.197 MiB | 75°C |

Thời gian job tính từ tạo hàng đợi tới khi hoàn tất, gồm viết kịch bản, chuyển mô hình, nghỉ giữa khung và ghép trang. Chap 1 gồm khoảng 447 giây từ nhịp cuối đến lúc tiếp tục để thử mất máy chủ và dựng lại bản production. Sau hơn 90 giây, lần kiểm tra tiếp theo đưa job về PAUSED. Lệnh Resume giữ đúng 12 ID, tiếp tục trang 13. Renderer ghi 31 lần preencode và 61 lượt tạo ảnh cho 60 khung lưu cuối cùng do một khung của trang dở đã chạy trước lúc ngắt. Không tính lại trang đã có checkpoint.

Hai Chap có 4 cảnh mỗi Chap. Cả 60 prompt lưu đều bắt đầu bằng locationAnchorEn tương ứng. 58 khung 896×896, hai khung Hero trang 11 Chap 2 ở 1024×1024 mất 18,787 và 16,199 giây. Không dùng khóa nhân vật cho bộ mẫu, nên màu trang phục và diện mạo có thể khác giữa các khung. Nhiệt độ thực chưa chạm 82°C. Đã kiểm tra logic ngưỡng nghỉ bằng chuỗi nhiệt độ mô phỏng. [Số liệu chi tiết](qa/v38/results.json) và [mẫu GPU khoảng 2 giây/lần](qa/v38/gpu.csv).

### Cổng kỹ thuật và E2E

| Kiểm tra | Kết quả |
|---|---|
| TypeScript, Python, Vitest | Cả sáu lần TypeScript và py_compile đều exit 0. Vitest lần lượt 132, 136, 137, 142, 146, 150 ca đạt. Kiểm tra lại cuối cùng 24/24 tệp, 150/150 ca |
| npm run build · next build --webpack | BUILD_EXIT=0, tạo đủ 64/64 trang tĩnh. Có cảnh báo Node DEP0205 và metadataBase mặc định trên localhost |
| Chromium 158.0.8127.88 qua Puppeteer | Production 3000, health 8001 và 8002 trả 200, SQL Server 1433. Lần chạy cuối không PageError, không HTTP 5xx |
| Tạo và đọc trong lúc vẽ | Đổi Manga tuần sang Webtoon, chặn xếp hàng khi chưa duyệt, chỉnh và duyệt dàn ý trên UI. [Beat Sheet](qa/v38/qa_v38_beats1.png) và [mở trang đầu khi job còn chạy](qa/v38/qa_v38_live1.png) |
| Kho tác phẩm | Tách hai trang 29–30 sang Chap tạm rồi gộp lại qua API, giữ ID, Chap và URL. Hủy hộp thoại xóa, chuyển Webtoon/Manga, chuyển Chap, mở [mục lục](qa/v38/qa_v38_toc.png) |
| Tải Chap | Lần đầu cấu hình tải ở cấp Page không nhận tệp. Đổi sang Browser.setDownloadBehavior và đường dẫn Windows chuẩn. Chromium hoàn tất ba JPEG 12.000 + 12.000 + 1.200 px, Sharp giải mã được cả ba, độ lệch chuẩn kênh đỏ >5. Trình duyệt người đọc cần cho phép nhiều tệp |
| Danh mục | Mở từ [BXH](qa/v38/qa_v38_ranking.png), [trang chủ sáng](qa/v38/qa_v38_home_light.png), [trang chủ tối](qa/v38/qa_v38_home_dark.png), [Góc sáng tạo](qa/v38/qa_v38_showcase_dark.png), đọc cả hai Chap. Thử sự kiện lỗi bìa và xác nhận ảnh thay thế tải được |
| V37 và mobile | 390×844, không vượt 390 px tại /create, /my-works, /showcase, /, /ranking, /translate, /studio, /login, /register, /novel/[id] và [/read](qa/v38/qa_v38_mobile_catalog.png). Trang truyện chữ hiện 1.875 phần tử từ cùng audio, không đo chất lượng âm thanh |
| Bảo toàn demo | SHA-256 trước/sau trên project, trang, Chap và nhân vật, loại trừ bộ đếm lượt xem/thích, trùng khớp cả hai. Phá Vây Hủy Diệt 1/3/4 và Thanh Vân Tử Lôi Kiếm 1/4/1 theo Chap/trang/nhân vật |
| Dọn QA | Đã đóng Chromium thử nghiệm, Next, hai Python service, Ollama, dashboard và trình lấy mẫu, xóa tệp mật khẩu tạm. SQL Server vẫn chạy. [nvidia-smi sau dọn](qa/v38/after.txt) |
