# Tài liệu Phát hành, Dựng máy sạch & Diễn tập Quay lui — LuminaNovel V39

> Tài liệu tách bạch hoàn toàn **buổi diễn tập QA** (đã hoàn tất trên bản sao `LuminaV39_QA_20261223_112235_40fcc0fbcd`) với **quyết định phát hành thật** (chờ chủ dự án phê duyệt trước khi áp dụng migration lên SQL Server nguồn).

## 1. Đối chiếu phiên bản môi trường thực tế (`10.1`)

| Thành phần | Phiên bản thực tế đã kiểm chứng | Ghi chú |
|---|---|---|
| Node.js / npm | `v26.13.1` / `11.20.0` | Next.js `16.5.1` (Webpack), React `19`, Prisma `5.22.0` |
| SQL Server | `:1433` (Database `LuminaNovel`, QA `LuminaV39_QA_*`) | Bảo toàn nguyên vẹn 2 bộ Demo vĩnh viễn |
| Python AI (`:8001`) | `Python 3.12.10` (`ai-service\venv`) | 21 tệp `.py`, 4/4 unit test cục bộ PASS (`0,778 s`) |
| Python Renderer (`:8002`) | `Python 3.12.10` (`D:\MyLocalAIGateway\venv_comic`) | `D:\MyLocalAIGateway\comic_renderer\{server.py, face_detector.py}` + `scripts\windows\gpu_host.py` |
| Ollama (`:11434`) | `lumina-story:4b` (mặc định), `D:\MyLocalAIGateway\models\ollama` | Giữ mặc định, không train lại trong V39 |
| Phần cứng đích | Windows, RTX 4060 Laptop 8 GB VRAM, 16 GB RAM | Single-Flight GPU Mutex + Thermal Guard `82°C` |

### Ngoại lệ `pip check` đã ghi nhận trung thực (không cài chồng để che cảnh báo)
Chạy `.\ai-service\venv\Scripts\python.exe -m pip check` trả exit `1` với 3 cảnh báo metadata:
- `kokoro-onnx 0.6.1 requires onnxruntime, which is not installed.`
- `piper-tts 1.8.0 requires onnxruntime, which is not installed.`
- `rapidocr-onnxruntime 1.4.4 requires onnxruntime, which is not installed.`
- **Nguyên nhân:** Môi trường dùng `onnxruntime-gpu` thay cho `onnxruntime` CPU để tăng tốc CUDA; import & suy luận thực tế hoạt động bình thường. Khi dựng môi trường sạch CPU/DirectML mới dùng `onnxruntime` chuẩn, môi trường CUDA dùng `onnxruntime-gpu` (không cài song song cả hai).

## 2. Thứ tự triển khai khi chủ dự án quyết định phát hành thật (`10.2`)

1. **Sao lưu toàn bộ trước khi chạm DB nguồn:**
   - Chạy `scripts/windows/backup_db.bat` (gọi `lumina_backup.py`: tạo `COPY_ONLY` BAK có checksum + ZIP `public/uploads` cùng 1 mã).
2. **Áp dụng 2 tệp migration idempotent theo đúng thứ tự (chỉ khi đã dừng ghi và có bản sao lưu đã kiểm chứng):**
   - `scripts/migrations/v39-content-revisions.sql` (Gói 04: `CrawlChapterCommit` + phiên bản nội dung/từ điển)
   - `scripts/migrations/v39-reading-progress.sql` (Gói 08: 4 cột tiến độ đọc/nghe trên `ReadingHistory`)
3. **Dựng bản build sạch ở thư mục riêng (KHÔNG ghi đè `.next` của web đang mở):**
   - `npm.cmd ci` → `npx.cmd prisma generate` → `npx.cmd tsc --noEmit` → `npm.cmd run lint` → `npx.cmd vitest run` → `npm.cmd run build`.
4. **Chuyển phiên bản qua launcher (`scripts/windows/lumina.ps1`):**
   - Dừng sạch web/worker cũ, chuyển sang bản build mới, kiểm tra `GET /api/health` (`capabilities.read === true`).
5. **Quy trình quay lui an toàn:**
   - Cả 2 migration V39 đều mang tính **bổ sung cột có giá trị mặc định** (tương thích ngược). Nếu cần quay lui, chỉ cần bật lại bản build trước trên cùng DB mà **không khôi phục đè SQL thật** để tránh mất dữ liệu phát sinh sau phát hành.

## 3. Kết quả diễn tập chuyển bản & quay lui (`10.3–10.4` · `scripts/qa/v39-release.mjs`)

- **Chuyển bản mới (`cutover-next`):** `web-hKJPMg` (`BUILD_ID = MuQlgtwYWszUeX73lCvwq`) — sẵn sàng sau **`828 ms`**, `/api/health` HTTP `200` (`capabilities.read = true`), `/` HTTP `200`.
- **Quay lui bản trước (`rollback-prev`):** `web-CnCc0V` (`BUILD_ID = WRaoOgtxgnU-jm8Hzlabn`) trên cùng DB QA đã có đủ migration G04 + G08 — sẵn sàng sau **`806 ms`**, `/api/health` HTTP `200`, `/` HTTP `200`.
- **Đối chiếu 2 bộ Demo vĩnh viễn sau diễn tập:** `demosIntact = true` (SHA-256 trên cả SQL Server nguồn và QA hoàn toàn không đổi).
- **Trạng thái cổng QA & GPU sau dọn:** cổng `3098`, `8099`, `18092` đã đóng sạch; `nvidia-smi` còn `334 MiB / 27%` (chỉ tiến trình desktop/trình duyệt của người dùng, 0 tiến trình QA).
