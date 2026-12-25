# Hồ sơ nghiệm thu G14 · P0 · Tạo truyện thật sau G13 — *Chuyến tàu lúc 0 giờ 17*

- **Thời gian:** 24/12/2026
- **Bản dựng QA cô lập:** `web-WG6fjy` (`Build 3G4w-rspMNHFSRq7nNmSu`)
- **Cơ sở dữ liệu QA cô lập:** `LuminaV39_QA_20261224_110512_7a2ef187da` (riêng tư `isPublic: false`, KHÔNG thay thế 2 bộ Demo, KHÔNG công khai)
- **Động cơ vẽ thật:** `Animagine XL 4.0` + `IP-Adapter Plus SDXL` (`:8002`, Hyper-SD `draft`, `640×832 = 0,532 MP >= 0,52 MP`, nghỉ nhiệt `1,5 s` giữa mỗi khung) trên **RTX 4060 Laptop 8GB VRAM / 16GB RAM**

## 1. Thông tin định danh dự án & nhân vật khóa

| Thực thể | ID trong QA SQL Server | Ghi chú / Ảnh tham chiếu |
|---|---|---|
| **Dự án** (*Chuyến tàu lúc 0 giờ 17*) | `817374c0-1f13-4e81-a0aa-8a0b5030c7c0` | Kiểu `webtoon`, `isPublic: false`, 2 Chap, 33 trang |
| **Nhân vật khóa — An** | `f30e344a-b974-40c1-bb16-0b765680d862` | Thợ sửa đồng hồ áo vàng, từ trang 7 băng khăn đỏ tay trái · `export/ref_an.jpg` |
| **Nhân vật khóa — Minh** | `ac82c7d7-3b86-411a-bc78-eaa0f127c8f3` | Em trai áo khoác xanh, máy ghi âm bạc · `export/ref_minh.jpg` |
| **Chap 1** (*Tấm vé không có ga đến*) | `d6a132be-9e13-4c6f-a01b-85ea7f9cce50` | 15 trang (`page_01.jpg` → `page_15.jpg`) |
| **Chap 2** (*Mười bảy phút để trở về*) | `48d09a37-94e4-404d-9b02-e55c371cd06f` | 15 trang nền (`page_16.jpg` → `page_30.jpg`) + nối `+3` trang (`page_31.jpg` → `page_33.jpg`) |
| **Tác vụ nối +3 trang (có tạm dừng/tiếp tục)** | `9b50563d-0eac-4b2c-9baa-aec6e431b970` | Tạm dừng (`PAUSED`) sau trang 31, lưu checkpoint, chạy tiếp trang 32–33 → `COMPLETED` |

## 2. Số liệu đo thực tế trên phần cứng RTX 4060 Laptop

| Hạng mục | Số liệu thực đo |
|---|---|
| Tổng số trang / khung SDXL thật | **33 trang** Webtoon (`33` khung trang + `2` ảnh chân dung khóa nhân vật = **35 khung SDXL thật**) |
| Thời gian Chap 1 (15 trang) | `144,96 giây` (~2 phút 25 giây; trang 1 warm-up `22,1 s`, trang 2–15 ổn định `6,8–7,2 s/trang`) |
| Thời gian Chap 2 phần nền (15 trang) | `129,47 giây` (~2 phút 09 giây; ổn định `6,8–7,3 s/trang`) |
| Thời gian nối `+3` trang (gồm tạm dừng/tiếp tục sau trang 31) | `28,46 giây` (`trang 31`: `6,9 s` → `PAUSED` → `trang 32`: `6,8 s`, `trang 33`: `8,2 s`) |
| Bảo toàn 30 trang trước khi nối | **100%** — toàn bộ 30 `id` và `composedImageUrl` giữ nguyên tuyệt đối |
| Đỉnh VRAM GPU | `6.438 MiB / 8.188 MiB` (ổn định phẳng `6.423 MiB` suốt 33 trang, **0 rò rỉ VRAM**) |
| Đỉnh nhiệt độ GPU | **`78°C`** (giữ dưới ngưỡng `82°C` nhờ nghỉ nhiệt `1,5 s`, **0 lần giật/treo**) |
| Đỉnh RAM hệ thống | `12.654 MiB / 16 GB` |
| Số lần thử lại / lỗi OOM | `0` lần thử lại, `0` OOM |
| GPU sau khi dọn tiến trình QA & nhả `:8002` | `56°C / 1% / 144 MiB / 8.188 MiB` |

## 3. Kiểm tra đọc liền 2 Chap, tính nhất quán & sửa bóng thoại

1. **Đọc trên Chromium thật (`1366px` & `390px`):**
   - Desktop (`reader_desktop_1366.png`): `33/33` ảnh tải trọn vẹn, `0` ảnh vỡ, `0 px` tràn ngang.
   - Mobile (`reader_mobile_390.png`): `0 px` tràn ngang, bóng thoại chữ tiếng Việt có dấu đọc rõ.
2. **Kiểm tra mạch truyện & đạo cụ:**
   - **Thời gian:** Đồng hồ ga đứng lúc `0 giờ 17` (Trang 1, 8, 20) và chỉ nhích sang `0 giờ 18` sau khi phanh tàu & vé đồng nóng chảy (Trang 32).
   - **Đạo cụ & vết thương:** Vé đồng của mẹ mở phòng tín hiệu (Trang 4–5) → nối mạch điện (Trang 22–23) → nóng chảy (Trang 29, 32); An bị xước tay trái ở Trang 6, băng khăn đỏ ở Trang 7 và giữ xuyên suốt đến cảnh đoàn tụ Trang 33; Minh đeo máy ghi âm bạc xuyên suốt các cảnh trên tàu và cảnh đoàn tụ.
   - **Xưng hô & logic vòng lặp:** Nhất quán chị–em (*An* / *Minh*); câu cảnh báo của giọng An tương lai cuối Chap 1 (Trang 15) khớp nguyên nhân phá vòng lặp 17 phút ở Chap 2 (Trang 24–25).
3. **Bằng chứng sửa bóng thoại Canvas trên Trang 15:**
   - Trước sửa (`page15_before_canvas_edit.jpg`): *"Nghe chị nói đây An — tuyệt đối không được kéo cần chuyển ray!"*
   - Sau sửa (`page15_after_canvas_edit.jpg` & cập nhật `panelsJson` + `composedImageUrl`): *"An ơi, nghe kỹ đây — tuyệt đối KHÔNG được kéo cần chuyển ray!"*
4. **Lỗi / giới hạn ghi nhận trung thực:**
   - Chế độ `draft` (`640×832`, 4 bước Hyper-SD) cho tốc độ ổn định ~7s/trang và giữ nhiệt `<= 78°C`, nhưng một số chi tiết nhỏ ở cảnh toàn (như chữ số trên mặt đồng hồ hoặc 2 người ôm nhau ở Trang 33) vẫn mang đặc trưng vẽ nhanh; tác giả có thể bấm nâng nét (`Ultra`) riêng từng trang cao trào khi muốn xuất bản.

## 4. Đường dẫn đọc & bản xuất riêng

- **Bản xuất đầy đủ có thứ tự (33 trang + 2 ảnh khóa nhân vật):** [export/index.html](export/index.html)
- **Tóm tắt JSON máy đọc:** [g14-summary.json](g14-summary.json)
- **Kiểm chứng 2 bộ Demo vĩnh viễn:** SHA-256 trước và sau G14 khớp 100% (`demosUnchanged: true`).
