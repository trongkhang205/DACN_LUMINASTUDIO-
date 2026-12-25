# BÁO CÁO KIỂM TOÁN TOÀN DIỆN LUMINA V43 (G00 – G08)

- **Run ID:** `20261225_112054_0b2133e58e`
- **Git HEAD:** `7a42f192035e5b4218bea35675126e08dff6946a` (`434` tệp phạm vi, SHA-256 baseline `8183a6fd8451f8cf35f8ce38ccc2a98271657efa26b4a8931b533db0cd635b43`)
- **Phần cứng kiểm chứng:** Windows · RTX 4060 Laptop 8GB VRAM (`8.188 MiB`) · 16GB RAM · SQL Server `:1433` · DB QA cô lập `LuminaV43_QA_20261225_112054_0b2133e58e`
- **Toàn vẹn dữ liệu nguồn:** 100% bất biến (`combinedDigest = c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604`, `55/55` ảnh bảo vệ, `60` ID con được khóa).

---

## 1. Bảng Quyết Định Kỹ Thuật (Giữ Nguyên / Sửa / Thử Nghiệm / Hoãn)

| ID Lỗi | Mức độ | Luồng | Bằng chứng truy ngược | Quyết định | Gói sở hữu | Test khóa lỗi |
| :--- | :---: | :--- | :--- | :---: | :---: | :--- |
| `P0-G02-01` | **P0** | Scanner AI | `G02/audit-report.json`, `CrawlJobManager.ts:374-380` (báo `COMPLETED` & giữ `isApproved=true` khi thiếu 3/100 chương) | **SỬA NGAY** | **G10** | `v43-g10.test.ts` |
| `P0-G02-02` | **P0** | Scanner AI | `CrawlJobManager.ts:288-296,340-349` (ghi đè metadata biên tập sửa tay) | **SỬA NGAY** | **G10** | `v43-g10.test.ts` |
| `P0-G04-01` | **P0** | Dịch Manga/Studio | `translate-bubbles/route.ts:212-227` (chèn nguyên văn vào bóng thiếu & trả `success:true`) | **SỬA NGAY** | **G09 + G12** | `v43-g09.test.ts`, `v43-g12.test.ts` |
| `P0-G04-02` | **P0** | Studio Canvas | `MangaStudioView.tsx:997,1034` (dịch nối cầu từ `translatedText`, ép `COMPLETED`) | **SỬA NGAY** | **G12** | `v43-g12.test.ts` |
| `P1-G02-03` | **P1** | Scanner AI | `CrawlJobManager.ts:103` (job trong RAM mất khi restart ở mục 40/100) | **SỬA** | **G10** | `v43-g10.test.ts` |
| `P1-G02-04` | **P1** | Scanner AI | `chapter-content.ts:38-68` (khóa vị trí `idx+1` gây lệch 10.5/extra & 99 lượt tải thừa) | **SỬA** | **G10** | `v43-g10.test.ts` |
| `P1-G03-01` | **P1** | Dịch Tiểu thuyết | `translate/[chapterId]/route.ts:305-338` (thiếu bộ nhớ liên chương, alias, đổi quan hệ) | **SỬA** | **G11** | `v43-g11.test.ts` |
| `P1-G03-02` | **P1** | Cache bản dịch | `chapter-translation-cache.ts:67-86` (`provenance` RAM gây 0% cache hit sau restart) | **SỬA** | **G09 + G11** | `v43-g09.test.ts`, `v43-g11.test.ts` |
| `P1-G03-03` | **P1** | Dịch Tiểu thuyết | `translate/[chapterId]/route.ts:320-343` (thiếu `PARTIAL` theo đoạn & provider từng đoạn) | **SỬA** | **G09 + G11** | `v43-g11.test.ts` |
| `P1-G03-04` | **P1** | Chất lượng dịch | `translation-quality.ts` (chưa hậu kiểm tỷ lệ thuật ngữ khóa `StoryGlossary`) | **SỬA** | **G09 + G11** | `v43-g11.test.ts` |
| `P1-G03-05` | **P1** | Chất lượng dịch | `translation-quality.ts:15` (báo lỗi giả số Hán `四号站台 → Sân ga số 4`) | **SỬA** | **G09** | `v43-g09.test.ts` |
| `P1-G04-03` | **P1** | Studio Canvas | `MangaStudioView.tsx:1011-1035` (thiếu `editRevision` chống phản hồi muộn đè sửa tay) | **SỬA** | **G09 + G12** | `v43-g12.test.ts` |
| `P1-G05-01` | **P1** | Audio Reader | `audio-emotion.ts:322-324` (2 nam đối thoại bị lật sang `["male","female"]`, chứng minh ở `v43-g05.test.ts`) | **SỬA** | **G13** | `v43-g13.test.ts` |
| `P1-G05-02` | **P1** | Audio Reader | `translation/audio/[chapterId]/route.ts`, `GlobalAudioContext.tsx` (thiếu `segmentId+revision` resume & chống phát bản dịch cũ) | **SỬA** | **G13** | `v43-g13.test.ts` |
| `P1-G06-01` | **P1** | Studio GPU Render | `gpu-7b9c2626.jsonl`, `NovelToComicPanel.tsx:945` (`unloadAfter=true` + đổi `ip=True↔False` kéo khung 11.4s lên 27–34s) | **SỬA** | **G15 + G16** | `v43-g15.test.ts` |
| `P1-G06-02` | **P1** | Studio Đạo diễn | `G01/system-map.md` (`planShot`, `resolvePanelQuality`, `inspectPanel` chưa nối vào luồng thật) | **SỬA** | **G15** | `v43-g15.test.ts` |
| `P1-G06-03` | **P1** | Nhân vật & Mạch | V42 `page_08.jpg` đổi mắt An + cắt đuôi >77 CLIP token + thiếu `character-state` theo dòng thời gian | **SỬA** | **G14 + G15** | `v43-g14.test.ts`, `v43-g15.test.ts` |
| `P1-G07-01` | **P1** | Điều phối GPU | `ollama-7b9c2626.out` (`18.74s` khi swap SDXL) + `ollama.pending` | **SỬA** | **G16** | `v43-g16.test.ts` |
| `KEEP-01` | — | Bảo vệ SQL & GPU Gate | `V39GlossaryRevision` trigger + `UPDLOCK/HOLDLOCK` (`G03`) + `gpu_gate.py` (`maxActive=1, overlaps=0` ở `G07`) | **GIỮ NGUYÊN** | — | Hồi quy G03/G07 |
| `DEFER-01` | — | Mở rộng ngoài mục tiêu | Xuất EPUB/PDF/CBZ/MP3, đồng bộ đa thiết bị, train V4/LoRA mới, đổi hạ tầng VPS | **HOÃN** | Backlog | Chưa có bằng chứng cần ngay |

---

## 2. Ngân Sách Thời Gian Chốt Theo Công Đoạn (Phần cứng RTX 4060 8GB / 16GB RAM)

| Công đoạn | Đo thực tế trước sửa | Mục tiêu sau Chặng 2 | Ghi chú kiểm soát |
| :--- | :--- | :--- | :--- |
| Scanner 100 mục (local QA) | `1.209 ch/phút` (nhưng 99 tải thừa khi rebuild) | `0` tải thừa cho chương không đổi | Khóa `(source, sourceKey) + contentHash` |
| Dịch văn bản / bóng thoại | `5.0–8.4s` local (`18.7s` khi tranh VRAM) | `1–3s` (Cloud ưu tiên khi không local-only) / `5–8s` local không tranh VRAM | Tách GPU focus cho SDXL |
| Audio TTS (model nóng) | Kokoro-VI `~0.8–2.5s` (timeout `>10s` ở chunk dài) | `≤ 3s` trung vị đến `playing`, `0` phát bản dịch cũ | Chia câu gọn + khóa cache theo segment |
| Vẽ khung SDXL (`Fast` + Face Refine) | `20–34s/khung` (do `unloadAfter=true` + đổi IP) | **`≤ 15s/khung đạt`** (kỳ vọng `≤ 10–13s` giữ nóng model, ≥ 520k px) | Cấm `512×512`, giữ thermal guard `82°C/76°C` |

---

## 3. Phân Biệt Rõ Trạng Thái Kiểm Chứng Chặng 1

- **ĐÃ KIỂM CHỨNG:** Cô lập QA G00 (`391/391` Vitest, `18/18` Python unittest, `next build`, QA marker + Chromium), Bản đồ & Trace G01 (`398/398`), Scanner 100 ID G02, SQL Revision Race G03, Mã nguồn Manga/Studio G04, Lỗi 2 nam Audio G05, Telemetry GPU `maxActive=1` G07, Validator G08.
- **CHƯA KIỂM CHỨNG BỞI NGƯỜI THẬT / ẢNH THẬT MỚI:** Chấm văn phong 1–5 bản xứ (G03), 30 trang OCR/Inpaint ảnh thật (G04), nghe 60 phút người thật (G05), lô 50 ảnh GPU mới (G06 — chủ động hoãn sang G15 sau khi sửa `unloadAfter` & nối `planShot`).
- **Sẵn sàng chuyển Chặng 2:** Triển khai tuần tự **G09 → G10 → G11 → G12 → G13 → G14 → G15 → G16 → G17**.
