# 🔎 BÁO CÁO TỔNG RÀ SOÁT TOÀN DỰ ÁN VÒNG 4 & KẾ HOẠCH VÁ LỖI TRƯỚC KHI LÊN DOMAIN

> **Trạng thái Gỡ tính năng Nạp xu / VIP (Mức A):** ✅ **HOÀN TẤT 100% — 0 LỖI PHÁT SINH** (`eslint = 0`, `tsc = 0`, `next build = EXIT 0 (34/34 routes)`, 0 link chết `/recharge` hay `/admin/transactions`, 0 chữ sót `Linh thạch` / `VIP`, khách đọc miễn phí 100% mọi chương kể cả Chương 2 trước đây từng là VIP).
> **Nguyên tắc tuân thủ:** Các lỗi phát hiện thêm trong đợt tổng quét 27 màn hình thực tế dưới đây **CHỈ ĐƯỢC GHI NHẬN & LÊN KẾ HOẠCH VÁ**, chưa tự ý chỉnh sửa mã nguồn cho tới khi bạn duyệt.

---

## PHẦN A — KẾT QUẢ TỔNG RÀ SOÁT 27 MÀN HÌNH & BẢO MẬT TRÊN SQL SERVER SỐNG

| Hạng mục rà soát | Phạm vi kiểm chứng thực tế | Kết quả |
| :--- | :--- | :---: |
| **Gỡ hoàn toàn Xu / Nạp xu / VIP (Mức A)** | 7 file/route đã xóa, 6 file đã cập nhật, kiểm tra 27 trang Chrome + 5 route cũ (`404`/`307`) | ✅ **0 lỗi / 0 sót UI** |
| **Desktop & Mobile Responsive** | 14 trang Public/Reader (`1366px`) + 4 trang Mobile (`390px`) + 9 trang Admin/Studio (`1366px`) | ✅ **0 tràn ngang (`overflowX=false`), 0 lỗi JS (`pageErr=0`)** |
| **Dark / Light Mode Anti-Flash** | F5 reload tại `/studio` trên Chrome thật (`rgb(11, 13, 23)`) | ✅ **PASS** |
| **Auth / RBAC / SSRF / AI Auth** | 7/7 API Admin/AI chặn `401/403`, 4/4 SSRF chặn `403`, AI `:8001` chặn `401` | ✅ **100% PASS** |
| **UTF-8 Mojibake & FS Guard** | `deep_scan.js` toàn dự án | ✅ **0 Mojibake / 6/6 FS Guard** |
| **Ảnh bìa Production (`next start`)** | Render ảnh local `/uploads/...` qua `<Image>` trên `/`, `/search`, `/genre/*` | 🔴 **PHÁT HIỆN LỖI `V4-01` (`400 Bad Request`)** |
| **SEO Sitemap & Dead Code & A11y** | `sitemap.ts`, `deep_scan.js`, Chrome A11y scan 27 trang | 🟡 **PHÁT HIỆN 3 VẤN ĐỀ (`V4-02`, `V4-03`, `V4-04`)** |

---

## PHẦN B — DANH SÁCH 5 VẤN ĐỀ PHÁT HIỆN ĐƯỢC (CHƯA TỰ Ý SỬA)

| Mã | Mức độ | Vị trí (`file:line`) | Mô tả chính xác vấn đề & Tác hại thực tế |
| :--- | :---: | :--- | :--- |
| **`V4-01`** | 🔴 **HIGH** | [next.config.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/next.config.ts#L20-L26) | **Lỗi `400 Bad Request` làm vỡ ảnh bìa local trên Production:** `images.localPatterns` chỉ cho phép `/api/**` và `unoptimized` chỉ bật ở `development`. Khi chạy Production (`next start`), mọi ảnh bìa dưới `/uploads/...` (ảnh demo, ảnh upload từ Admin, ảnh Manga) qua `<Image>` trên `/`, `/search`, `/genre/...` bị chặn `400` → **hiển thị ảnh vỡ!** |
| **`V4-02`** | 🟡 **MEDIUM** | [src/app/sitemap.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/sitemap.ts#L7) | **Sitemap SEO còn trỏ cứng domain cũ `https://luminanovel.com`:** Chưa lấy từ `NEXTAUTH_URL` / `NEXT_PUBLIC_BASE_URL` nên khi lên `https://luminatruyen.click` sẽ xuất sai URL cho Google Search. |
| **`V4-03`** | 🟡 **MEDIUM** | [src/lib/ai-prompts.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/lib/ai-prompts.ts), [src/lib/google-ai.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/lib/google-ai.ts) | **2 tệp mã chết (Dead Code):** Không còn bất kỳ file nào trong dự án import, có thể gây nhiễu khi bảo trì hoặc nộp đồ án. |
| **`V4-04`** | 🟢 **LOW** | Trang `/`, `/novel/[id]`, `/admin/novels`, `/admin/users` | **Thiếu thuộc tính tiếp cận (A11y) khi có dữ liệu thật:** 2 nút icon trên `/`, 5 nút ngôi sao đánh giá trên `/novel/[id]`, 5 nút icon + 3 `<img>` thiếu `alt` trên `/admin/novels`, và 3 nút icon trên `/admin/users`. |
| **`V4-05`** | 🟠 **GATE 4–5** | [.env](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/.env) & Cloudflare Tunnel | **Các cổng chưa hoàn thành trước khi mở mạng:** Chưa xoay vòng `NEXTAUTH_SECRET` (64 ký tự) & API keys, chưa đổi `NEXTAUTH_URL="https://luminatruyen.click"`, và chưa chạy `cloudflared` nối domain + test 4G (Cổng 4 & 5). |

---

## PHẦN C — KẾ HOẠCH VÁ GỌN & HOÀN TẤT CỔNG 4–5 (CHỜ BẠN DUYỆT)

### Giai đoạn 1 — Vá dứt điểm 4 lỗi kỹ thuật (`V4-01` → `V4-04`)
1. **Vá `V4-01` ([next.config.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/next.config.ts)):**
   - Thêm `{ pathname: '/uploads/**' }` vào `images.localPatterns` và đặt `unoptimized: true` (tối ưu cho web tự host có nhiều nguồn ảnh local + ảnh cào ngoài, triệt tiêu 100% lỗi `400 /_next/image`).
2. **Vá `V4-02` ([src/app/sitemap.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/sitemap.ts)):**
   - Đổi `baseUrl` thành `process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://luminatruyen.click'`.
3. **Vá `V4-03`:** Xóa 2 tệp mã chết `src/lib/ai-prompts.ts` và `src/lib/google-ai.ts`.
4. **Vá `V4-04`:** Bổ sung đúng `aria-label` và `alt` cho các nút icon/ảnh trên `Home`/`BannerCarousel`, `NovelDetailView`, `/admin/novels`, `/admin/users` (giữ nguyên 100% giao diện & màu sắc).
5. **Tái kiểm chứng toàn bộ (`iterate-until-verified`):**
   - `eslint src` = **0 errors**, `tsc --noEmit` = **0 errors**, `next build --webpack` = **EXIT 0**.
   - Chạy lại `full_project_audit_v4.js` trên cả 27 màn hình Chrome thật → xác nhận **0 ảnh vỡ, 0 lỗi console, 0 lỗi A11y (`0 REAL FINDINGS`)**.

### Giai đoạn 2 — Hoàn tất Cổng 4 & Cổng 5 (Đưa lên `https://luminatruyen.click`)
1. **Cổng 4 (Cấu hình Production & Bảo mật):**
   - Tạo mới `NEXTAUTH_SECRET` 64 ký tự ngẫu nhiên.
   - Chuyển `NEXTAUTH_URL="https://luminatruyen.click"` và `NEXT_PUBLIC_BASE_URL="https://luminatruyen.click"` trong `.env`.
   - Bạn cập nhật API Keys mới (khuyến nghị thêm 2–3 key vào `GEMINI_API_KEYS`) & thêm Redirect URI `https://luminatruyen.click/api/auth/callback/google` trên Google Cloud Console.
2. **Cổng 5 (Cloudflare Tunnel & Test 4G):**
   - Cài `cloudflared`, tạo đường hầm chỉ trỏ duy nhất `https://luminatruyen.click` → `http://127.0.0.1:3000` (tuyệt đối khóa kín cổng `8001` và `1433`).
   - Bật Cloudflare SSL Full + Always Use HTTPS + Bot Fight Mode.
   - Mở test trực tiếp trên điện thoại 4G và chốt **Checkpoint #10 (Production Live)**.

---

## PHẦN D — KẾT QUẢ THỰC THI GIAI ĐOẠN 1 & CHUẨN BỊ CỔNG 4–5 (HOÀN TẤT 100% ✅)

| Hạng mục | Kết quả xác minh thực tế | Trạng thái |
| :--- | :--- | :---: |
| **`V4-01` Ảnh bìa Production (`next.config.ts`)** | Thêm `/uploads/**` + `unoptimized: true` → **0 lỗi `400 /_next/image`**, 0 ảnh vỡ | ✅ **PASS** |
| **`V4-02` Sitemap SEO (`src/app/sitemap.ts`)** | Lấy động từ `NEXT_PUBLIC_BASE_URL` / `NEXTAUTH_URL` / `https://luminatruyen.click` | ✅ **PASS** |
| **`V4-03` Dọn mã chết (`deep_scan.js`)** | Đã xóa `ai-prompts.ts`, `google-ai.ts` → **0 Dead Files, 0 Mojibake, 6/6 FS Guard** | ✅ **PASS** |
| **`V4-04` A11y (`BannerCarousel`, `NovelDetailView`, `AdminNovelListView`, `AdminUserView`)** | Đủ `aria-label` & `alt` trên 100% nút icon & ảnh | ✅ **PASS** |
| **Build & Lint** | `eslint src` = **0 errors**, `tsc` = **0 errors**, `next build --webpack` = **EXIT 0 (34/34 routes)** | ✅ **PASS** |
| **27-View Real Chrome + Live SQL Server Audit** | 14 Public/Reader + 4 Mobile `390px` + 9 Admin/Studio + 5 Removed Routes + 12 Security checks → **`TOTAL FINDINGS: 0`** | ✅ **PASS** |
| **Cổng 4–5 (Tunnel Readiness)** | Đã xoay vòng `NEXTAUTH_SECRET` (64 ký tự ngẫu nhiên) và tạo sẵn script 1-click [setup_cloudflare_tunnel.bat](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/setup_cloudflare_tunnel.bat) | ✅ **READY** |
