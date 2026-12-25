# Số liệu kiểm thử & đối chứng LuminaNovel V39 (`docs/qa/v39/metrics.md`)

> Toàn bộ số liệu dưới đây là **kết quả đo thực tế** trên môi trường QA cô lập (`LuminaV39_QA_20261223_112235_40fcc0fbcd`, cổng `127.0.0.1:3098`, chế độ ngoại tuyến `v39-offline.cjs`), tách bạch giữa kiểm tra tự động và đánh giá thủ công.

## 1. Tổng hợp cổng kiểm chứng tự động (mốc Gói 09)

| Hạng mục | Lệnh chạy | Kết quả thực tế |
|---|---|---|
| TypeScript | `npx.cmd tsc --noEmit` | `0 lỗi` |
| ESLint | `npm.cmd run lint` | `0 lỗi, 88 cảnh báo` (giảm từ `3 lỗi, 94 cảnh báo`) |
| Vitest | `npx.cmd vitest run` | `34/34 tệp`, `240/240 PASS` |
| Python `py_compile` | `ai-service/*.py` + renderer + `gpu_host.py` | `21 + 2 + 1 = 0 lỗi` |
| Python Unit (nhẹ, không nạp model) | `python -m unittest discover -s ai-service/tests -p "test_*.py"` | `4/4 PASS` (`0,778 s`) |
| Acceptance 3 vai trò (Author / Reader / Admin) | `node scripts/qa/v39-acceptance.mjs ...` | `PASS`, `0 PageError`, `0 HTTP 5xx` nội bộ (`emptyPublishGuard=422`) |

## 2. Hiệu năng API Kho Tác Phẩm (`06.1` · `scripts/qa/v39-studio.mjs`, 20 mẫu sau làm nóng)

| Số tác phẩm | Legacy `/api/studio/projects` (bytes / p95) | Summary `?view=summary&page=1&pageSize=20` (bytes / p95) | Mức giảm dung lượng |
|---:|---|---|---:|
| 1 | `10.112 B` / `18,6 ms` (5 queries) | `514 B` / `24,3 ms` (5 queries) | **-94,9%** |
| 10 | `99.329 B` / `17,5 ms` (5 queries) | `3.847 B` / `34,6 ms` (5 queries) | **-96,1%** |
| 100 | `991.589 B` / `78,0 ms` (5 queries) | `7.561 B` / `55,3 ms` (5 queries, 20 mục) | **-99,2%** (`p95 -29,1%`) |

## 3. Đo tải người đọc đồng thời (`09.4` · `scripts/qa/v39-load.mjs`, GPU rảnh, 3 lượt × 30 reqs/tổ hợp)

| Người đọc đồng thời | Số lượt × req/lượt | `avgP50` | `avgP95` | Số lỗi | Dung lượng TB |
|---:|---:|---:|---:|---:|---:|
| 1 | 3 × 30 | `7,6 ms` | `45,0 ms` | `0` | `158.139 B` |
| 5 | 3 × 30 | `19,9 ms` | `75,0 ms` | `0` | `158.139 B` |
| 10 | 3 × 30 | `56,6 ms` | `113,8 ms` | `0` | `158.140 B` |

## 4. Đối chứng chất lượng mô hình & GPU (mốc Gói 03 & Gói 05)

- **SDXL Animagine XL 4.0 (Gói 03, 16/16 khung thật):** `17,58 giây/khung`, đỉnh VRAM `7.800 MiB`, nhiệt độ đỉnh `74°C` (dưới ngưỡng Thermal Guard `82°C`). Nhận xét thủ công: đúng ánh xạ nhân vật & không ghép nhầm avatar, một số động tác/đạo cụ nhỏ vẫn phụ thuộc năng lực mô hình gốc (chờ đánh giá riêng ở kế hoạch V4/LoRA).
- **Khóa GPU liên tiến trình (Gói 05, 6 lượt liên tiếp):** `0` chồng lấn giữa Renderer SDXL, Ollama `lumina-story:4b` và ONNX CUDA Manga OCR.
- **Lưu ý giới hạn mẫu:** Bộ đo tải 09.4 đo ở trạng thái GPU rảnh trên bản build QA `web-hKJPMg` (`Build MuQlgtwYWszUeX73lCvwq`); không suy diễn khả năng chịu tải vượt quá mức 10 luồng đồng thời đã đo.
