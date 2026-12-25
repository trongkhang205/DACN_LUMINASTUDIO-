# TIẾN ĐỘ LUMINA V43.1 (Sau Đợt Hậu Kiểm `REVIEW-20261225-2215.md`)

- **Run ID hiện hành:** `20261225_154000_f431b003d1` (giữ nguyên toàn vẹn các run cũ `20261225_123000_a431b001e9` và `20261225_143000_f431b002c8`)
- **Ngày giờ cập nhật:** `2026-12-25T23:31:00+07:00`
- **Source Hash cuối (`v43-inventory.mjs`):** `76b5638eb337a6d87f49e5e0b8fcf5efe7d930fccbcba850a1319902a9caa420` (`503` tệp phạm vi)
- **Quyết định cuối (`R18`):** **`NO-GO`** (trung thực từ `finalizeRunEvidence` → `R18/acceptance.json`; `0` P0/P1 mở; còn 5 hạng mục thực nghiệm dài / corpus ngoài / chấm người thật chưa đủ tiêu chí `GO`)
- **Trạng thái môi trường:** `0` tiến trình QA · chỉ `:1433` SQL Server lắng nghe · `GPU 0% / 198 MiB / 48°C` · `git diff --check = 0`

## Bảng Tiến Độ R00–R18 (Đối Chiếu Trung Thực Run 2 → Run 3)

| Gói | Trạng thái 21:50 (Run 2) | Trạng thái 23:31 (Run 3) | Bằng chứng mới tại `20261225_154000_f431b003d1` |
| :---: | :---: | :---: | :--- |
| R00 | [x] | [x] | Đối chiếu đầy đủ 5 phát hiện trong `REVIEW-20261225-2215.md` |
| R01 | [x] | [x] | Sổ lỗi `defects.json` mở & đóng P1 `V43_1-P1-004` có tái hiện + bằng chứng; log GPU đa dịch vụ (`renderer`, `ollama`, `ai_service_tts`, `0 overlaps`, `maxActive=1`) tự bắt lỗi thật không che giấu |
| R02 | [x] | [x] | Đồng nhất 100% đường đi UI → API (`render-panel/route.ts`) ↔ Worker (`chapter-production.ts` / `chapter-worker.ts`) qua `src/lib/studio/scene-continuity.ts` |
| R03 | [x] | [x] | B5 kiểm chứng hoàn tác chuẩn hóa `deepStrictEqual` trên 17 trường hoạt động (ảnh, prompt, thứ tự, thoại, người nói, tham chiếu, trạng thái) sau reload tại `R11_R13/b5-post-fix-verify.json` |
| R04 | [x] → [?] | [x] | **2-PID thật qua `CrawlJobManager` + UI:** PID `2620` bị dừng cứng tại `40/100` → PID `34132` khôi phục `PARTIAL`, UI hiện `Thiếu/lỗi chương: 55, 78` (`R04/scanner_ui_partial_missing2.png`), bấm thử lại chỉ tải `[55, 78]` → `100/100`, `0` trùng, sửa Ch.10 chỉ đổi `[10]` (`R04/r04-2pid-report.json`) |
| R05 | [x] | [x] | `buildContext()` + `glossaryPairs` giữ nguyên trong `/api/translation/translate/[chapterId]` |
| R06 | [?] | [?] | Sửa alias Hàn `수야국 => Cục Canh Đêm` đạt `7/7` (`0` rò Hangul); chạy trọn 14 mục qua API sản phẩm thật: 11/14 chương vượt validator đạt `61/62` thuật ngữ (`98,4%`, `0` rò), 3/14 chương bị validator chặn (`failedIds`) → `62/80` (`77,5%` chung); `PENDING_HUMAN_REVIEW` (`R06/blind-grading-sheet.md`) |
| R07 | [x] → [?] | [x] | Xác minh `409 STALE` trên `/api/studio/translate-bubbles` + mở thật `/studio` trên Chromium (`R08/manga_studio_ui_loaded.png`) + tích hợp `3/5 PARTIAL → retry 2` |
| R08 | [!] | [!] | Thiếu `29/30` trang Manga bản quyền hợp lệ (`1/10 JA`, thiếu `9 JA + 10 ZH + 10 KO`) — giữ `BLOCKED` trung thực (`R08/r08-honest-report.json`) |
| R09 | [x] | [x] | `speakerVoiceMap`, `resumeSegmentId`, `409 REQUIRES_RESELECT`, 2 nam + 1 nữ không luân phiên (`Minh, Minh, Hải, An, Minh, Hải`) xác minh live qua API thật |
| R10 | [?] | [?] | Kokoro-VI 24kHz thật (`12` chunk Ch.1 + `4` chunk Ch.2) phát trong Chromium qua `2` lần chuyển chương + seek + đổi giọng + `409` (`R10/r10-interactive-report.json`); **soak liên tục 60 phút & người nghe chấm chưa thực hiện** |
| R11–R13 | [x] → [!] | [x] | **ĐÃ ĐÓNG P1 (`V43_1-P1-004`):** B1 tái hiện 500 trước sửa → tạo `scene-continuity.ts`, sửa tie-break cùng `storyTime` trong `character-state.ts`, sửa rò tag `1girl, solo, portrait` trong `frame-plan.ts`, bỏ hardcode `panel_<n>` / `timelineVersion=1` trong `NovelToComicPanel.tsx`, nối đồng nhất Worker; `6/6` test hồi quy mới PASS (`86/86` tệp / `475/475` Vitest PASS), B5 live QA `:3098` trả `404/409` trước GPU + hoàn tác chuẩn hóa `deepStrictEqual` |
| R14 | [x] | [x] | Siết biên regional mask `0..44%` / `56..100%` (diệt sạch lệch màu mắt) + thêm `/api/v1/refine-region` trong `server.py` (`py_compile=0`, 0 MB trọng số mới) |
| R15 | [?] | [?] | **Cổng C5 đạt:** `6/6` Hard Probes PASS (trao vé đồng rõ tay + ôm sạch má), `4/4` Trio (`4333..4336`) đủ đúng 3 người & 3 trang phục qua Layout-First Harmonization (`7,86s` ấm/khung, `0` loang màu); **lô 50 cảnh + 10 holdout mới & chấm người thật còn chờ** (`R14_R15/visual-audit-table.md`) |
| R16 | [?] | [?] | **Chương 1 thật hoàn chỉnh (`D1–D3`):** Đúc mới 3 NV qua API + Worker PID `25528` dừng giữa chương → PID `2952` khôi phục → `4` trang ghép Sharp có bóng thoại / `8` khung GPU mới duy nhất (`0` ảnh probe cũ, `0` Prisma trực tiếp) + hoàn tác `deepStrictEqual` + trình đọc ngoại tuyến `viewer/index.html` (`15/15` liên kết sống); **quy mô 3 chương ~45 trang / 90 khung còn chờ** (`R16/d1-chapter1-report.json`) |
| R17 | [x] → [?] | [x] | Bắt & sửa lỗi tràn ngang thật trên `/novel/[id]` (`206px → 0px` ở `390×844`, `29px → 0px` ở `768×1024`) trong `NovelDetailView.tsx`; xác minh **`18/18` hành trình có đăng nhập PASS** across 3 viewport × Sáng/Tối (`0 PageError`, `0 HTTP 5xx`, `maxOverflowPx=0`) (`R17/report.json`) |
| R18 | [x] | [x] | Chốt **`NO-GO`** trung thực từ bằng chứng vật lý tại `docs/qa/v43_1/20261225_154000_f431b003d1/R18/acceptance.json` |
