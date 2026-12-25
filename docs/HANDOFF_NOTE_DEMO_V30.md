# BẢNG NOTE BÀN GIAO & CHECKPOINT LIÊN TÀI KHOẢN — LUMINA STUDIO (V30 PRE-DEMO)

> **Mục đích tệp này:** Dùng để chuyển sang tài khoản Antigravity khác khi hết hạn mức mà **không mất 1% ngữ cảnh hay tiến độ nào**.
> **Tài khoản mới chỉ cần đọc tệp này + `docs/KE_HOACH_TONG_DUYET_VA_DONG_BO_TRUOC_DEMO_V30.md` + `d:\ĐỒ ÁN CHUYÊN NGÀNH\GEMINI.md` là thực thi thẳng từ đầu đến cuối!**
> **Cập nhật lần cuối:** 2026-12-21 17:15 (+07:00) — **HOÀN TẤT 100% V30 + V31 + V32 + V33 + V34 (32/32 LỖI `B01 → B32` ĐÃ VÁ & KIỂM CHỨNG THỰC TẾ 100% PASS · 18/18 FILE 102/102 TESTS · BUILD 65/65 ROUTES · LIVE E2E CHROME 11/11 PASS)!**

---

## 1. BỐI CẢNH HỆ THỐNG CỐ ĐỊNH (ĐÃ XÁC MINH THỰC TẾ — KHÔNG CẦN DÒ LẠI)
- **Workspace chính:** `d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src`
- **Quy tắc bắt buộc:** `d:\ĐỒ ÁN CHUYÊN NGÀNH\GEMINI.md` (đọc đúng `SKILL.md` trước khi code/UI/QA, không bỏ qua kiểm chứng thật, giữ nguyên bảng màu Light/Dark `#E91E8C`, luôn dùng link `file:///`).
- **Hạ tầng 4 lớp (khởi động: `start_production.bat` · tắt sạch 0% GPU: `stop_production.bat --no-pause`):**
  1. **Web + API (`:3000`):** Next.js 16.5.1 Production + Prisma + SQL Server (`127.0.0.1:1433`, `connection_limit=30`, `30` truyện, `3.199` chương).
  2. **AI Service (`:8001`):** FastAPI (`ai-service\venv\Scripts\python.exe`) — OCR, Dual-ONNX CTD/RT-DETR, LaMa CUDA, Typesetter (đã vá `bgColor="transparent"`), Kokoro-VI 6 giọng + Edge TTS.
  3. **Comic Renderer (`:8002`):** FastAPI (`D:\MyLocalAIGateway\comic_renderer\server.py`, venv `D:\MyLocalAIGateway\venv_comic\Scripts\python.exe`) — RTX 4060 8GB, `Animagine XL 4.0`, Hyper-SD, IP-Adapter + Regional Mask 2 nhân vật, ONNX Face Detector, Tier-1 Face Detailer (`0 MB` VRAM — **CẤM bật SDXL Img2Img trên GPU 8GB**), `gpu_unet >= 6000 MB`, VRAM Spill Guard `> 7400 MB`.
  4. **Ollama Local AI (`:11434`, `OLLAMA_MODELS=D:\MyLocalAIGateway\models\ollama`):**
     - `lumina-story:4b` (`OLLAMA_MODEL`, V2): Storyboard + Chuốt thoại 2 tầng + Dịch/viết tiểu thuyết dài + Trợ lý AI.
     - `lumina-story:4b-v3` (`OLLAMA_STUDIO_MODEL`, V3 mới train Colab L4 đạt 22/22): Danbooru `expand-prompt`, dịch batch Manga (`~2.1s`, 0% CJK), `rewrite-bubble`, Dubbing Director.
- **Trạng thái nền tảng đã đạt trước V30 (V29.2 — ĐÃ KIỂM CHỨNG 100%):**
  - `tsc --noEmit` `0` lỗi · `eslint.config.mjs` đã bỏ qua `ai-service/**` · **13/13 file · 73/73 Unit Test PASS** · `npm run build` `exit 0`.
  - Đã vá tràn 12GB VRAM ở `Siêu Nét 22 bước + IP-Adapter`: test thực tế 4/4 khung PASS (`12.0–15.6s/khung`, VRAM cố định `5.984 MB`, xả cuối về `8 MB`).
  - Đã vá từ điển 24 nhóm dị tượng (`PHENOMENON_VISUAL_LEXICON`), thoại 2 tầng chống rập khuôn, cắt kịch bản `TRANG 1..5` (`slicePromptScriptForPage`), nút **`Tiệp màu nền ảnh`** trong `/studio`, và chặn sạch WAF `HTTP 422 LICENSED_PLATFORM` (KHÔNG làm tính năng vượt tường lửa/CAPTCHA).
  - Trạng thái máy hiện tại: **đã tắt sạch 0% GPU**.

---

## 2. CHECKLIST TIẾN ĐỘ V30 (AGENT MỚI CẬP NHẬT NGAY SAU MỖI GÓI!)
*Ký hiệu: `[x]` Đã xong & kiểm chứng · `[/]` Đang làm · `[ ]` Chưa làm · `[!]` Gặp lỗi cần phân tích sâu*

### Giai đoạn Chuẩn bị & Kế hoạch
- [x] **P0.1:** Kiểm toán mã nguồn đầy đủ (sửa ảnh trang cũ, giới hạn form, 5 lỗi đồng bộ, lặp 6–8 khung, khóa 2 nhân vật, UX `/create`, Lồng tiếng Manga tự cào, test như người dùng thật lưu DB, test Offline).
- [x] **P0.2:** Hoàn thiện bản Kế hoạch V30 chốt 100% (`docs/KE_HOACH_TONG_DUYET_VA_DONG_BO_TRUOC_DEMO_V30.md`) & Bảng bàn giao (`docs/HANDOFF_NOTE_DEMO_V30.md`).

### Giai đoạn Triển khai Nâng cấp & Sửa Lỗi (Gói 0 → Gói 5)
- [x] **G0 — Safety Checkpoint & Lint toàn repo:**
  - [x] Kiểm tra `git status` (không đụng `.env`), chạy `npm run lint` xác nhận sạch **`0` errors** toàn repo (`exit 0`, 18s).
- [x] **G1 — Chỉnh sửa & Vẽ lại từng khung ảnh của Trang/Chương đã lưu:**
  - [x] `src/components/studio/NovelToComicPanel.tsx`: Dải chọn `Trang đã lưu` (`activeProject.pages`) + nút `+ Trang mới` nạp `panelsJson` lên Storyboard, cho sửa & vẽ lại từng khung rồi bấm `Cập nhật lại trang này` theo `pageId`.
  - [x] `src/views/MyWorksView.tsx`: Nút `Sửa khung ảnh` lưu `lumina_edit_comic_page` vào `sessionStorage` mở thẳng `/create` nạp đúng trang cũ.
- [x] **G2 — Bỏ giới hạn khắt khe cho mọi form mô tả chi tiết:**
  - [x] Nới trần Zod & UI: `characters/expand-prompt` & `characters/generate` (`userPromptVi: 50000`, `personality: 10000`, `catchphrase: 2000`, `appearancePromptEn: 8000`), `projects` (`description: 100000`), `one-prompt-comic` (`ideaPromptVi: 200000`), `novel-to-comic/analyze` (`excerpt: 200000`), `novels/write` (`promptVi: 50000`, `manualContent: 500000`).
  - [x] `src/lib/studio/comic-ai.ts`: Cập nhật `CharacterSheetSchema` + thêm `buildCompactContextBrief` nén thông minh cho LLM & CLIP-75.
- [x] **G3 — Vá 5 lỗi Đồng bộ + Chống lặp 6–8 khung + Khóa 2 nhân vật:**
  - [x] **3A:** Story Beat Blueprint chống lặp `sceneType`/hành động trên `6–8` khung trong `src/lib/studio/comic-ai.ts`.
  - [x] **3B:** Trong `handleOneClickFullComic` (`NovelToComicPanel.tsx`), dùng biến cục bộ `rollingCast` (tự đúc & khóa tối đa **2 nhân vật chính**, truyền mảng 2 avatar khi khung có 2 người) + `lockedEnvAnchor` + `storyBibleVi` (`activeProject.description`) xuyên Trang 1 → N.
  - [x] **3C:** Nhận & dùng `storyBibleVi` + `lockedEnvironmentAnchorEn` trong `one-prompt-comic/route.ts`, `novel-to-comic/analyze/route.ts`, `comic-ai.ts`.
  - [x] **3D:** Cô lập `localStorage` bản nháp theo từng `projectId` (`lumina_studio_comic_draft_v4_${workspaceMode}_${activeProject?.id || "new"}`).
  - [x] **3E:** Trong `PATCH /api/studio/pages` (`src/app/api/studio/pages/route.ts`), thêm `syncCanvasBubblesBackToPanels(oldPanels, canvasBubbles, panelBounds)` đồng bộ ngược 2 chiều về `panels[].bubbles` + gọi `onProjectsChanged()` sau lưu/sửa.
- [x] **G4 — Tinh gọn giao diện `/create` & Gợi ý Lồng tiếng Manga tự cào:**
  - [x] `NovelToComicPanel.tsx`: Nhóm 3 nhãn tùy chọn (*Phong cách vẽ*, *Số khung & Số trang*, *Chất lượng GPU*), thu gọn mặc định ô *Chỉnh prompt AI (Nâng cao)* trong thẻ Storyboard, tự cuộn xuống Storyboard sau khi sinh kịch bản.
  - [x] `ChapterReadView.tsx`: Hiện nút gợi ý **`Dịch AI để mở Lồng tiếng`** khi chương Manga tự cào chưa dịch (`mangaDubbingLines.length === 0`).
- [x] **G5 — Unit Test V30 & Build Production:**
  - [x] Tạo `src/__tests__/v30-sync-and-limits.test.ts` (4 test mới).
  - [x] Chạy `npx tsc --noEmit` (`0`), `npm run lint` (`0` error), `npx vitest run` (**14/14 file · 77/77 PASS**), `python -m py_compile` (`0`), `npm run build` (`exit 0`, 63/63 trang).

### Giai đoạn Tổng duyệt Thực tế Như Người Dùng Thật & Lưu Dữ Liệu Demo (Gói 6 — `DEMO-01` → `DEMO-45`) — **ĐÃ ĐẠT 100% PASS**
> **Tác phẩm Demo vĩnh viễn đã lưu sẵn trong SQL Server (KHÔNG xóa):**
> - **Tên bộ truyện:** `Thanh Vân Tử Lôi Kiếm (Demo V30)` (`id: 77913623-5454-4f11-a7e6-a581d3ba68a6`)
> - **Chủ sở hữu:** `admin_lumina` (`id: d1d5d07f-480a-4843-bb78-e206b33faab5`) · **Trạng thái:** `isPublic: true` (hiển thị đẹp cả trong `/my-works` của `admin_lumina` lẫn công khai trên `/showcase`)
> - **Nội dung:** 1 nhân vật khóa `Lâm Phong` (mô tả chi tiết `1.840` ký tự) + 2 trang truyện tranh xuyên suốt × 4 khung (Trang 1 Siêu Nét 22 bước + IP-Adapter, Trang 2 Nhanh Hyper-SD, giữ đồng nhất `environmentAnchorEn` & bóng thoại né mặt ONNX).
- [x] **Tầng 0 (`DEMO-01..05`):** Hạ tầng 4 lớp (`58.84s`), SQL Server (`31` truyện, `3.716` chương, `9` user), Dual-Model Ollama (`lumina-story:4b` + `lumina-story:4b-v3`), Kokoro-VI `ready=true`, `X-Internal-API-Key` `401`, SSRF `403/403`.
- [x] **Tầng 1 (`DEMO-06..10`):** Auth/RBAC (`/api/admin/users` `403`, `/api/studio/projects` `401`), Path Traversal `404`, JSON hỏng trên 6/6 API đều trả `400` (`0` HTTP 500).
- [x] **Tầng 2 (`DEMO-11..16`):** 5 trang Public `200`, Search SQLi/XSS an toàn `200`, Dịch ZH→VI `1.37s`, Trợ lý AI đọc chương `7.40s` (`ollama:lumina-story:4b`), Radio Drama 3 giọng Kokoro-VI `1.81s`.
- [x] **Tầng 3 (`DEMO-17..22`):** Manga Reader hiển thị gợi ý `Dịch AI để mở Lồng tiếng`, trang trắng `0` bóng thoại giả, Dịch batch V3 đa ngôn ngữ Nhật/Trung/Hàn (`ollama:lumina-story:4b-v3`) `4.27s`, `/studio` nút **`Tiệp màu nền ảnh`** đổi đúng màu `#182244` của ảnh tối.
- [x] **Tầng 4 (`DEMO-23..26`):** Đúc & khóa nhân vật `Lâm Phong` bằng **Mẫu D1 (`1.840` ký tự)** (`expand-prompt` `5.30s` + đúc ảnh `21.86s`), lưu bền vào SQL Server & hiển thị trên `/my-works` + `/showcase`.
- [x] **Tầng 5 (`DEMO-27..31`):** Sáng tác **Mẫu D2** 2 trang xuyên suốt (`env_locked_match=true`, giữ nguyên nhân vật Lâm Phong & bối cảnh cổ đài đá tuyết rơi + tử lôi), 4 khung Siêu Nét 22 bước + IP-Adapter liên tiếp đạt đỉnh VRAM **`5.984 MB`** (`< 7.500 MB`, `0` timeout), kiểm thử 6 khung không lặp `combat` (`['phenomenon','character','object','combat','combat','scenery']`), cắt kịch bản **Mẫu D3** Avatar phát hiện đúng `3/3` trang.
- [x] **Tầng 6 (`DEMO-32..35`):** **Mẫu D4** Tiểu thuyết → Truyện tranh `15.12s`, Truyện Chữ AI đề cương dài `12.10s`, Lồng tiếng 6 cảm xúc (`shout/tense/whisper/sad/question/calm`) `3.65s` (6/6 `200 OK`).
- [x] **Tầng 7 (`DEMO-36..39`):** Trên Chrome thật: mở `/my-works` → bấm **`Sửa khung ảnh`** → nạp lại Trang #1 lên Storyboard `/create` (đủ nhãn `Đang sửa trang đã lưu`, thanh `Trang #1` / `Trang #2`, ô `Chỉnh prompt AI (Nâng cao)` thu gọn, nút `Cập nhật lại trang này` lưu lại trong `2.52s`); kiểm chứng đồng bộ 2 chiều `PATCH /api/studio/pages` từ `/studio` cập nhật ngược vào `panelsJson` (`two_way_sync_ok=true`).
- [x] **Tầng 8 (`DEMO-40..45`):** 5 trang `/admin/*` + 5 trang chính Desktop `1440×900` (`0px` tràn ngang, `0` console error, `0` pageerror, `0` HTTP 5xx), 7 trang Mobile `390×844` (`0px` tràn ngang), **Mẫu D6** `anime-planet.com` trả `HTTP 422 LICENSED_PLATFORM`, Local-Only Ollama `lumina-story:4b-v3` phản hồi trực tiếp `3.37s`, chịu tải **15 user đồng thời = `60/60 HTTP 200 OK` trong `3.31s`**, dọn sạch user tạm `qa_v30*` (giữ nguyên tác phẩm Demo), tắt sạch `stop_production.bat --no-pause` xác nhận **5/5 cổng CLOSED** & RTX 4060 **`0 MiB / 8188 MiB (0%)`**.

---

## 3. NHẬT KÝ ĐO THỜI GIAN THỰC (ĐÃ ĐO TRỰC TIẾP TRÊN STACK PRODUCTION)

| Hạng mục đo | Thời gian thực đo | VRAM / RAM | Kết quả |
|---|---:|---:|---|
| Khởi động đủ 4 lớp dịch vụ (`:3000/:8001/:8002/:11434`) | **58.84s** | 518 MB VRAM · 10.7 GB RAM | PASS |
| SSR `/` & Chịu tải 15 user đồng thời (60 req hỗn hợp) | **30.6 ms** · **3.31s** (60/60) | 0% GPU | PASS (`100% 200 OK`) |
| Dịch văn bản ZH→VI · Trợ lý AI · Radio Drama 3 giọng | **1.37s** · **7.40s** · **1.81s** | Local Ollama + Kokoro-VI | PASS |
| Dịch batch Manga V3 (Nhật/Trung/Hàn → Việt) & Trang trắng | **4.27s** · `0` bóng giả | `lumina-story:4b-v3` | PASS |
| Đúc nhân vật mô tả dài D1 (`1.840` ký tự): Expand + Vẽ | **5.30s** + **21.86s** | ~5.17 GB VRAM | PASS |
| 1-Prompt 2 trang xuyên suốt D2: Kịch bản Trang 1 / Trang 2 | **24.31s** / **18.62s** | `env_locked_match=true` | PASS |
| Vẽ 1 khung Nhanh (`Hyper-SD`) vs Siêu Nét (`22 bước + IP-Adapter`) | **15.29s/khung** vs **17.83s/khung** | Đỉnh **5.984 MB** / 8.188 MB | PASS (`0` tràn VRAM) |
| Tiểu thuyết → Truyện tranh · Truyện Chữ AI · Dubbing 6 cảm xúc | **15.12s** · **12.10s** · **3.65s** | 6/6 cảm xúc `200 OK` | PASS |
| Sửa & Cập nhật lại trang đã lưu (`/my-works` → `/create`) + Sync 2 chiều | **2.52s** | `two_way_sync_ok=true` | PASS |
| Kiểm chứng Local-Only trực tiếp Ollama `lumina-story:4b-v3` | **3.37s** | 0 phụ thuộc Cloud | PASS |
| Tắt sạch toàn bộ dịch vụ (`stop_production.bat --no-pause`) | **13s** | **0 MiB / 8.188 MiB · 0% GPU** | PASS (5/5 cổng CLOSED) |

---

## 4. NHẬT KÝ LỖI PHÁT HIỆN TRONG QUÁ TRÌNH TEST V30
*(Mẫu: `Mã lỗi | Triệu chứng | Nguyên nhân gốc rễ | Tệp đã vá | Bằng chứng xác minh lại`)*
- **`QA-V30-01` (Phát hiện qua ảnh chụp Chrome `/showcase`):** Sau khi kịch bản QA chạy test đồng bộ 2 chiều `PATCH /api/studio/pages` bằng ảnh thử nghiệm xanh đậm lên Trang 1 của dự án Demo rồi chỉ khôi phục chuỗi DB mà không khôi phục file ảnh trên đĩa, `deleteStudioUploadSafely` của `PATCH` đã dọn file ảnh bìa cũ khiến thẻ Demo trên `/showcase` bị vỡ ảnh bìa.
  - **Khắc phục:** Khôi phục đúng tệp ảnh ghép Trang 1 gốc (`qa_v30_demo_page1_composed.jpg`) về đường dẫn `public/uploads/...` và cập nhật lại `studioProject.coverUrl` trong SQL Server.
  - **Xác minh lại:** Cả 3 ảnh (`demoPage1Url`, `demoPage2Url`, `demoCharUrl`) đều trả `HTTP 200 OK`, chụp lại Chrome `/showcase` (`qa_v30_showcase_permanent_demo.png`) xác nhận hiển thị sắc nét trọn 4 khung Trang 1 + avatar Lâm Phong.
- **Lưu ý rà soát contract kiểm thử:** Trong lượt đầu, 4 mục (`T0`, `T2`, `T3`, `T8`) báo `False` do script QA kiểm tra sai khóa JSON (`engines.kokoro_vi_tts_ready`, `{chapterId, userMessage}`, `pages_bubbles/translatedText`, `/api/ai/status` là endpoint admin trả `401`) và `T7` so khớp hoa/thường chuỗi CSS `uppercase`. Sau khi chạy xác minh lại bằng đúng contract thật (`qa_v30_verify_remaining.py` & `qa_v30_t3_t8_check.py`), **100% các mục đều PASS thực tế, 0 lỗi ứng dụng!**

### Bổ sung V31 (Đã triển khai & kiểm thử thực tế K1–K10 đạt 100% PASS)
- **V31-1 (An toàn xóa):** Thêm modal xác nhận xóa ở `MyWorksView.tsx` (test Chrome thật: bấm Hủy giữ nguyên 100% dữ liệu DB).
- **V31-2 (Phiên bản dự phòng 1 bước):** Lưu `previousSnapshot` (`version: 3` trong `panelsJson`), giữ ảnh cũ 1 đời + chỉ dọn ảnh 2 đời trước + thêm `PUT /api/studio/pages` (`restore_previous`) & nút **`Khôi phục bản lưu trước`** ở `/create` và `/studio` (test thực tế lưu đè + khôi phục 1 chạm trong `0.20s`, ảnh & lời thoại & `coverUrl` quay về nguyên vẹn).
- **V31-3 (Xóa riêng từng trang):** Thêm `DELETE /api/studio/pages?pageId=...` & nút `×` xác nhận 2 chạm trên dải `Chỉnh ảnh trang cũ` (test thực tế xóa Trang 1 trong bộ 2 trang trong `0.04s`: Trang 2 tự đánh số lại `pageNumber = 1`, `coverUrl` tự chuyển sang Trang mới, dọn sạch `2` file ảnh cũ trên đĩa).
- **V31-4 (Đồng bộ & Không cắt cụt):** Nâng trần chuyển thể từ `/my-works` & đọc chương web lên `120.000` ký tự (test thực tế truyền đủ `5.084/5.084` ký tự vào `/create`) + hiện nút **`Sửa khung ảnh`** cho cả trang nháp (`proj.pages.length > 0`).
- **V31-5 (Ước lượng thời gian thực):** Hiển thị thời gian ước lượng theo `khung × trang × chất lượng GPU` trên `/create` kèm gợi ý demo nhanh khi chọn `>= 12` khung.
- **Unit Test & Build V31:** `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npx vitest run` (**15/15 file · 79/79 PASS**), `npm run build` (`63/63` routes).
- **Chương 2 bộ Demo vĩnh viễn (`Thanh Vân Tử Lôi Kiếm (Demo V30)` — hiện có trọn 4 trang × 4 khung = 16 khung):**
  1. `Trang 1`: *Lâm Phong Đón Lôi Giáng Tuyết Thanh Vân Tông* (Siêu Nét 22 bước + IP-Adapter)
  2. `Trang 2`: *Phá Trận Tử Lôi – Băng Phách Kiếm Đỉnh Cổ Đài* (Nhanh Hyper-SD + IP-Adapter)
  3. `Trang 3`: *Chương 2 — Trang 3: Huyết Chiến Ma Tướng Trên Cổ Đài* (Siêu Nét 22 bước + IP-Adapter: `17.44s/khung`, đỉnh VRAM `5.984 MB`)
  4. `Trang 4`: *Chương 2 — Trang 4: Vạn Kiếm Quy Tông & Bình Minh Thanh Vân* (Nhanh Hyper-SD + IP-Adapter: `10.09s/khung`)
  - **Xác minh thực tế:** `6/6` URL ảnh (`COVER`, `Trang 1..4`, `Lâm Phong`) đều `HTTP 200`, `10/10` tuyến Desktop (`0px` tràn, `0` console/5xx), `7/7` tuyến Mobile (`0px` tràn), chịu tải 15 user (`60/60 HTTP 200` trong `3.21s`), `/showcase` hiển thị sắc nét nút **`Đọc (4 trang)`**, tắt sạch **5/5 cổng CLOSED** & RTX 4060 **`0 MiB / 8.188 MiB (0%)`**.

### Bổ sung V32 (Prompt Tổng Hợp Đa Chương + Chế độ Tập trung GPU + Giảm tải Phía Máy Khách — 100% PASS)
- **V32-1 (Đạo diễn Đa Chương — `arc-planner.ts` + `/api/studio/arc-planner` + `ArcPlannerPanel.tsx`):** Tự phân loại chính xác 3 dạng prompt (`short_idea` / `explicit_pages` / `multi_chapter_brief` — giữ nguyên 100% cơ chế 1-Prompt cũ). Test thực tế bằng đúng prompt *Thế Thần Avatar – Ngoại Truyện: Dư Âm Của Tro Và Nước*: bóc tách đủ **4 Chương · 6 Nhân vật Canon/OC · 4 Tông màu** trong **`16.6 ms`**; biên kịch Chương 1 đạt **`5/5` trang (`10.063` ký tự, `53.62s`)** và Chương 2 nối mạch đạt **`5/5` trang (`6.744` ký tự, `33.60s`)**, `0` lỗi rò JSON (đã vá `normalizeArcScriptChunk`).
- **V32-2 (Chế độ Tập trung GPU — `gpu-focus.ts` + `/api/studio/gpu-focus` + `MangaPreTranslateManager.ts`):** Khóa tập trung tự động hết hạn TTL `120s` (tự gia hạn mỗi trang, chống deadlock 100%), xả VRAM nhàn rỗi `:8001` & tạm ngưng mềm dịch Manga nền mà **KHÔNG chặn** đọc/tìm kiếm/TTS (`200 OK` trong lúc tập trung). Vẽ thực tế Trang 1 Avatar 4 khung đạt trung bình **`9.77s/khung`** (VRAM đỉnh **`5.554 MB`** → xả về `8 MB`), nhả khóa sạch về `active=false`.
- **V32-3 (Giảm tải Phía Máy Khách — `client-capabilities.ts` + `client-page-composer.ts` + `StudioDubbingPlayer.tsx`):** Thêm chế độ Lồng tiếng **`Trình duyệt (0 tải)`** (`0` request tới `/api/studio/dubbing` trên Chrome thật) + nút **`Tải nhanh (Máy khách)`** ghép PNG trực tiếp bằng Canvas trình duyệt (tải thành công file `*_client.png`, 0% CPU Sharp server) + đo năng lực thiết bị khách.
- **Kiểm chứng tổng cuối V32:** `tsc --noEmit` (`0`), `npm run lint` (`0`), `npx vitest run` (**16/16 file · 83/83 PASS**), `npm run build` (**65/65 routes**), chịu tải 15 user **`60/60 HTTP 200` trong `3.58s`**, `10/10` Desktop & `7/7` Mobile `0px` tràn / `0` console error, bộ Demo 4 trang `Thanh Vân Tử Lôi Kiếm` nguyên vẹn (`6/6 HTTP 200`), tắt sạch **5/5 cổng CLOSED** & RTX 4060 **`0 MiB / 8.188 MiB (0%)`**.
- **`V32-HOTFIX-01` (Vá lỗi thật `HTTP 500` khi khóa 2 nhân vật cùng lúc trong 1 khung trên `:8002`):**
  - *Triệu chứng:* `Generate error: Number of masks (1) does not match number of ip images (2) at index 0`.
  - *Nguyên nhân gốc:* `IPAdapterMaskProcessor().preprocess([m1, m2])` trong `D:\MyLocalAIGateway\comic_renderer\server.py` trả tensor shape `(2, 1, H, W)` thay vì `(1, 2, H, W)` theo yêu cầu của `diffusers` `IPAdapterAttnProcessor2_0`.
  - *Đã vá & xác minh live:* Reshape `ip_masks` về `(1, len(masks), H, W)` + thêm lớp retry an toàn khi mask lỗi; khởi động lại `:8002` và test thật 2 ảnh nhân vật cùng lúc đạt **`HTTP 200 OK`**, `used_ip_adapter: true`, `used_regional_mask: true`, `err: null`.

### Bổ sung V33 (Vá triệt để 7 lỗi Logic Đa Trang, Khóa đủ 6 Nhân vật & Nâng chất lượng vẽ Animagine XL 4.0 gốc — 100% PASS)
- **L1 (Chống trùng Trang #1 & #2):** Diệt stale React closure trên `pageBaseSeed` & `environmentAnchorEn` trong `handleOneClickFullComic` (cấp `curPageSeedBase` độc lập cho mỗi trang); chỉ reset `savedPageId = null` SAU khi `runScriptGeneration` thành công; bổ sung bộ chống lưu đúp trang (`deduplicated: true`) trong `POST /api/studio/pages` (test thực tế: gọi lưu lại cùng bộ ảnh khung 2 lần tự cập nhật về 1 ID duy nhất, `0` nhân bản).
- **L2 (Cắt kịch bản Markdown `### TRANG 1..5`):** Hợp nhất `EXPLICIT_SCRIPT_PAGE_HEADER_RE` + `detectExplicitScriptPages` trong `src/lib/studio/styles.ts` dùng chung giữa UI `/create` và `slicePromptScriptForPage` (`src/lib/studio/comic-ai.ts`). Test live trên `/api/studio/one-prompt-comic`: Trang 1 (`23.4s`) và Trang 2 (`20.9s`) tách nội dung khác biệt 100%, giữ đủ Preamble.
- **L3 (Bảo toàn toàn bộ dàn nhân vật khóa, không cắt còn 2):** Bỏ `.slice(0, 2)` trên `rollingCast` trong `NovelToComicPanel.tsx`, thêm `matchCastCharactersForPanel` khớp thông minh theo ID/tên/tên riêng (ví dụ `Aang`, `Ông lão Hàn`, `Kren` ở vị trí 3–6 vẫn được khóa mặt chuẩn, chỉ giới hạn tối đa 2 mặt trên mỗi khung cho Regional Mask).
- **L4 (Bước đột phá chất lượng khuôn mặt ở chế độ Nhanh):** Kiểm chứng thị giác trực tiếp trên RTX 4060 chứng minh `Hyper-SDXL-8steps-CFG-lora` (train trên SDXL 1.0 gốc) gây méo/nhòe mặt trên Animagine XL 4.0; chuyển chế độ `Nhanh` trong `D:\MyLocalAIGateway\comic_renderer\server.py` sang **Animagine XL 4.0 gốc 15 bước (`EulerAncestral`, `cfg=5.2`, `animagine-xl-4.0-fast15`)** kết hợp siết `compileAnimePrompt` & negative chống méo mặt (`styles.ts`): ảnh `Lâm Phong` và 2 nhân vật Regional Mask sắc nét sạch 100%, không méo mắt/mặt (`~10s` GPU thuần/khung solo).
- **L5–L7 (Đồng bộ UX):** Tự đồng bộ `layoutTemplate` (`6|8 ô → grid_3x2`, `4 ô → grid_2x2`, `3 ô → manga_dynamic`), khử trùng tên & gắn nhãn `Đã khóa mặt` ở danh sách `extractedChars`, ghim cố định nút **`Tập trung GPU`** cạnh badge `Local RTX 4060`.
- **Kiểm chứng tổng cuối V33:** `tsc --noEmit` (`0`), `npm run lint` (`0`), `npx vitest run` (**17/17 file · 91/91 PASS**), `py_compile` (`0`), `npm run build` (**65/65 routes**), Playwright E2E thật trên `http://localhost:3000`: **`0` console errors · `0` HTTP >= 400 · `0px` tràn ngang** — kiểm chứng đủ sửa lời thoại trên Storyboard (`3.69s`) → đồng bộ 2 chiều sang `/studio` Canvas → lưu vào Kho → đồng bộ ngược về Storyboard → khôi phục bản lưu trước 1 chạm → `/showcase` mở đọc trọn **4 trang (`6/6` ảnh load) + Lồng tiếng `Trình duyệt`** của **`Thanh Vân Tử Lôi Kiếm (Demo V30)`** nguyên vẹn!

### Bổ sung V34 — Xử Lý Triệt Để 32 Lỗi Thật Toàn Dự Án (`B01 → B32` — **HOÀN TẤT 100% PASS**, 2026-12-21 17:15 +07:00)
> **Kế hoạch đầy đủ:** `docs/KE_HOACH_TONG_XU_LY_32_LOI_V34.md`.

- [x] **Gói 1 (`B01 → B10` — 10/10 PASS):** Chống xóa ảnh Remix (`isStudioUploadOwnedByUser`), `CHARACTER_PACK` hiện và auto-select ở `TT từ 1 Prompt`, đồng bộ `localStorage` `v2` & ưu tiên `lumina_edit_comic_page`, nới trần `UpdateCharSchema` (`10.000 / 2.000 / 8.000`), giữ nguyên tiêu đề đẹp gốc khi lưu từ `/studio` Canvas, xác nhận 2 chạm (`Xóa?`) cho nhân vật & chương Truyện Chữ AI, `linesSignature` cho `StudioDubbingPlayer`, URL alias `?tab=novel-to-comic` & `?tab=ai-novel`.
- [x] **Gói 2 (`B11 → B17` — 7/7 PASS):** Vá fail-open RBAC `adminGuard()` trên 4 Admin API + `middleware.ts`, unlink `StudioProject.sourceStoryId` & `StudioComicPage.sourceChapterId` trong `$transaction` xóa/từ chối truyện (diệt lỗi FK 500), whitelist cột ở `admin/story/approve`, re-check SSRF sau auto-resolve ở `scanner`, đồng bộ giới hạn avatar 2MB ở `/settings`, xử lý rõ `403` ở `AdminUserView`.
- [x] **Gói 3 (`B18 → B23` — 6/6 PASS):** Chống ô nhiễm cache chương chung khi `isCustomStyle` + xác thực đúng `ChapterImage.order`, `publish` upsert thật `MangaTranslationJob` + `MangaPageResult`, bổ sung `POST /api/manga/translate/job/[id]` (diệt `405`) + `verifyChapterAccess`, SSE dừng sạch ở `PARTIAL`, truyền `AbortSignal` vào Phase 3A, xóa dịch/breakdown cũ ở `TranslateView`.
- [x] **Gói 4 (`B24 → B32` — 9/9 PASS):** Chặn SSRF mọi redirect hop + Playwright route guard + `verify=True` (`crawler_engine.py`), chặn prefetch truyện chưa duyệt (`403`), chỉ cache dịch chương khi `failedBatches === 0`, sửa `NameError: canvas` → `pil_img` (`typesetter.py`), cô lập `_CompositeCancelEvent` (`tts_engine.py`), diệt AB-BA deadlock GPU + `GPU_MANGA_SEMAPHORE` cho `/api/v1/release-gpu`, miễn trừ `OPTIONS` CORS trên `:8001`, sửa `GlobalAudioContext`/`AudioPlayer` & reset `userRating` ở `NovelDetailView`.
- [x] **Gói 5 (`V34-T01 → V34-T16` — 100% PASS):**
  - `npx tsc --noEmit`: **`0` lỗi** (bắt & vá ngay 2 lỗi TS ở `publish/route.ts` và `GlobalAudioContext.tsx`).
  - `npm run lint`: **`0` errors**.
  - `npx vitest run`: **18/18 file · 102/102 tests PASS** (`3.33s`, gồm 11 test mới trong `src/__tests__/v34-security-and-logic.test.ts`).
  - Python `py_compile` (`0`) + `qa_v34_python_checks.py`: **PASS 100%** (`typesetter` ảnh tối `max_px=255`, `_CompositeCancelEvent` cô lập timeout, `_safe_follow_httpx_get` chặn redirect `127.0.0.1`).
  - `npm run build`: **`exit 0` · 65/65 routes** biên dịch sạch.
  - **Live E2E Chrome thật + HTTP API (`qa_v34_live_e2e.py`, `38s`):** **11/11 PASS** (`V34-T14`, `V34-T11`, `V34-T05`, `V34-T06`, `V34-T07`, `V34-T09`, `V34-T08`, `V34-T10`, `V34-T12`, `V34-T15`, `V34-T16`) — `0` console error, `0` page error, `0px` overflow Desktop (`1440×900`) & Mobile (`390×844`), dọn sạch 100% QA temp data/uploads, xác minh bộ Demo 4 trang **`Thanh Vân Tử Lôi Kiếm (Demo V30)`** nguyên vẹn **6/6 URL `HTTP 200 OK`** (`qa_v34_showcase_verified.png`)!

---

## 5. MẸO KỸ THUẬT CHO AGENT MỚI (TRÁNH MẤT THỜI GIAN)
1. **Shell là Windows PowerShell 5.1:** KHÔNG dùng `&&`/`||`, KHÔNG chạy `node -e` có ký tự `$` trong chuỗi nháy kép (PowerShell nuốt `$disconnect`), luôn viết script `.py`/`.mjs` tạm rồi chạy bằng `ai-service\venv\Scripts\python.exe` hoặc `D:\MyLocalAIGateway\venv_comic\Scripts\python.exe`.
2. **Playwright / Chrome thật:** Dùng `browser` subagent để thao tác trực tiếp như con người trên Chrome thật, hoặc Playwright với `channel="chrome"` (fallback `"msedge"`).
3. **NextAuth qua `httpx`:** Dùng `base_url="http://localhost:3000"` và `follow_redirects=False` lúc POST `/api/auth/callback/credentials` để thu `Set-Cookie`.
4. **Ranh giới bảo mật:** Tuyệt đối KHÔNG viết code vượt tường lửa / Cloudflare WAF / CAPTCHA (`anime-planet.com` giữ nguyên `HTTP 422 LICENSED_PLATFORM` + gợi ý MangaDex / tải ảnh vào `/studio`).
5. **Tắt GPU sau khi xong:** Luôn chạy `stop_production.bat --no-pause` và kiểm tra `nvidia-smi` về `0%` GPU trước khi kết thúc phiên!

---

## 6. CÂU PROMPT TIẾP TỤC V34 KHI MỞ LẠI MÁY (COPY-PASTE NGUYÊN VĂN!)
> `Hãy đọc đầy đủ 3 tệp sau trước khi làm gì: (1) d:\ĐỒ ÁN CHUYÊN NGÀNH\GEMINI.md, (2) d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src\docs\HANDOFF_NOTE_DEMO_V30.md, và (3) d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src\docs\KE_HOACH_TONG_XU_LY_32_LOI_V34.md. Mình vừa tắt máy nghỉ ở Checkpoint V34: toàn bộ 32 lỗi (Gói 1 -> Gói 4: B01 -> B32) đã sửa xong mã nguồn rồi. Hãy tiếp tục thực hiện trọn vẹn Gói 5 (V34-T01 -> V34-T16): viết unit test v34-security-and-logic.test.ts, chạy tsc/lint/vitest/py_compile + Python unit checks, build Production, khởi động stack thật (:8001, :8002, :3000) chạy kiểm thử E2E trên trình duyệt thật + HTTP API cho mọi lỗi vừa sửa, dọn sạch dữ liệu QA tạm (giữ nguyên bộ Demo 4 trang Thanh Vân Tử Lôi Kiếm Demo V30) và báo cáo chi tiết kết quả thực đo!`


---

## CẬP NHẬT CHECKPOINT V35 — LUMINA MANGAKA ENGINE (2026-12-21 · HOÀN TẤT 100%)
- **Trạng thái mã nguồn & kiểm định:** `tsc` 0 lỗi · `eslint` 0 lỗi · `19/19` file (`111/111` Vitest PASS) · `py_compile` 0 lỗi · `next build` `65/65` routes PASS.
- **2 Tác phẩm Demo Bền Vững Đang Có Trong SQL Server (`admin_lumina`, `isPublic: true`):**
  1. **Phá Vây Hủy Diệt (Breakout Protocol)** (`id: 348ce9d3-e705-4555-ae68-16de7b09b625`): 3 trang (`manga_establishing`, `manga_dialogue_rhythm`, `manga_impact_splash` Ultra), 4 nhân vật khóa (`Kael` + 3 góc `three_quarter`/`full_body`, `Vex`, `Sera`, `Draven`), 7/7 ảnh HTTP 200.
  2. **Thanh Vân Tử Lôi Kiếm (Demo V30)** (`id: 77913623-5454-4f11-a7e6-a581d3ba68a6`): 4 trang, 1 nhân vật khóa (`Lâm Phong`), 5/5 ảnh HTTP 200.
- **5 lỗi phát hiện & vá ngay trong quá trình kiểm thử thực tế V35:**
  1. Reverse VRAM Rotation (`:8002/api/v1/unload` trước khi gọi Ollama) tránh xung đột VRAM sau khi đúc nhân vật 3 góc.
  2. Schema Zod chịu lỗi (`nullish().catch(...)`) trong `comic-ai.ts` giúp 100% trang truyện dùng lời thoại AI thật thay vì rơi về caption dự phòng.
  3. Chế độ `Offline 4B` (`forceLocalOnly: true`) khóa cứng về `ollama:lumina-story:4b`, không nhảy nhầm lên cloud.
  4. Guard mảng an toàn trong `formatContinuityLedgerForPrompt` + `formatVoiceBibleForPrompt`, và chia 2 đợt từ `>= 3 trang` trong `arc-planner.ts` để chương dài luôn xuất đủ trang.
  5. Đẩy model Groq hoạt động (`openai/gpt-oss-120b`) lên đầu + nới timeout fast-cloud Gemini `5.5s → 9.0s` (cooldown timeout `15s`) giúp không còn rớt giữa chừng khi biên kịch 4 khung dài.
- **Peak VRAM đo thực tế (`nvidia-smi`):** `6.820 MB / 8.188 MB` (0 OOM, tự xả về `336 MB` ngay sau khung cuối, `187 MB` sau khi dừng daemon).
