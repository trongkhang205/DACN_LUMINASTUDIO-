# AGENTS.md — Quy Tắc Bắt Buộc Cho Codex / AI Coding Agents (LuminaNovel & Lumina Creative Studio)

> Bản đồng bộ của `d:\ĐỒ ÁN CHUYÊN NGÀNH\AGENTS.md` đặt ngay trong thư mục ứng dụng `LuminaNovel1_src` để Codex tự động đọc dù bạn mở thư mục gốc hay thư mục `LuminaNovel1_src`.

## 1. Kiến Trúc & Mốc Xuất Phát V37 (Đã Khóa Cứng)
- **App Next.js (`:3000`):** `d:\ĐỒ ÁN CHUYÊN NGÀNH\Sản Phẩm\LuminaNovel1_src` (Next 16.5.1, React 19, Tailwind v4, Prisma 5.22 + SQL Server `:1433`)
- **AI Service (`:8001`):** `ai-service\` (`.\ai-service\venv\Scripts\python.exe`)
- **GPU Comic Renderer (`:8002`):** `D:\MyLocalAIGateway\comic_renderer\{server.py, face_detector.py}` (`D:\MyLocalAIGateway\venv_comic\Scripts\python.exe`)
- **Ollama Local (`:11434`):** `lumina-story:4b` (`D:\MyLocalAIGateway\models\ollama`)
- **Phần cứng:** Windows, RTX 4060 Laptop **8GB VRAM**, **16GB RAM**.
- **Mốc kiểm chứng V37:** `tsc = 0`, `23/23` Vitest (`132/132 PASS`), `py_compile = 0`, `npm run build = 0`, E2E Chromium thật `9/9 PASS`.

## 2. 2 Tác Phẩm Demo Vĩnh Viễn Trong SQL Server (TUYỆT ĐỐI KHÔNG XÓA / HỎNG)
- `Phá Vây Hủy Diệt (Breakout Protocol)` — ID: `348ce9d3-e705-4555-ae68-16de7b09b625`
- `Thanh Vân Tử Lôi Kiếm (Demo V30)` — ID: `77913623-5454-4f11-a7e6-a581d3ba68a6`

## 3. Kế Hoạch Đang Thực Thi
- **Code V38:** `docs/KE_HOACH_V38_CHUAN_HOA_SAN_XUAT_CHAP_VA_TOI_UU_GPU.md` (Chặng 1: Gói 1–3 → Chặng 2: Gói 4–6)
- **Huấn luyện AI V4 & LoRA:** `docs/KE_HOACH_TRAIN_LUMINA_V4_VA_LORA.md`

## 4. Quy Tắc Cứng Không Được Vi Phạm
1. Làm tuần tự từng Gói `[ ]`, chạy đủ cổng kiểm chứng (`npx tsc --noEmit`, `npx vitest run`, `py_compile`, `npm run build`, E2E thật) và cập nhật `[x]` + số liệu đo vào tệp kế hoạch.
2. RTX 4060 8GB: không hạ SDXL dưới `0.52 MP` (cấm `512×512`), chỉ cache text `prompt_embeds` trên CPU-RAM (cấm cache IP-Adapter masks), giữ Single-Flight GPU Mutex = 1 job, tắt sạch tiến trình QA trả GPU về `0% / 0 MiB VRAM`.
3. Giữ bảng màu Light/Dark `#E91E8C` / `#0B0D17`, giữ `@layer base` trong `globals.css`, dùng `"motion/react"` (không dùng `"framer-motion"`), không phá hủy dữ liệu SQL Server.
4. Khi trao đổi với người dùng: luôn **phân tích sâu** nguyên nhân gốc và kết quả đo thực tế.

## 5. Quy Tắc Tự Động Nạp & Sử Dụng Skills (Always-On Auto-Routing)
Hệ thống đã cài **134 Global Skills** (`C:\Users\Admin\.codex\skills\`), **8 Project Skills** (`.agents\skills\`) và **36 Custom Agents** (`C:\Users\Admin\.codex\agents\`).

**BẮT BUỘC** trước khi làm việc, Codex tự động chọn và đọc đúng **1–3 skill khớp nhất** theo bảng dưới *(không nạp hàng loạt tránh tốn ngữ cảnh)*:
- **Lập kế hoạch / Thiết kế API:** `brainstorming`, `writing-plans`, `api-and-interface-design`
- **Triển khai từng Gói V38 (`Gói 1→6`):** `executing-plans`, `incremental-implementation`, `code-review-and-quality`
- **Chạy chuỗi nhiều gói dài tự động:** `codex-agent-loop-orchestrator`
- **Điều tra & sửa lỗi (Build/Runtime/GPU):** `systematic-debugging`
- **Viết test chống hồi quy:** `test-driven-development`
- **Tối ưu GPU `:8002`, VRAM, hiệu năng:** `performance-optimization`
- **Giao diện UI/UX, Light/Dark, A11y:** `frontend-ui-engineering`, `a11y-audit`
- **Bảo mật API, Auth, SSRF:** `security-best-practices`
- **Kiểm thử E2E trình duyệt & ảnh chụp:** `webapp-testing`, `playwright`, `screenshot`
- **BẮT BUỘC trước khi báo xong bất kỳ Gói nào:** `verification-before-completion`, `iterate-until-verified`

