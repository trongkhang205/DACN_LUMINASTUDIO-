# Hồ sơ Thực nghiệm V42 — Nâng Chất Lượng Tranh, Đạo Diễn Cảnh & Bố Cục Đa Khung

- **Ngày thực hiện:** 25/12/2026
- **Thiết bị:** Windows · RTX 4060 Laptop 8GB VRAM · 16GB RAM · `Animagine XL 4.0 + IP-Adapter Plus SDXL + ONNX Face Refine` (`:8002`)
- **Kiểm tra đơn vị & biên dịch:** `tsc 0 lỗi`, `eslint 0 lỗi` (0 cảnh báo mới), `7/7` tệp test V42 (`10/10` PASS: `v42-g00` → `v42-g07`).

## 1. Các mô-đun cốt lõi V42 đã triển khai

- **G00 (`scripts/qa/v42-context.mjs`):** Chặn SQL nguồn, cổng production, `public/uploads`, cả 3 ID demo được bảo vệ (`348ce9d3...`, `77913623...`, `817374c0...`), alias QA cũ và thư mục build có sẵn. Lưu dấu kiểm 3 demo tại `docs/qa/v42/g00/manifest.json`.
- **G01–G02 (`scripts/qa/v42-render-trace.mjs`, `v42-compare.mjs`, `v42-scenes.json`):** Tách rõ `requested` vs `effective` (không suy diễn `steps`), tạo cặp đối chiếu AB/BA đổi đúng 1 biến.
- **G03 (`src/lib/studio/panel-direction.ts`, `v42-flags.ts`):** `planShot` tự loại bỏ hoàn toàn ảnh tham chiếu người (`ipAdapterScale = 0`, `no humans, nobody`) ở cảnh đồng hồ/tàu/cầu kể cả khi có nhân vật nói qua radio; giữ nguyên 2 chủ thể tiếp xúc ở cảnh ôm (`allowRegionalSplit = false`, bỏ `solo`).
- **G04 (`src/lib/studio/panel-rhythm.ts`, `page-plan.ts`):** `suggestRhythm` sinh nhịp đa khung (Webtoon `1/2/3/1/1`, Manga `2/4/5/1/2`, Cinematic `1`), ưu tiên khóa tác giả trước ngân sách, đồng bộ xác thực `planFits`.
- **G06–G07 (`src/lib/studio/panel-quality.ts`, `panel-review.ts`):** Cưỡng chế sàn SDXL `>= 520.000 px` sau căn bội số 64, chọn `fast` + Face Detailer chọn lọc cho cảnh người/2 người, kiểm định khung (`inspectPanel`) và duyệt sửa từng khung có chống ghi đè muộn (`409`) & lưu bản cũ hoàn tác (`applyPanelRevision`).

## 2. Kết quả đối chiếu 5 cảnh thật (G02) & Sản phẩm web thật V42

- **Bảng so sánh trực quan 5 cảnh G14 cũ vs V42 mới (cùng Seed):** [g02/compare.html](g02/compare.html)
- **Sản phẩm thật xem trực tiếp trên web:**
  - **Tên tác phẩm:** *Bến Đêm 00:17 — Bản V42 (Đa Khung & Đạo Diễn Cảnh)*
  - **Project ID:** `069c6237-49fe-4ffc-9f78-62f8489b195e`
  - **Link mở ngay trên web (sau khi bật `start_production.bat`):** `http://localhost:3000/showcase?work=069c6237-49fe-4ffc-9f78-62f8489b195e`
  - **Cấu trúc:** 8 trang Webtoon rộng **`1120px`**, nhịp đa khung **`1 / 2 / 3 / 2 / 1 / 2 / 3 / 1`** = **15 khung `Fast` + Face Detailer** (+ 2 ảnh khóa nhân vật An & Minh + 5 cảnh đối chiếu G02 = **22 khung SDXL thật**).
- **Thông số phần cứng thực đo (22 khung SDXL `Fast` + Face Detailer):**
  - Đỉnh VRAM: **`6.595 MiB / 8.188 MiB`** (ổn định phẳng `6.402 MiB` suốt 8 trang, 0 rò rỉ)
  - Đỉnh nhiệt độ GPU: **`64°C`** (rất mát nhờ nghỉ nhiệt `1,5 s`, cách xa ngưỡng `82°C`)
  - Đỉnh RAM: `12.352 MiB / 16 GB` · Số lần thử lại: **`0`** · OOM: **`0`**
  - GPU sau dọn: `52°C / 3% / 491 MiB / 8.188 MiB`
- **Toàn vẹn 3 bộ Demo được bảo vệ:** SHA-256 trước và sau khớp 100% (`all3DemosIntact: true`).

## 3. Nhận xét trực quan trung thực sau khi xem ảnh thật

- **Cải thiện rõ rệt nhất:**
  - `scene_08` (Đồng hồ ga `00:17`): Vẽ đúng đồng hồ cổ số La Mã dưới mưa, **0 lỗi biến thành mắt/mặt người**.
  - `scene_33` (Cảnh An & Minh ôm nhau): Hết hoàn toàn lỗi mờ mặt / nhập cơ thể như G14; nét mặt An, áo mưa vàng, khăn đỏ cổ tay và áo xanh của Minh tách bạch, sắc nét.
  - `page_02` (Trang ghép 2 ô `1120px`): Nét vẽ anime sắc, mắt nhân vật có chiều sâu, bóng thoại tiếng Việt rõ, dễ đọc.
- **Điểm cần tinh chỉnh tiếp ở vòng sau:**
  - Cảnh 2 người (`scene_33`) có prompt dài `86 > 77` CLIP tokens (log transformers cảnh báo cắt đuôi) nên khuôn mặt Minh bị sát mép phải — cần rút gọn prompt cảnh 2 người xuống `<= 70` token để cả 2 mặt nằm gọn trong khung.
  - Cảnh tàu dừng trước cầu gãy (`scene_31`) vẫn thiên về vệt tốc độ ánh sáng trừu tượng hơn là dáng đầu tàu ngang rõ nét — cần bổ sung tag bố cục ngang rõ ràng (`side view, steam locomotive train silhouette, broken bridge`).
