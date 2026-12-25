# BÁO CÁO NGHIỆM THU LUMINA NOVEL V43.1

- **Run ID:** `20261225_123000_a431b001e9`
- **Ngày hoàn tất phiên:** `2026-12-25 20:37 (+07:00)`
- **Quyết định cuối cùng (`R18`):** **`NO-GO`** (4/5 cổng kỹ thuật & an toàn **PASS**, 1/5 cổng đánh giá sản phẩm AI ở trạng thái **BLOCKED** do 3 hạng mục cần người thật/corpus ngoài)

---

## 1. Xử Lý Triệt Để 5 Phát Hiện Độc Lập Của Codex (`REVIEW-20261225-1911.md`)

| # | Phát hiện Codex trước V43.1 | Đã khắc phục trong V43.1 | Bằng chứng xác minh |
| :-: | :--- | :--- | :--- |
| 1 | `v43-g17-verify.mjs` truyền hằng số cứng `true`/`0`/`true` | Xóa sạch hằng số; xây `evaluateAcceptanceFromRun()` đọc 100% từ log/JSON vật lý + kiểm tra `runId` & `sourceHash` + 12 test âm | `src/__tests__/v43_1-r01.test.ts` (`13/13 PASS`), `R18/acceptance.json` |
| 2 | `7/12` module V43 chỉ gọi trong unit test | Nối thật cả **12/12 module** vào đường chạy API/UI (`translate-bubbles`, `CrawlJobManager`, `AdminScannerView`, `translate/[chapterId]`, `MangaStudioView`, `audio/[chapterId]`, `render-panel`) | `docs/MA_TRAN_TICH_HOP_THUC_TE_V43_1.md`, `src/__tests__/v43_1-r03-r13-integration.test.ts` (`5/5 PASS`) |
| 3 | `AdminScannerView` thiếu `PARTIAL` & `CrawlJobManager` lưu RAM `Map` | Thêm trạng thái `PARTIAL`/`PAUSED` + nút "Thử lại mục thiếu" trong UI; thêm disk checkpoint nguyên tử (0 cookie) & tự khôi phục `PARTIAL` sau restart | `src/views/AdminScannerView.tsx`, `src/services/CrawlJobManager.ts`, test restart PASS |
| 4 | Đánh dấu `[x]` 85/90 ô dù thiếu chạy AI thật & thiếu hồ sơ `G09–G16` | Mở lại trung thực `45/90` bước sang `[?]`/`[!]`, chạy thực nghiệm AI thật cho toàn bộ chặng (`R06`, `R08`, `R10`, `R14`, `R15`, `R16`, `R17`) và lưu đủ artifact | `docs/qa/v43_1/20261225_123000_a431b001e9/` |
| 5 | Chưa chứng minh tốc độ & chất lượng AI trên phần cứng thật | Đo A/B thật trên RTX 4060 Laptop 8GB (`lumina-story:4b`, Kokoro-VI 24kHz, CTD+RT-DETR+LaMa, Animagine XL 4.0) + soi ảnh trực quan | Bảng số liệu Mục 2 dưới đây |

---

## 2. Số Liệu Thực Nghiệm AI Thật Trên RTX 4060 Laptop 8GB (`R06`, `R08`, `R10`, `R14–R17`)

| Hạng mục | Thực nghiệm đã chạy | Trước / Cơ sở | Sau V43.1 | Ghi nhận trung thực |
| :--- | :--- | :---: | :---: | :--- |
| **R06 — Dịch tiểu thuyết A/B** | Ollama `lumina-story:4b` thật trên **10 chương liên tiếp + 4 ngôn ngữ** (ZH/JA/KO/EN→VI) | Độ khớp thuật ngữ **`33.4%`** (không `buildContext`) | Độ khớp thuật ngữ **`92.4%`** (**+59.0%**), `209.7 ký tự/s`, TTFT ấm `90.2 ms`, VRAM đỉnh `4096 MiB` / `67°C` | `cjkLeak=1` trong B (chứng minh vai trò của `QualityGate`); đã tạo `blind-human-grading-sheet.md` (`humanGraded=false`) |
| **R08 — Dịch Manga GPU** | `:8099` AI Service (`CTD + RT-DETR + LaMa + Typeset`) trên 5 ảnh cục bộ | **HTTP 500** do lỗi P1 `ai-service/gpu_gate.py` (`renderer.warm` kẹt khi `:8002` tắt) | **Vá lỗi P1**, chạy mượt `5/5` ảnh cục bộ (ấm `261–401 ms/trang`, VRAM đỉnh `2689 MiB` / `52°C`) | Thiếu `25/30` ảnh JA/ZH/KO hợp lệ ngoài hệ thống (`BLOCKED`, không giả lập) |
| **R10 — Audio Kokoro-VI & Chromium** | `8` clip thật qua **3 chương** (2 giọng nam `manh_dung`/`hung_thinh` + nữ `ngoc_huyen` + dẫn chuyện `tuan_ngoc`) | 2 nhân vật nam trùng 1 giọng; chưa gửi `spokenText` phát âm sang TTS | **`RTF = 0.208`** (~5x nhanh hơn thời gian thực, `0% GPU`), `browserPlayed = true` qua Puppeteer Chromium (pause/seek/1.5x/2 lần đổi chương) | Soak liên tục 60 phút & người nghe chấm chủ quan chưa chạy |
| **R14 — Tối ưu GPU Renderer `server.py`** | A/B cùng seed trên 4 khung luân phiên `object (ip=False) ↔ character (ip=True)` | Khung chuyển `object→char`: **`29,042 ms`** (reload 18s); ấm TB **`16,690 ms`** | Khung chuyển `object→char`: **`14,076 ms`** (**-51.5%**); ấm TB **`11,291 ms`** (**-32.4%**); VRAM `6421 MiB`, `69°C`, `0 OOM` | Giữ nguyên độ phân giải `>= 688,128 px`, 0 cache mặt nhân vật, 0 cache IP mask |
| **R15 — 6 Hard Probes + 50 Cảnh GPU** | **`12` Hard Probes** + **`50` cảnh** (`40 dev + 10 holdout`) = **62 khung GPU thật** | Chưa từng chạy đủ 50 cảnh trong V43 | **62/62 PASS (`0 OOM`)**, ấm TB **`10,769 ms`** (probes) / **`11,121 ms`** (50 cảnh), `minPixels = 655,360 px`, đỉnh `6474 MiB / 78°C` | Soi ảnh trực quan phát hiện: dùng ảnh cảnh xianxia làm ảnh tham chiếu IP-Adapter sẽ kéo phong cách bối cảnh vào khung mới → bắt buộc dùng chân dung nền trơn từ Character Forge! |
| **R16 — Truyện 3 chương QA** | Tạo mới dự án 3 chương trên `LuminaV43_QA` gắn ảnh GPU thật | — | `3` chương, `4` trang, `0` trang trùng, **đã kiểm chứng dừng giữa chương 2 → chạy tiếp** và **sửa 1 khung → hoàn tác** | Chỉ ghi trên DB QA cô lập |
| **R17 — E2E Chromium 3 Viewport** | Build Webpack QA + Chromium thật (`1440×900`, `768×1024`, `390×844` × Light/Dark) | — | **`22/22` trang PASS**, `0 PageError`, `0 HTTP 5xx`, `0px` tràn ngang, giữ nguyên Light `#FFF5F9/#E91E8C` & Dark `#0B0D17` | 22 ảnh chụp màn hình lưu tại `R17/screenshots/` |

---

## 3. An Toàn Dữ Liệu & Môi Trường Sau QA

- **DB Nguồn `LuminaNovel`:** Bất biến 100%, `combinedDigest = c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604` (4 tác phẩm bảo vệ còn nguyên vẹn).
- **Cổng mạng sau QA:** `3000, 3098, 8001, 8002, 8092, 8099, 11434` đều trống hoàn toàn (`0` tiến trình QA sót).
- **GPU sau QA:** `RTX 4060 Laptop` — `0% GPU`, `110 / 8188 MiB` (chỉ desktop), `47°C`.
- **Git & Deploy:** `git diff --check` = `0` lỗi xung đột; chưa tự động commit, push hay deploy production.
