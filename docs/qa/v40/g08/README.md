# V40 G08 · Giảm thời gian chờ mà giữ chất lượng

Ngày 24/12/2026 · QA `20261224_110512_7a2ef187da` · RTX 4060 Laptop 8 GB VRAM, 16 GB RAM · Bản kiểm chứng `web-sxzbRd` (`Build d38vf3MBow63b9i99V2lM`).

## 1. Đo tách từng công đoạn (G08.1)

- **Truy vấn danh sách chương cho cửa sổ tải trước (`g08-query-1798121718862.json`, truyện 900 chương, 3 vòng × 30 lượt đảo thứ tự):**
  - Đọc toàn bộ 900 chương rồi cắt mảng: `p50` = `19,8 / 22,7 / 26,6 ms`, `p95` = `39,4 / 79,2 / 47,6 ms`.
  - Dùng `cursor: { id: currentChapterId }, take: size + 1` (khớp 100% đầu ra): `p50` = `5,8 / 6,5 / 7,2 ms` (**nhanh hơn ~3,5×**, vượt rõ dao động giữa các vòng), `p95` = `33,5 / 21,9 / 27,1 ms`.
- **Chuỗi GPU thật + đọc đồng thời (`backups/20261224_110512_7a2ef187da/gpu-OkEnxK/frames.json` & `gpu.jsonl`, Animagine XL 4.0 Draft `640×832`, seed `39205`, không khóa mặt):**
  - Khung đầu (nạp model lạnh): renderer `15,873 s`, HTTP `33,833 s`, lưu JPG `33,836 s`.
  - Khung lặp lại (model nóng): renderer `9,920 s`, HTTP `10,394 s`, lưu JPG `10,395 s`.
  - Khung chạy song song với tải đọc 1/5/10 luồng: renderer `4,739 s`, HTTP `5,223 s`, lưu JPG `5,224 s`.
  - Đọc đồng thời (3 vòng × 30 yêu cầu `/api/health`, `/showcase`, `/ranking`): `1` luồng `p50 14,9 ms / p95 91,6 ms`; `5` luồng `p50 66,2 ms / p95 171,4 ms`; `10` luồng `p50 119,3 ms / p95 210,8 ms`; `0/270` lỗi.
  - Đỉnh VRAM `6.817 MiB`, nhiệt độ `49–76°C`, chờ khóa `wait_ms` tách bạch trong `gpu.jsonl` (`0 / 15 / 15 / 0 / 5.032 / 9.453 ms`), `0` chạy chồng GPU.
- **Đo riêng kịch bản, dịch, render, ghép và ghi đĩa (`gpu-eN32yA/pairs.jsonl`):**
  - Viết kịch bản (`lumina-story:4b`, `num_predict=128`): `4,613 s` (trong đó `loadMs = 2,751 s`).
  - Dịch ngắn cục bộ (`ollama:lumina-story:4b`): `3,042 s`.
  - Ghép Sharp (`composeMs`): `80,7–185,9 ms`; ghi tệp đĩa (`writeMs`): `1,0–1,7 ms`.

## 2. Kết quả thử nghiệm từng thay đổi độc lập — Giữ hay Loại

| Thử nghiệm | Dữ liệu đối chứng | Quyết định | Lý do |
|---|---|---|---|
| **SQL cursor `take: size+1` trong `SlidingPrefetchManager`** | `p50` `19,8–26,6 ms → 5,8–7,2 ms` (30×3 vòng, 900 chương) | **Giữ** | Cải thiện ~3,5× vượt xa dao động, đầu ra khớp từng phần tử |
| **Cửa sổ tải trước thích ứng `readingWindow(speed, freeMiB, busy)`** | `ChapterReadView.tsx` + `SlidingPrefetchManager.ts` + `v40-g08.test.ts` | **Giữ** | Giảm về `0` khi đảo chiều cuộn, RAM trống `< 1024 MiB` hoặc GPU bận; giảm còn `1` khi RAM `< 2048 MiB` hoặc đọc chậm |
| **Mốc tiến độ thật + khoảng ETA (`renderRange`)** | `chapter-worker.ts` (`Chờ GPU` / `Đang nạp dữ liệu khung` / `Đang vẽ khung i/N` / `Đã ghép trang · Đang lưu`), chỉ hiện khoảng giây khi có `≥ 3` mẫu cùng cấu hình | **Giữ** | Tách biệt rõ khung đã vẽ với trang đã ghép/lưu, không đếm lại khi mở tab, không mở đọc trước khi commit SQL |
| **Điều phối lại thứ tự `gpu_gate.py` (`v40-g08-replay.mjs`)** | Replay `gpu-OkEnxK/gpu.jsonl`: FIFO `3` lần chuyển model vs thử nghiệm `3` lần chuyển model; kiểm tra 41 tác vụ tổng hợp chứng minh chống đói `< 22` | **Loại (giữ FIFO đơn giản)** | Trên tải thực tế của 1 máy không giảm số lần chuyển model; giữ khóa đơn luồng đơn giản tránh tăng rủi ro deadlock |
| **Chuẩn bị CPU song song khi GPU đang vẽ (`gpu-eN32yA/pairs.jsonl`)** | 3 cặp đảo thứ tự: cặp 1 `5,414 s` (song song) vs `5,167 s` (tuần tự); cặp 2 `4,949 s` vs `4,938 s`; `composeMs` chỉ `81–186 ms` nằm gọn trong dao động GPU (`±250 ms`), RAM trống thực tế có lúc xuống `395 MiB` | **Loại** | Không chứng minh được lợi ích vượt sai số trên phần cứng 16 GB RAM; tránh làm tăng áp lực RAM |
| **Giảm thời gian nghỉ giữa khung từ `1,5 s → 1,0 s` (`gpu-WiLxv2/thermal.jsonl`)** | 23 khung SDXL liên tục (> 3 phút, 113 mẫu nhiệt): nhiệt tăng `54°C → 82°C`, đỉnh VRAM `7.156 MiB`, RAM trống thấp nhất `395 MiB` | **Loại (giữ nguyên `1,5 s` + thermal guard `82°C → 76°C`)** | Laptop chạm đúng ngưỡng `82°C` ngay ở mức nghỉ `1,5 s`; giữ nguyên bảo vệ nhiệt theo yêu cầu G08.5 |

## 3. Cổng kiểm chứng (`web-sxzbRd`, `Build d38vf3MBow63b9i99V2lM`)

- `npx.cmd tsc --noEmit` = `0`
- `npm.cmd run lint` = `0` (`81` cảnh báo — không tăng)
- `npx.cmd vitest run` = **`344/344` PASS** (`50` tệp, gồm `src/__tests__/v40-g08.test.ts`)
- Python `py_compile` (`21` tệp `ai-service` + `gpu_host.py` + `comic_renderer`) = `0`; Python `unittest` = **`7/7` PASS**
- `npm.cmd run build` (`web-sxzbRd`) = `0`
- Chromium `v39-acceptance.mjs` (Author + Reader + Admin) = `0` PageError, `0` HTTP 5xx
- Demo vĩnh viễn: giữ nguyên vẹn ở cả `LuminaNovel` và `LuminaV39_QA_20261224_110512_7a2ef187da`.
- **Quay lui:** có thể chuyển về bản build `web-epcOND` (trước G08) hoặc đặt `windowSize` cố định mà không cần thay đổi schema SQL.
