# 🌟 LuminaNovel & Lumina Creative Studio — Nền tảng Đọc, Dịch AI, Audio Karaoke & Sáng tác Truyện Tranh Đa Tầng

Đồ án Chuyên ngành xây dựng hệ thống đọc truyện chữ (Light Novel / Web Novel), truyện tranh (Manga / Manhwa / Manhua) và **Xưởng Sáng Tạo Truyện Tranh AI cục bộ (`Lumina Creative Studio`)** tối ưu cho phần cứng phổ thông (**RTX 4060 Laptop 8GB VRAM / 16GB RAM**). Hệ thống kết hợp **AI dịch thuật bản địa hóa trực tiếp trên khung tranh**, **Audio đọc truyện Karaoke đồng bộ từng từ**, **vẽ truyện tranh đa trang có khóa nhân vật & checkpoint nối Chap**, cùng **Trung tâm hướng dẫn Lumina Guide** hoạt động ngay cả khi AI tắt.

---

## 👥 Thành viên Nhóm & Phân công Công việc

| STT | Họ và Tên | Vai trò | Email GitHub | Phần việc phụ trách chính |
| :---: | :--- | :--- | :--- | :--- |
| 1 | **Lê Trọng Khang** | **Nhóm trưởng** | `trongkhang07112019@gmail.com` | Kiến trúc 4 tầng, CSDL SQL Server & Prisma ORM (27 mô hình), Backend API & Hàng đợi sản xuất Chap nền, NextAuth RBAC, Bảo mật (SSRF/Rate-limit), Launcher & Triển khai |
| 2 | **Trần Quốc Huy** | Thành viên | `tranquochuy0714@gmail.com` | Microservice AI Python (`:8001` OCR/LaMa/TTS), Điều phối GPU Single-Flight & Background Services (`SlidingPrefetch`, `MangaTranslation`), Bộ kiểm thử tự động (`374` Vitest + `18` Python), QA E2E & Đo hiệu năng thực tế |
| 3 | **Phạm Minh Thư** | Thành viên | `loveyouru62228@gmail.com` | Giao diện Frontend (Next.js / React 19 / Tailwind CSS v4), Trình đọc & Audio Karaoke Mobile 390px, Studio Cơ bản/Nâng cao, Phòng Biên tập Canvas, Trung tâm Lumina Guide, Hướng dẫn tương tác & Trợ lý có căn cứ |

---

## 🏗️ Kiến trúc 4 Dịch vụ Cục bộ & Công nghệ Sử dụng

### 1. Fullstack Web (`Next.js 16.5.1` — Cổng `:3000`)
- **Framework:** Next.js 16.5.1 (App Router, `next build --webpack`, **74 route**), React 19.2.4, TypeScript 5.
- **UI & Styling:** Tailwind CSS v4, Lucide Icons, `motion/react` (`motion` v12), hỗ trợ **Light/Dark Mode** không chớp trắng, tương thích màn hình hẹp `360px/390px` và `prefers-reduced-motion`.
- **Xác thực & Bảo mật:** NextAuth.js v4 (Credentials + RBAC), `bcrypt`, chống SSRF (`url-security.ts`), Sliding Window Rate Limiter (`rate-limit.ts`), In-Flight Deduplication (`manga-inflight.ts`).

### 2. Cơ sở dữ liệu & ORM (`SQL Server` — Cổng `:1433`)
- **Database:** Microsoft SQL Server (TCP/IP port `1433`), **27 mô hình nghiệp vụ** trong `prisma/schema.prisma` (truyện chữ, truyện tranh, từ điển nhân vật `StoryGlossary`, dự án Studio, nhân vật khóa, Chap/Trang truyện tranh, hàng đợi checkpoint `StudioRenderJob`).
- **ORM:** Prisma 5.22 (`prisma/seed.js` khởi tạo dữ liệu mẫu và tài khoản thử nghiệm).

### 3. AI Microservice (`Python 3.12 + FastAPI` — Cổng `:8001`)
- **Phát hiện bóng thoại & chữ:** Dual-ONNX CUDA 12 (`Comic Text Detector` + `RT-DETR-v2` FP32 + Adaptive 2-Slice HD).
- **Tẩy chữ giữ nguyên tranh:** Adaptive Oval-Aware Inpainting + `LaMa-Manga Dynamic ONNX` (tự xả VRAM khi nhàn rỗi).
- **Dịch thuật ngữ cảnh đa ngôn ngữ:** Hybrid AI Router 3 tầng (`Ollama lumina-story:4b` cục bộ → `Gemini Multi-Key Round-Robin` → `Groq Cloud` fallback), hỗ trợ 11 ngôn ngữ kèm `StoryGlossary` và tự giữ bản gốc cho trang lỗi.
- **Audio đọc truyện Karaoke:** `Kokoro-Vietnamese 24kHz ONNX` (chạy nội bộ) + Multi-Tier Failover (`Piper ONNX` → `Edge-TTS` → `Google TTS`) + chuẩn hóa phát âm tiếng Việt.

### 4. Động cơ Vẽ Truyện Tranh GPU & Local LLM (`:8002` & `:11434`)
- **Local Comic Renderer (`:8002`):** `Animagine XL 4.0` + `Hyper-SD` + `IP-Adapter Plus SDXL` + `Dual-CLIP` + `ONNX Face Refine` — nạp lười `0 MiB` VRAM khi chờ, khóa **Single-Flight GPU Mutex** (1 tác vụ/lần), sàn độ phân giải SDXL `>= 0,52 MP`, nghỉ nhiệt `1,5 s` và **Thermal Guard (`>= 82°C` nghỉ về `<= 76°C`)**.
- **Ollama Local LLM (`:11434` qua GPU Relay `:18093`):** Mô hình `lumina-story:4b` hỗ trợ dịch thuật, biên kịch Beat Sheet và tự xả VRAM trước khi bật động cơ vẽ GPU.

---

## ✨ Các Chức năng Chính

1. **Lumina Creative Studio (`/create`, `/my-works`, `/studio`, `/showcase`):**
   - **Chế độ Cơ bản (4 bước) & Nâng cao:** Dùng chung một nguồn dữ liệu; luồng Cơ bản ẩn thuật ngữ kỹ thuật, dự toán rõ số khung/thời gian/nơi lưu; quay về từ Nâng cao không tự mất giá trị Seed/chất lượng đã chọn.
   - **3 Phong cách & Sản xuất Chap dài:** Hỗ trợ **Webtoon** (cuộn dọc thoáng), **Manga** (nhiều khung nhịp nhanh) và **Comic**; lập dàn ý **Beat Sheet**, chạy hàng đợi nền có **checkpoint nguyên tử từng trang**, **tạm dừng / tiếp tục** và **nối thêm trang (`+1/+3/+5`)** không vẽ lại trang cũ.
   - **Đúc & Khóa Nhân Vật (`Character Forge`):** Khóa khuôn mặt và trang phục bằng ảnh tham chiếu (`IP-Adapter`).
   - **Phòng Biên tập Canvas (`/studio`):** Chỉnh sửa trực tiếp bóng thoại, cỡ chữ, hoàn tác (Undo), so sánh Trước/Sau và xuất bản an toàn (chặn xuất bản Chap rỗng `HTTP 422`).
2. **Đọc, Dịch AI & Nghe Audio Karaoke (`/read/[novelId]/[chapterId]`, `/translate`):**
   - Tùy chỉnh phông chữ, cỡ chữ, màu nền, tự đồng bộ vị trí đọc giữa thiết bị/xoay màn hình.
   - Dịch văn bản & dịch truyện tranh trực tiếp trên khung tranh (11 ngôn ngữ), cửa sổ trượt prefetch thích ứng theo tốc độ đọc & RAM trống (`SlidingPrefetchManager`).
   - Nghe Audio Karaoke tô sáng theo từng từ, bấm vào từ để tua nhanh, giữ vị trí khi chuyển chương.
3. **Trung tâm Lumina Guide & Trợ giúp tại chỗ (`/guide`, `/guide/[slug]`):**
   - **10 nhóm bài hướng dẫn thực hành** kèm ảnh minh họa sạch, tìm kiếm tiếng Việt có/không dấu & từ đồng nghĩa (`chap/chương`, `khung/panel`, `vẽ tiếp/nối trang`), hoạt động 100% cả khi AI tắt.
   - **Trợ giúp tại chỗ (`HelpHint`)** mở bài đầy đủ trong tab mới không làm mất bản nháp; **5 lộ trình tương tác lần đầu (`GuideTour`)** có fallback hướng dẫn chữ cho màn hình nhỏ; **Trợ lý hướng dẫn có căn cứ (`GuideAssistant`)** tra cứu cục bộ `0 GPU`, không bịa nút, kiểm tra phân quyền.
4. **Hệ thống Quản trị (`/admin`):**
   - Quản lý truyện, chương, người dùng, theo dõi hàng đợi dịch Manga (`manga-jobs`), ẩn/khôi phục tác phẩm và công cụ quét/nhập nguồn có bảo vệ SSRF.

---

## 📊 Kết quả Kiểm thử & Đo đạc Thực tế (Mốc V40)

Toàn bộ kết quả dưới đây được đo trực tiếp trên máy **Windows · RTX 4060 Laptop 8GB VRAM · 16GB RAM** (chi tiết trong `docs/qa/v40/`):

- **Biên dịch & Kiểm thử tự động:** `npx tsc --noEmit` = **0 lỗi** · `ESLint` = **0 lỗi** (`81` cảnh báo tối ưu không ảnh hưởng runtime) · **`374/374` Vitest PASS** (`57/57` tệp) · **`18/18` Python unit test OK** · Production Build (`next build --webpack`) = **`74/74` route**.
- **Kiểm thử trình duyệt Chromium thật (3 vai trò Tác giả / Độc giả / Quản trị):** Đủ kịch bản nối Chap 3 phong cách (`15 → 20 → 30 → 33` trang, 133 số trang nguyên tử 0 trùng), tạm dừng/khôi phục checkpoint, tìm kiếm tiếng Việt, `prefers-reduced-motion`, màn hình `1366px` & `390px/360px` (`0` PageError, `0` HTTP 5xx).
- **Sản xuất thực tế 33 trang Webtoon trên GPU thật (*Chuyến tàu lúc 0 giờ 17* — G14):** 2 nhân vật khóa (`An`, `Minh`) + Chap 1 (15 trang) + Chap 2 (15 trang nền + nối `+3` trang có `PAUSED`/`RESUME` sau trang 31) = **35 khung SDXL thật**, đỉnh VRAM **`6.438 MiB / 8.188 MiB`** (0 rò rỉ), đỉnh nhiệt **`78°C`**, **`0` retry / `0` OOM**, bảo toàn 100% ID & ảnh 30 trang đầu.
- **Diễn tập chuyển đổi & quay lui (`v39-release.mjs`):** Chuyển bản dựng **`697 ms`** / Quay lui **`695 ms`**, toàn vẹn dữ liệu SQL Server.
- **Ghi chú trung thực:** Mục đánh giá tính dễ dùng thực tế với 5 người dùng mới (`G11.5`) hiện chưa có phiên đo người thật và được ghi nhận tách biệt với E2E tự động.

---

## 📁 Cấu trúc Thư mục Mã nguồn

```text
.
├── src/
│   ├── app/                  # Next.js App Router (74 Pages & API Routes: /create, /studio, /guide, /my-works, /read, /admin...)
│   ├── components/           # UI dùng chung (Header, AudioPlayer, studio/*, guide/*, translate/*)
│   ├── views/                # Màn hình chính (HomeView, CreateHubView, MyWorksView, ChapterReadView, MangaStudioView...)
│   ├── lib/                  # Lõi nghiệp vụ (studio/*, guide/*, auth, prisma, gemini, rate-limit, url-security...)
│   ├── services/             # Dịch vụ nền (SlidingPrefetchManager, MangaTranslationService, CrawlJobManager...)
│   ├── hooks/                # Custom hooks (useCanvasHistory, useCastSelection, usePlaybackController, useReadingProgressSync)
│   └── __tests__/            # 57 tệp kiểm thử Vitest (374 ca kiểm thử)
├── ai-service/               # Python FastAPI AI Microservice (cổng :8001 — OCR, LaMa, Translation, Kokoro-VI TTS)
├── docs/                     # Kế hoạch V38–V40 & hồ sơ bằng chứng kiểm thử (docs/qa/v40/)
├── prisma/                   # Prisma Schema (27 mô hình) & seed.js
├── public/guide/v40/         # 10 ảnh minh họa hướng dẫn sạch cho Lumina Guide
├── scripts/                  # Bộ script QA E2E (scripts/qa/), bảo trì & điều khiển Windows (scripts/windows/)
├── launchers/                # Trình khởi chạy & giám sát dịch vụ nền
├── start_production.bat      # Khởi động đồng bộ toàn hệ thống + mở bảng trạng thái
├── status_production.bat     # Xem trực tiếp trạng thái 7 thành phần & nhiệt độ/VRAM GPU
├── stop_production.bat       # Tắt sạch toàn bộ dịch vụ & giải phóng VRAM về 0%
└── setup_cloudflare_tunnel.bat # Mở truy cập Internet qua Cloudflare Tunnel
```

---

## 🚀 Hướng dẫn Cài đặt & Chạy Chương trình

### Yêu cầu môi trường
- **Node.js** `>= 20.x` và **npm**
- **Python 3.12** (khuyến nghị GPU NVIDIA CUDA 12 cho AI Service & Comic Renderer; vẫn chạy được chế độ đọc/quản lý/Guide khi tắt AI)
- **Microsoft SQL Server** (bật TCP/IP cổng `1433`)

### Bước 1: Clone kho mã nguồn & cài đặt thư viện Web
```bash
git clone https://github.com/trongkhang205/DACN_LUMINASTUDIO-.git
cd DACN_LUMINASTUDIO-
npm install
```

### Bước 2: Cấu hình biến môi trường (`.env`)
```bash
copy .env.example .env
```
Điền chuỗi kết nối SQL Server (`DATABASE_URL`), khóa bí mật (`NEXTAUTH_SECRET`, `AI_SERVICE_SECRET`) và khóa API (`GEMINI_API_KEYS` / `GROQ_API_KEYS` nếu dùng tầng Cloud dự phòng).

### Bước 3: Khởi tạo Cơ sở dữ liệu & Dữ liệu mẫu
```bash
npx prisma generate
npx prisma db push
SEED_ADMIN_PASSWORD=<mat_khau_manh> SEED_USER_PASSWORD=<mat_khau_manh> node prisma/seed.js
```
*(Không lưu mật khẩu môi trường chạy thật trong tài liệu công khai.)*

### Bước 4: Cài đặt Python AI Microservice (`ai-service/`)
```bash
cd ai-service
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
cd ..
```
*(Trọng số `.onnx` dung lượng lớn trong `ai-service/models/` không lưu trên GitHub — chạy các script cài đặt model trong `ai-service/` trước khi chạy lần đầu.)*

### Bước 5: Chạy & Quản lý Hệ thống
- **Chạy bản Production đầy đủ (1 nút):**
  ```bash
  npm run build
  start_production.bat
  ```
- **Xem bảng trạng thái toàn hệ thống & GPU:** chạy `status_production.bat`
- **Tắt sạch toàn bộ dịch vụ & giải phóng VRAM:** chạy `stop_production.bat`
- **Chế độ Development:** chạy `scripts\windows\run_ai_service.bat` ở Terminal 1 và `npm run dev` ở Terminal 2.

Mở trình duyệt tại **http://localhost:3000** (hoặc **http://localhost:3000/guide** để xem Trung tâm Hướng dẫn Lumina Guide).
