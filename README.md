# 🌟 Lumina Studio (LuminaNovel) — Nền tảng Đọc, Dịch AI Truyện Chữ/Truyện Tranh & Audio Karaoke Đa Ngôn Ngữ

Đồ án Chuyên ngành xây dựng hệ thống đọc truyện chữ (Light Novel / Web Novel) và truyện tranh (Manga / Manhwa / Manhua) tích hợp **AI dịch thuật bản địa hóa trực tiếp trên khung tranh (RTX 4060 CUDA ONNX + Gemini Vision Multi-Key)**, **Lumina Manga Studio chỉnh sửa/xuất bản**, **Audio đọc truyện đồng bộ Karaoke theo từng từ (Kokoro-VI 24kHz ONNX + Multi-Tier TTS)** và **hệ thống quản trị nội dung**.

---

## 👥 Thành viên Nhóm & Phân công Công việc

| STT | Họ và Tên | Vai trò | Email GitHub | Phần việc phụ trách chính |
| :---: | :--- | :--- | :--- | :--- |
| 1 | **Lê Trọng Khang** | **Nhóm trưởng** | `trongkhang07112019@gmail.com` | Kiến trúc hệ thống, CSDL SQL Server & Prisma ORM, Backend API, NextAuth RBAC, Bảo mật (SSRF/Rate-limit), Triển khai hệ thống |
| 2 | **Trần Quốc Huy** | Thành viên | `tranquochuy0714@gmail.com` | Giao diện Frontend (Next.js / React 19 / Tailwind CSS), Trình đọc Truyện chữ & Truyện tranh (Light/Dark Mode), Lumina Manga Studio UI, Trang Quản trị Admin |
| 3 | **Phạm Minh Thư** | Thành viên | `loveyouru62228@gmail.com` | Microservice AI Python (FastAPI), Pipeline nhận diện/xóa chữ/dịch truyện tranh đa ngôn ngữ (CTD + RT-DETR + LaMa + Gemini Vision), Hệ thống Audio Karaoke TTS, Kiểm thử & Tài liệu |

---

## 🌐 Triển khai Online & Tài khoản Thử nghiệm

- **Đường dẫn truy cập Online:** `https://luminatruyen.click` *(triển khai qua Cloudflare Tunnel kết nối máy chủ chạy trực tiếp Next.js Production + SQL Server 2025 + AI Service GPU)*
- **Tài khoản đăng nhập thử nghiệm (tạo sẵn bằng `node prisma/seed.js`):**

| Vai trò | Email đăng nhập | Mật khẩu | Quyền hạn kiểm tra |
| :--- | :--- | :--- | :--- |
| **Quản trị viên (Admin)** | `admin@luminatruyen.click` | `LuminaAdmin@2026` | Toàn quyền truy cập `/admin`, quản lý truyện/người dùng, Lumina Studio `/studio`, duyệt & cào truyện, xuất bản bản dịch |
| **Độc giả (Reader)** | `reader@luminatruyen.click` | `LuminaUser@2026` | Đọc truyện chữ/tranh miễn phí 100%, Tự động dịch đa ngôn ngữ, nghe Audio Karaoke, bình luận, đánh giá, lưu tủ sách & lịch sử |

---

## 🛠️ Công nghệ Sử dụng

### 1. Frontend & Fullstack Web (`Next.js 16`)
- **Framework:** Next.js 16.2.2 (App Router, Webpack Production Build), React 19, TypeScript 5.
- **UI & Styling:** Tailwind CSS 4, Lucide Icons, Framer Motion, hỗ trợ **Light/Dark Mode** không chớp trắng khi tải trang.
- **Xác thực & Bảo mật:** NextAuth.js (Credentials + RBAC), `bcrypt`, chống SSRF (`url-security.ts`), Sliding Window Rate Limiter (`rate-limit.ts`), In-Flight Request Deduplication (`manga-inflight.ts`).

### 2. Cơ sở dữ liệu & ORM
- **Database:** Microsoft SQL Server 2025 (TCP/IP port `1433`, 17 bảng nghiệp vụ trong `database/` và `prisma/schema.prisma`).
- **ORM:** Prisma Client (`prisma/seed.js` tạo sẵn dữ liệu mẫu truyện chữ, truyện tranh, từ điển nhân vật Glossary và tài khoản thử nghiệm).

### 3. AI Microservice (`Python 3.12 + FastAPI`)
- **Phát hiện bóng thoại & chữ:** Dual-ONNX trên GPU CUDA 12 (`Comic Text Detector` + `RT-DETR-v2` FP32 + Adaptive 2-Slice HD cho ảnh dài ghép 2 trang).
- **Tẩy chữ giữ nguyên tranh:** Adaptive Oval-Aware Inpainting + `LaMa-Manga Dynamic ONNX` (RTX 4060 CUDA, mặt nạ bám nét chữ `Precision Stroke-Aware Mask`, tự xả VRAM sau 180s nhàn rỗi).
- **Dịch thuật ngữ cảnh đa ngôn ngữ:** Google Gemini Vision Multi-Key Round-Robin (10+ bể `(key, model)` độc lập, Structured JSON Schema, Series Glossary, hỗ trợ 11 ngôn ngữ: Việt, Nhật, Hàn, Trung, Anh, Thái, Pháp, Đức, Tây Ban Nha, Nga, Indonesia).
- **Audio đọc truyện Karaoke:** `Kokoro-Vietnamese 24kHz ONNX` (6 giọng Việt chạy nội bộ độ trễ thấp) + Multi-Tier Failover (`Piper ONNX` → `Edge-TTS WordBoundary` → `Google TTS`) + Disk Cache NDJSON.

---

## ✨ Các Chức năng Chính

1. **Đọc Truyện Chữ (Light Novel / Web Novel):**
   - Tùy chỉnh phông chữ, cỡ chữ, chiều rộng trang, màu nền đọc (Sáng / Kem / Tối), lưu vị trí đọc tự động.
   - **Dịch đa ngôn ngữ & AI Ngữ cảnh** theo từ điển nhân vật (`StoryGlossary`).
   - **Nghe Audio Karaoke:** Tự đồng bộ tô sáng theo từng từ (Word-level highlight), bấm vào bất kỳ từ nào để tua tới đúng giây đó, tự động chuyển chương kế tiếp.
2. **Đọc & Dịch Truyện Tranh AI Trực tiếp (Manga / Webtoon V14.2):**
   - Quét, xóa chữ cũ và chèn bản dịch trực tiếp vào khung tranh theo 11 ngôn ngữ.
   - **Luồng tiên phong 2 trang đầu** (~2–3s hiển thị ngay) kết hợp 5 luồng nền song song + dịch đón đầu chương kế tiếp.
   - **Cache 2 tầng theo chương (`_chapters/<chapterId>.json`):** F5 hoặc quay lại chương đã dịch tự động nạp tức thì `< 0.1s` theo ngôn ngữ riêng từng người đọc, kèm thanh chọn nhanh **`Sẵn sàng (0s)`** cho tất cả ngôn ngữ đã dịch song song.
   - **Trợ lý AI Đọc truyện (`ReaderAICompanion`):** Tóm tắt nhanh chương, giải thích tình tiết/nhân vật.
3. **Lumina Manga Studio (`/studio/[chapterId]`):**
   - Cho phép dịch giả chỉnh sửa lại từng bóng thoại, quản lý **Từ điển nhân vật (`StoryGlossary`)**, **So sánh Trước/Sau** bằng thanh trượt, và **Xuất bản** bản dịch chính thức cho độc giả.
4. **Hệ thống Quản trị (`/admin`):**
   - Quản lý truyện, chương, người dùng, theo dõi tiến trình dịch Manga (`manga-jobs`), công cụ quét/nhập nguồn truyện có bảo vệ SSRF.

---

## 📁 Cấu trúc Thư mục Mã nguồn

```text
.
├── src/
│   ├── app/                  # Next.js App Router (Pages & API Routes)
│   │   ├── api/              # REST API (auth, assistant, translate, manga, admin, user)
│   │   ├── admin/            # Giao diện Quản trị viên & Cào đa truyện
│   │   ├── translate/        # Lumina Translate & Phòng luyện phát âm AI
│   │   ├── read/             # Trang đọc truyện chữ & truyện tranh (SSR)
│   │   └── studio/           # Lumina Manga Studio
│   ├── components/           # Component dùng chung (Header, MobileBottomNav, AudioPlayer, GlobalAIChatbot...)
│   ├── views/                # Giao diện các màn hình chính (Home, ChapterReadView, TranslateView, MangaStudioView...)
│   ├── lib/                  # Tiện ích cốt lõi (auth, prisma, gemini, rate-limit, url-security, story-ai-enricher...)
│   ├── services/             # Lớp nghiệp vụ (CrawlJobManager, MangaTranslationService, PuppeteerService...)
│   └── controllers/          # Bộ điều khiển truy vấn truyện/chương
├── ai-service/               # Python FastAPI AI Microservice (port 8001)
│   ├── main.py               # API Gateway nội bộ (bảo vệ bằng X-Internal-API-Key)
│   ├── crawler_engine.py     # Động cơ cào HTTP/2 + Trafilatura + 4-Layer pHash Banner Filter + Playwright
│   ├── pipeline.py           # Luồng xử lý 1 trang & Contact-Sheet Batch
│   ├── manga_onnx_detector.py# Dual-ONNX Detector (Multi-Scale Overlap Tiling + WBF)
│   ├── inpainter.py          # Pole of Inaccessibility + 2px Alpha-Feathered LaMa Inpainter
│   ├── translator.py         # Multi-Key Gemini Vision Contact-Sheet Translator
│   ├── typesetter.py         # Bộ vẽ chữ đa ngôn ngữ chống lỗi font (Zero-Tofu)
│   ├── tts_engine.py         # Audio TTS đa tầng (Kokoro-VI / Piper / Edge-TTS)
│   └── key_router.py         # Bộ định tuyến xoay vòng chéo đa API Key & Cooldown
├── docs/                     # Tài liệu kỹ thuật hệ thống (TECHNICAL_DOCUMENTATION.md)
├── prisma/                   # Prisma Schema & Seed dữ liệu mẫu (seed.js)
├── database/                 # Các script SQL khởi tạo CSDL SQL Server
├── scripts/                  # Công cụ quản trị & bảo trì phân tầng
│   ├── db/                   # Script CLI quản trị DB (elevate, seed, seed-accounts, wipe-data)
│   ├── maintenance/          # Dọn dẹp cache tự động V16 (cleanup-cache.js)
│   └── windows/              # Script .bat phụ (backup_db, fix_admin, open_database, run, run_ai_service...)
├── .env.example              # File mẫu cấu hình biến môi trường
├── start_production.bat      # Khởi động đồng bộ Web (:3000) & AI Service (:8001)
└── setup_cloudflare_tunnel.bat # Triển khai tên miền Online qua Cloudflare Tunnel
```

---

## 🚀 Hướng dẫn Cài đặt & Chạy Chương trình

### Yêu cầu môi trường
- **Node.js** >= 20.x và **npm**
- **Python** 3.12 (khuyến nghị GPU NVIDIA có CUDA 12 cho AI Service; máy không có GPU vẫn chạy được ở chế độ CPU)
- **Microsoft SQL Server** (bật TCP/IP cổng `1433` trong SQL Server Configuration Manager)

### Bước 1: Clone kho mã nguồn & cài đặt thư viện Web
```bash
git clone https://github.com/trongkhang205/DACN_LUMINASTUDIO-.git
cd DACN_LUMINASTUDIO-
npm install
```

### Bước 2: Cấu hình biến môi trường (`.env`)
Sao chép file mẫu `.env.example` thành `.env` và điền thông tin kết nối SQL Server + API Key của bạn:
```bash
copy .env.example .env
```
Các biến quan trọng trong `.env`:
- `DATABASE_URL`: Chuỗi kết nối SQL Server (`LuminaNovel`).
- `NEXTAUTH_SECRET` & `AI_SERVICE_SECRET`: Chuỗi bí mật ngẫu nhiên (tối thiểu 32 ký tự).
- `GEMINI_API_KEYS`: Danh sách Gemini API Key (ngăn cách bởi dấu phẩy để xoay vòng chia tải).
- `AI_SERVICE_URL="http://127.0.0.1:8001"`

### Bước 3: Khởi tạo Cơ sở dữ liệu & Dữ liệu mẫu
```bash
# 1. Tạo bảng theo Prisma Schema (hoặc chạy các script SQL trong thư mục database/)
npx prisma generate
npx prisma db push

# 2. Nạp dữ liệu mẫu (tài khoản Admin/Reader, truyện chữ, truyện tranh & từ điển mẫu)
node prisma/seed.js
```

### Bước 4: Cài đặt Python AI Microservice (`ai-service/`)
```bash
cd ai-service
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
# Tùy chọn: nếu máy có GPU NVIDIA CUDA 12, cài thêm onnxruntime-gpu để tăng tốc 10x
cd ..
```
*(Ghi chú: Thư mục `ai-service/models/` chứa các trọng số `.onnx` dung lượng >100 MB không lưu trực tiếp trên GitHub — chạy các script `download_*.py` trong `ai-service/` để tự động tải model về máy trước khi chạy.)*

### Bước 5: Chạy Hệ thống
- **Chế độ Production (khuyến nghị — khởi động song song Web `:3000` & AI `:8001`):**
  ```bash
  npm run build
  start_production.bat
  ```
- **Chế độ Development:**
  ```bash
  # Terminal 1 — AI Service
  scripts\windows\run_ai_service.bat

  # Terminal 2 — Next.js Web
  npm run dev
  ```
Mở trình duyệt tại **http://localhost:3000** (hoặc chạy `setup_cloudflare_tunnel.bat` để mở truy cập Internet).
