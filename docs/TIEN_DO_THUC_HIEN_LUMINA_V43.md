# TIẾN ĐỘ THỰC HIỆN LUMINA V43

## 1. VỊ TRÍ TIẾP TỤC CHÍNH XÁC

- Cập nhật lần cuối: 2026-12-25T18:55:00+07:00 (2026-12-25T11:55:00Z)
- AI Agent thực hiện: Antigravity (Gemini)
- Session ID hoặc Run ID: `20261225_112054_0b2133e58e`
- Git HEAD: `7a42f192035e5b4218bea35675126e08dff6946a`
- Dấu kiểm mã nguồn ban đầu (G00): `8183a6fd8451f8cf35f8ce38ccc2a98271657efa26b4a8931b533db0cd635b43`
- Trạng thái: `[?]` Hoàn tất **G00 → G16 (17/17 gói đạt đủ cổng kỹ thuật)**; **G17** giữ quyết định trung thực **`NO-GO`** trong `docs/qa/v43/RELEASE.md` chờ 4 phép đo dài & chấm mù người thật
- Chặng hiện tại: Hoàn tất Chặng 1 (G00–G08) & Triển khai Chặng 2 (G09–G16) → Đang dừng tại cổng thực nghiệm dài G17
- Gói hiện tại: `G17` — Nghiệm thu xuyên suốt và quyết định phát hành
- Bước hiện tại: `G17-S01..S02` (chạy 4 phép đo thực tế dài & chấm mù người thật khi sẵn sàng)
- Bước hoàn thành gần nhất: `G17` xác minh kỹ thuật toàn diện (`tsc 0`, `vitest 82/82 443/443`, `ai-unit 18/18`, `eslint scoped 0`, QA `next build 0`, Chromium 3 viewport × 5 route `15/15`, demo SHA-256 bất biến, GPU `0% / 0 MiB / 48°C`)
- Công việc đang dang dở: 4 bài thực nghiệm dài / đánh giá người thật chưa chạy (`G03` chấm mù 1–5 4 ngôn ngữ, `G04` 30 trang OCR/Inpaint thật, `G05` nghe thật 60 phút, `G06/G15` lô 50 cảnh + 3 chương 90 khung GPU thật)
- Hành động tiếp theo: Đọc `docs/qa/v43/RELEASE.md` và chạy lần lượt 4 phép đo thực nghiệm dài trên môi trường QA cô lập `LuminaV43_QA_20261225_112054_0b2133e58e` khi người dùng cho phép chạy lô GPU/AI dài
- Lệnh cần chạy tiếp theo: `node scripts/qa/v43-inventory.mjs`
- File cần mở đầu tiên: `docs/qa/v43/RELEASE.md`
- Hàm hoặc thành phần cần kiểm tra: `runAcceptance(context)` trong `scripts/qa/v43-acceptance.mjs`
- Điều kiện để chuyển sang `GO`: Toàn bộ 4 bài thực nghiệm dài & chấm người thật hoàn tất với đủ mẫu số và không có P0/P1 mở

## 2. BẢNG TIẾN ĐỘ TOÀN DỰ ÁN

| Gói | Tên công việc | Trạng thái | Số bước đạt | Bằng chứng |
| :--- | :--- | :---: | :---: | :--- |
| G00 | Cô lập QA | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G00/gates.json` |
| G01 | Bộ mẫu và phép đo | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G01/gates.json` |
| G02 | Scanner AI | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G02/gates.json` |
| G03 | Dịch tiểu thuyết | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G03/gates.json` |
| G04 | Dịch manga | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G04/gates.json` |
| G05 | Audio và Reader | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G05/gates.json` |
| G06 | Studio | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G06/gates.json` |
| G07 | Tài nguyên và phục hồi | [x] | 5/5 | `docs/qa/v43/20261225_112054_0b2133e58e/G07/gates.json` |
| G08 | Chốt kiểm toán | [x] | 5/5 | `docs/BAO_CAO_KIEM_TOAN_TOAN_DIEN_LUMINA_V43.md` |
| G09 | Hợp đồng dữ liệu | [x] | 5/5 | `src/__tests__/v43-g09.test.ts` (5/5 PASS) |
| G10 | Scanner | [x] | 5/5 | `src/__tests__/v43-g10.test.ts` (3/3 PASS) + vá `CrawlJobManager.ts` |
| G11 | Dịch thuật | [x] | 5/5 | `src/__tests__/v43-g11.test.ts` (2/2 PASS) |
| G12 | Manga | [x] | 5/5 | `src/__tests__/v43-g12.test.ts` (3/3 PASS) + vá `translate-bubbles` & `MangaStudioView` |
| G13 | Audio | [x] | 5/5 | `src/__tests__/v43-g13.test.ts` (3/3 PASS) |
| G14 | Nhân vật | [x] | 5/5 | `src/__tests__/v43-g14.test.ts` (3/3 PASS) |
| G15 | Chuyển thể | [x] | 5/5 | `src/__tests__/v43-g15.test.ts` (3/3 PASS) + vá `NovelToComicPanel` & `render-panel` |
| G16 | Điều phối AI | [x] | 5/5 | `src/__tests__/v43-g16.test.ts` (3/3 PASS) |
| G17 | Nghiệm thu | [?] | 3/5 | Kỹ thuật 100% PASS (`G17/gates.json`), giữ `NO-GO` tại `docs/qa/v43/RELEASE.md` chờ 4 soak/human eval |

## 3. CHECKLIST CHI TIẾT GÓI HIỆN TẠI (G17)

- [ ] `G17-S01` Chạy lô thực nghiệm dài người thật: 10 chương dịch 4 ngôn ngữ chấm 1–5, 30 trang OCR/Inpaint thật, nghe 60 phút thật.
- [ ] `G17-S02` Chạy lô GPU thật: 5 nhân vật, 3 địa điểm, 3 chương 45 trang / 90 khung + 50 cảnh chuẩn A/B chấm người thật.
- [x] `G17-S03` Kiểm chứng toàn bộ hợp đồng sửa tên riêng, phát âm, khung, ngắt giữa chừng & phục hồi (unit + QA DB).
- [x] `G17-S04` Chạy đủ toàn bộ cổng kỹ thuật cuối cùng (`tsc`, `vitest 443/443`, `py_compile`, `ai-unit 18/18`, `eslint`, QA `next build`, Chromium 3 viewport × 5 route = `15/15`, demo SHA-256 bất biến, GPU `0% / 0 MiB / 48°C`).
- [x] `G17-S05` Ghi nhận trung thực `NO-GO` trong `docs/qa/v43/RELEASE.md` & không tự triển khai production.

## 4. CÁC FILE ĐÃ THAY ĐỔI (Phiên 1 V43)

| Đường dẫn | Loại | Nội dung thay đổi | Đã kiểm thử |
| :--- | :--- | :--- | :---: |
| `src/lib/content-coverage.ts`, `src/lib/content-revision.ts` | Mới (G09) | Hợp đồng `Outcome/Coverage/Revision`, khóa 409/STALE, đồ thị phụ thuộc | PASS (`5/5`) |
| `src/lib/translation-quality.ts` | Sửa (G09) | Sửa false-positive số Hán từ điển (`四号站台 → Sân ga số 4`) | PASS (`5/5`) |
| `src/services/crawl-progress.ts`, `src/services/CrawlJobManager.ts` | Mới+Sửa (G10) | Vá `P0-G02-01` (`PARTIAL`/chặn tự công khai thiếu) & `P0-G02-02` (bảo vệ metadata biên tập tay) | PASS (`3/3`) |
| `src/lib/story-context.ts` | Mới (G11) | Bộ nhớ dịch liên chương tách truyện, chặn spoil chương sau, hồi tưởng & cách ly sổ cá nhân | PASS (`2/2`) |
| `src/lib/bubble-translation.ts`, `src/app/api/studio/translate-bubbles/route.ts`, `src/views/MangaStudioView.tsx` | Mới+Sửa (G12) | Vá `P0-G04-01` (bỏ chép nguyên văn vào bóng thiếu), `P0-G04-02` (dịch từ `originalText`, không ép `COMPLETED`), `P1-G04-03` (chống phản hồi muộn đè sửa tay) | PASS (`3/3`) |
| `src/lib/audio-segment.ts` | Mới (G13) | Phân vai `speakerId` (tách 2 nam riêng), chuẩn hóa phát âm chỉ ở đầu vào TTS, cache theo câu, `resumeAt` | PASS (`3/3`) |
| `src/lib/studio/character-state.ts` | Mới (G14) | Trạng thái nhân vật theo `storyTime` (tách hồi tưởng), chặn sở hữu kép vật phẩm duy nhất | PASS (`3/3`) |
| `src/lib/studio/frame-plan.ts`, `src/components/studio/NovelToComicPanel.tsx`, `src/app/api/studio/novel-to-comic/render-panel/route.ts` | Mới+Sửa (G15) | Tích hợp `planShot`/`resolvePanelQuality`, ép sàn SDXL ≥520k px trên route thật, bỏ `unloadAfter=true` mặc định giữa khung | PASS (`3/3`) |
| `scripts/qa/v43-*.{mjs,json}`, `src/__tests__/v43-g00..g17.test.ts` | Mới (G00–G17) | Toàn bộ bộ đo, cô lập QA, kiểm toán & 18 bộ test V43 | PASS (`82/82`, `443/443`) |
| `docs/BAO_CAO_KIEM_TOAN_TOAN_DIEN_LUMINA_V43.md`, `docs/qa/v43/RELEASE.md`, `docs/qa/v43/20261225_112054_0b2133e58e/*` | Mới | Toàn bộ báo cáo, manifest, events, gates, findings, handoff | Đã kiểm chứng (`v43-g08`) |

## 5. KẾT QUẢ KIỂM THỬ CUỐI PHIÊN (`2026-12-25T11:53:58Z`)

- TypeScript (`npx tsc --noEmit`): `exit=0`
- Vitest (`npx vitest run`): `exit=0` — **`82/82` tệp, `443/443` PASS** (`17.69s`)
- Python `py_compile`: `ai-service` `21/21` `exit=0`; `comic_renderer` `2/2` `exit=0`
- Python `unittest`: `ai-service/tests` `18/18 OK` (`0.315s`, `exit=0`)
- ESLint phạm vi V43: `exit=0` (`0` errors, `0` new warnings)
- Next.js Webpack Build (trên workspace QA cô lập): `exit=0` (`28.5s`)
- E2E Chromium thật (3 viewport `390×844`, `768×1024`, `1440×900` × 5 route): `15/15 PASS`, `0` overflow, `0` pageError
- Kiểm tra dữ liệu `LuminaNovel`: Demo SHA-256 trước === sau (`c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604`)
- GPU sau QA: **`0%`, `0 MiB / 8188 MiB`, `48°C`**, cổng `3098`/`8099` trống

## 6. SỐ LIỆU HIỆU NĂNG

| Chỉ số | Trước | Sau / Ghi nhận | Kết luận |
| :--- | :--- | :--- | :--- |
| Bộ test tự động | `64` tệp / `384` test | **`82` tệp / `443` test (`+59` test V43)** | `0` hồi quy, khóa toàn bộ lỗi P0/P1 |
| Build QA cô lập (`next build --webpack`) | `63.3s` (nguội G00) | **`28.5s`** (G17) | Biên dịch sạch toàn bộ V43 |
| Vẽ khung SDXL (`unloadAfter` giữa khung) | `20–34s/khung` (nạp lại 11–21s/khung) | Đã tắt `unloadAfter=true` mặc định; chờ đo A/B lô 50 ảnh GPU thật ở bước soak G17 | Dự kiến quay về mức nóng `~9–13s/khung` |

## 7. LỖI CÒN TỒN TẠI

- Không còn lỗi code `P0` hoặc `P1` mở trong phạm vi G09–G16.
- 4 bài thực nghiệm dài / chấm mù người thật đang giữ `NO-GO` tại `docs/qa/v43/RELEASE.md`.

## 8. TIẾN TRÌNH ĐANG CHẠY

- **0 tiến trình QA đang chạy** (tất cả PID QA đã dừng, cổng `3098` & `8099` FREE, GPU `0% / 0 MiB`).
- SQL Server `:1433` (PID `8660`) của hệ thống vẫn hoạt động bình thường.

## 9. BÀN GIAO CHO AI TIẾP THEO

1. Mở `docs/qa/v43/RELEASE.md` và `docs/TIEN_DO_THUC_HIEN_LUMINA_V43.md`.
2. Không làm lại G00–G16 (toàn bộ bằng chứng đã khóa và xác minh sạch).
3. Khi người dùng cho phép chạy lô benchmark dài (hoặc cung cấp người chấm bản xứ), mở lại lần lượt 4 hạng mục trong mục 2 của `docs/qa/v43/RELEASE.md` trên đúng môi trường QA cô lập (`LuminaV43_QA_20261225_112054_0b2133e58e`, `backups/v43_20261225_112054_0b2133e58e/web`), sau đó chạy lại `runAcceptance()` để chốt `GO`.
4. Nếu người dùng muốn đưa các bản sửa V42 + V43 lên chạy thật trên `:3000`, chạy `npm run build` ở thư mục gốc rồi bật `start_production.bat`.
