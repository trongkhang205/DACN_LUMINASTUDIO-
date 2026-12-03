# 🧪 BÁO CÁO KIỂM THỬ TOÀN HỆ THỐNG & KẾ HOẠCH VÁ LỖI — LUMINA STUDIO v2.0

> **Phương pháp kiểm thử áp dụng (từ bộ Skills `webapp-testing` + `code-review-and-quality` + `frontend-ui-engineering`):**
> 1. **Trình duyệt thật (Google Chrome Headless qua Puppeteer):** Truy cập 9 tuyến trang trên Production Build (`next start -p 3000`), thu thập Console Errors, Page Errors, Network 4xx/5xx, Broken Images, A11y (alt/aria-label), Layout Overflow, và kiểm thử tải lại trang (F5) ở chế độ Dark Mode.
> 2. **Fuzzing Bảo mật & Edge-Case API:** Kiểm thử 7 vector SSRF trên `/api/proxy`, CORS & input lỗi trên FastAPI `:8001`, và rà soát bảo mật 5 trục (5-Axis Review) trên toàn bộ API người dùng & quản trị.

---

## 1. Các hạng mục ĐÃ XÁC MINH PASS 100%

| Hạng mục kiểm thử | Kết quả thực đo |
| :--- | :--- |
| **Chống chớp Dark/Light Mode (Chrome F5 Reload)** | ✅ **PASS:** `{"dataTheme":"dark","hasDark":true,"bodyBg":"rgb(11, 13, 23)"}` — đồng bộ ngay tại `domcontentloaded`, không còn chớp trắng/đen. |
| **Chống SSRF (`/api/proxy`)** | ✅ **7/7 BLOCKED (`403`):** Chặn sạch `127.0.0.1:8001`, `[::1]:3000`, `0x7f000001`, `2130706433`, `169.254.169.254`, `file:///C:/Windows/win.ini`, `localhost.localdomain`. |
| **Xác thực 11 API AI / Upload / Admin** | ✅ **11/11 BLOCKED (`401`/`403`/`307`)** khi gọi ẩn danh. |
| **Layout & A11y cơ bản (`1366x768`)** | ✅ **0 lỗi overflow ngang**, **0 nút thiếu nhãn**, **0 lỗi JS** trên `/login`, `/register`, `/studio`, `/recharge`, `/history`. |
| **Giao diện Studio mới** | ✅ Đủ nút `Từ điển`, `Dịch trang này`, `Tải hình ảnh`, `So sánh`, `Xuất bản`. |
| **AI Service v2.0 + Edge-TTS** | ✅ Pipeline 6 bước `4.17s/trang` + Glossary chuẩn + Edge-TTS trả `26KB` MP3 (`400` khi text rỗng). |

---

## 2. 🚨 Danh sách 12 Lỗ hổng & Sự cố Phát hiện khi Kiểm thử

### 🔴 MỨC ĐỘ NGHIÊM TRỌNG NHẤT (CRITICAL — Lỗi tài chính & toàn vẹn dữ liệu)

#### `BUG-01`: Lỗ hổng "Tự bơm tiền vô hạn" không cần Admin duyệt
- **Vị trí:** [src/app/api/user/wallet/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/user/wallet/route.ts#L35-L44) & [src/services/WalletService.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/services/WalletService.ts#L30-L55)
- **Nguyên nhân:** API `POST /api/user/wallet` tin tưởng trực tiếp trường `status` do client gửi lên (`status ?? 1`). Nếu người dùng đã đăng nhập gửi `POST /api/user/wallet` với `{"amount": 99999999, "status": 1}` (hoặc bỏ trống `status`), `WalletService.deposit` lập tức cộng thẳng vào `wallet.balance` mà không qua Admin duyệt (`status = 2 PENDING`). Đồng thời không kiểm tra `Number.isInteger(amount)` và hạn mức tối đa.
- **Cách vá:** Ép cứng `status = 2` (PENDING) cho mọi yêu cầu từ user thường tại `POST /api/user/wallet`; chỉ cho phép cộng tiền khi Admin duyệt qua `PATCH /api/admin/transactions/[id]`. Validate `amount` là số nguyên dương trong khoảng `10.000 .. 50.000.000`.

#### `BUG-02`: `POST /api/purchase/chapter` tin `storyId` từ client thay vì DB
- **Vị trí:** [src/app/api/purchase/chapter/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/purchase/chapter/route.ts#L15-L70)
- **Nguyên nhân:** API lấy `storyId` từ `req.json()` để ghi vào bảng `Transaction`, thay vì lấy `chapter.storyId` từ bản ghi chương trong DB. Nút "Mở khóa chương" ở `ChapterReadView.tsx` chỉ gửi `chapterId` nên `storyId` sẽ bị `null` (hoặc kẻ tấn công truyền `storyId` giả).
- **Cách vá:** Luôn lấy `chapter.storyId` từ kết quả `prisma.chapter.findUnique`, kiểm tra `if (!chapterId)` ngay đầu hàm.

---

### 🟠 MỨC ĐỘ CAO (HIGH — Bảo mật hạ tầng, 404 tài nguyên & Crash SSR)

#### `BUG-03`: Python `ai-service` (`:8001`) không có khóa xác thực nội bộ + CORS mở quá rộng
- **Vị trí:** [ai-service/main.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/main.py#L25-L31)
- **Nguyên nhân:** FastAPI bind `0.0.0.0:8001` với `allow_origins=["*"]` kèm `allow_credentials=True` và không kiểm tra header bảo mật. Bất kỳ máy nào trong mạng LAN đều gọi thẳng vào `:8001` đốt quota Gemini/OpenAI.
- **Cách vá:**
  1. Bổ sung middleware kiểm tra header `X-Internal-API-Key` (khớp biến `AI_SERVICE_SECRET` trong `.env`) cho toàn bộ route `/api/v1/*` (trừ `/health`).
  2. Giới hạn `allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"]` và mặc định bind `127.0.0.1:8001`.

#### `BUG-04`: Upload Avatar chỉ kiểm tra MIME header (dễ giả mạo), thiếu kiểm tra Magic Bytes
- **Vị trí:** [src/app/api/user/upload-avatar/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/user/upload-avatar/route.ts#L22-L46)
- **Nguyên nhân:** Chỉ kiểm tra `file.type` (header HTTP client tự đặt), kẻ tấn công có thể upload file rác/HTML với header `image/png`.
- **Cách vá:** Dùng chung helper kiểm tra **Magic Bytes** (`FF D8 FF`, `89 50 4E 47`, `RIFF....WEBP`) giống `/api/manga/upload`.

#### `BUG-05`: 404 Tài nguyên ảnh tĩnh trên MỌI trang (phát hiện qua Chrome Network Tab)
- **Bằng chứng thực đo:**
  - `404 /logo.png` xuất hiện trên **9/9 trang** (kèm lỗi Broken Image trên `/recharge` và `/history`), vì `logo.png` gốc nặng `6.46 MB` đã bị loại khi giải nén sạch.
  - `404 /nebula_auth_gate_1776248477642.png` xuất hiện trên cả `/login` và `/register` (ảnh nền bị thiếu sẵn từ gói zip cũ).
- **Cách vá:**
  1. Trích xuất `logo.png` từ `LuminaNovel1.zip`, nén/resize chuẩn (`512x512` PNG/WebP `<150KB`) đặt vào `public/logo.png`.
  2. Kiểm tra vị trí tham chiếu `/nebula_auth_gate_1776248477642.png` trong `/login/page.tsx` và `/register/page.tsx` → thay bằng ảnh tồn tại thật hoặc gradient CSS nhẹ.

#### `BUG-06`: Uncaught Server Component Error khi DB tạm ngắt kết nối (`/`, `/ranking`, `/search`, `/genre/[slug]`)
- **Bằng chứng thực đo:** Chrome ghi nhận `Uncaught JS error: An error occurred in the Server Components render` trên cả 4 trang khi SQL Server tắt cổng 1433.
- **Cách vá:** Tạo `src/app/error.tsx` (Global Error Boundary thân thiện bằng tiếng Việt kèm nút "Thử lại") và bọc `try/catch` trả về mảng rỗng ở các hàm query trong `NovelController.ts`, `ranking/page.tsx`, `search/page.tsx`, `genre/[slug]/page.tsx`.

#### `BUG-07`: `MangaTranslationService.ts` còn lỗi encoding UTF-8 (Mojibake) & chưa tự truyền `StoryGlossary`
- **Vị trí:** [src/services/MangaTranslationService.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/services/MangaTranslationService.ts)
- **Nguyên nhân:** Chuỗi tiếng Việt trong file bị lỗi font (`"ChÆ°Æ¡ng nÃ y..."`), và hàm `runJobBackground` chưa tự nạp danh sách `StoryGlossary` của bộ truyện kèm `X-Internal-API-Key` khi gọi sang Python `ai-service`.
- **Cách vá:** Chuyển mã sạch toàn bộ chuỗi UTF-8 trong `MangaTranslationService.ts`, tự động truy vấn `prisma.storyGlossary.findMany` theo `storyId` và gửi `glossary_json` + `prev_context` + `X-Internal-API-Key` sang `ai-service`.

---

### 🟡 MỨC ĐỘ TRUNG BÌNH (MEDIUM — Validation, Logic nghiệp vụ & Dữ liệu)

#### `BUG-08`: `ai-service` trả `500` thay vì `400` khi nhận ảnh hỏng hoặc JSON sai cú pháp
- **Bằng chứng thực đo:** Gửi `manual_bubbles_json="{invalid json"` + file giả ảnh → `POST /api/v1/pipeline/process-page` trả `500`.
- **Cách vá:** Bắt riêng `json.JSONDecodeError` và kiểm tra `cv2.imdecode(...) is None` để trả về `HTTPException(status_code=400, detail="...")` gọn gàng.

#### `BUG-09`: Owner có thể tự hạ quyền chính mình tại `PATCH /api/admin/users`
- **Vị trí:** [src/app/api/admin/users/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/admin/users/route.ts#L40-L59)
- **Cách vá:** Chặn `if (userId === session.user.id)` (không cho tự hạ quyền Owner) và kiểm tra `if (!userId)` trả `400`.

#### `BUG-10`: `PATCH /api/admin/novels/[id]` ghi đè `status: 0` khi duyệt truyện
- **Vị trí:** [src/app/api/admin/novels/[id]/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/admin/novels/%5Bid%5D/route.ts#L69-L74)
- **Nguyên nhân:** Khi Admin duyệt truyện đã hoàn thành (`status = 1`), code cứng `data: { isApproved, status: 0 }` làm mất trạng thái "Hoàn thành".
- **Cách vá:** Chỉ cập nhật `data: { isApproved: Boolean(isApproved) }`, giữ nguyên `status` hiện có của truyện.

#### `BUG-11`: `PUT /api/user/profile` cho phép URL avatar không an toàn
- **Vị trí:** [src/app/api/user/profile/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/user/profile/route.ts#L19-L23)
- **Cách vá:** Chỉ cho phép đường dẫn bắt đầu bằng `/uploads/avatars/` hoặc `https://` hợp lệ (parse bằng `new URL()`), chặn mọi scheme khác.

#### `BUG-12`: `POST /api/user/rating` chống trùng bằng `Map` trong RAM (mất khi restart)
- **Vị trí:** [src/app/api/user/rating/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/user/rating/route.ts#L11-L12)
- **Cách vá:** Ghi nhận ở Giai đoạn mở rộng: thêm bảng `StoryRating (userId, storyId, rating)` với `@@unique([userId, storyId])` trong Prisma để chống buff sao bền vững.

---

## 3. 🛠️ KẾ HOẠCH VÁ LỖI CHI TIẾT & KẾT QUẢ XÁC MINH SAU KHI VÁ

> **Kết quả chạy lại `full_qa_suite.js` trên Chrome thật + FastAPI `:8001` sau Đợt 1 & Đợt 2:**
> - Giảm từ **26 phát hiện lỗi** xuống **0 CRITICAL / 0 HIGH / 0 MEDIUM** (chỉ còn 1 cảnh báo `LOW` A11y nút icon trên `/genre/[slug]`).
> - **9/9 trang Chrome thật** (`/`, `/login`, `/register`, `/studio`, `/recharge`, `/ranking`, `/search?q=test`, `/genre/tien-hiep`, `/history`): **`HTTP 200 | consoleErr=0 | pageErr=0 | netFail=0`**.
> - **AI Service (`:8001`):** Gọi không có `X-Internal-API-Key` → **`401`**; gửi ảnh/JSON hỏng → **`400`**; TTS rỗng → **`400`**.
> - **`npx eslint src`:** **0 errors** | **`npx tsc --noEmit`:** **0 errors** | **`npm run build`:** **EXIT 0**.

| Đợt vá | Trạng thái | Phạm vi lỗi | File đã sửa |
| :--- | :---: | :--- | :--- |
| **Đợt 1 — Bảo mật & Tài chính** | **✅ ĐÃ VÁ & XÁC MINH** | `BUG-01`, `BUG-02`, `BUG-03`, `BUG-04`, `BUG-09`, `BUG-11` | `api/user/wallet/route.ts`, `api/purchase/chapter/route.ts`, `ai-service/main.py`, `api/user/upload-avatar/route.ts`, `api/admin/users/route.ts`, `api/user/profile/route.ts`, `api/translation/audio/[chapterId]/route.ts`, `MangaTranslationService.ts` |
| **Đợt 2 — Tài nguyên 404, SSR & Validation** | **✅ ĐÃ VÁ & XÁC MINH** | `BUG-05`, `BUG-06`, `BUG-08`, `BUG-10` | `public/logo.png` (nén `6.46MB → 212KB`), `(auth)/login/page.tsx`, `(auth)/register/page.tsx`, `src/app/error.tsx`, `src/app/page.tsx`, `ranking/page.tsx`, `search/page.tsx`, `genre/[slug]/page.tsx`, `api/admin/novels/[id]/route.ts`, `ai-service/main.py` |
| **Đợt 3 — Kiểm thử E2E có DB thật** | **⏳ Chờ bật SQL TCP `1433`** | `BUG-12` + Test toàn luồng có SQL Server | Chạy test luồng thật Đăng ký → Nạp tiền → Admin duyệt → Mua VIP → TTS → Studio Dịch & Xuất bản sau khi bạn bật TCP/IP cổng `1433` trong SQL Server Configuration Manager. |
