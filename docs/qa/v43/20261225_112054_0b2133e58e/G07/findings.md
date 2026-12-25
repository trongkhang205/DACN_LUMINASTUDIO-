# G07 Findings — Kiểm toán Tranh Chấp Tài Nguyên, Trải Nghiệm & Phục Hồi

- **Run ID:** `20261225_112054_0b2133e58e`
- **Kiểm tra thực tế trên `backups/service/gpu-7b9c2626.jsonl` (`v43-g07.test.ts`):** `maxActive <= 1`, `overlaps = []` (`0` chồng lấn GPU giữa các tiến trình được quản lý qua `gpu_gate.py`).

## P1-G07-01 — Tranh chấp VRAM giữa Ollama (`local_first`) và SDXL Renderer khi vừa vẽ vừa dịch
- **Mức độ:** `P1`
- **Bằng chứng thực tế:** Log `ollama-7b9c2626.out` ghi nhận lượt dịch vọt lên **`18.74s`** khi phải chờ xả SDXL; ảnh chụp terminal giám sát lúc 15:14 cho thấy cảnh báo `ollama.pending dang ton tai!` khi Ollama bị treo giữa quá trình nạp VRAM.
- **Hướng sửa (G16):** Hoàn thiện điều phối ưu tiên (tác vụ đọc/audio sắp cạn được ưu tiên tại ranh giới an toàn, tăng ưu tiên theo thời gian chờ chống bỏ đói job nền), ghi nhận rõ timeout/giải phóng `ollama.pending` an toàn, và tách tác vụ dịch nhẹ sang Cloud khi GPU đang bận vẽ (khi không bật `AI_LOCAL_ONLY`).

## P2-G07-02 — Dung lượng disk cache cần tách rõ cache tái tạo được vs tài sản tác giả
- **Bằng chứng đo thực tế ở G00:** `public/uploads` = `1.21 GB` (`7.380` file gốc/ảnh dựng), `public/audio/cache` = `1.11 GB` (`1.624` file cache tái tạo được).
- **Hướng sửa (G16):** Phân tách ranh giới dọn cache an toàn (chỉ cho phép dọn `public/audio/cache`, tuyệt đối cấm tự dọn `public/uploads`).
