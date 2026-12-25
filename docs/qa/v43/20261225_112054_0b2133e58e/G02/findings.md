# G02 Findings — Kiểm toán Scanner AI & Tính Toàn Vẹn Mục Lục (100 ID)

- **Run ID:** `20261225_112054_0b2133e58e` · **DB QA:** `LuminaV43_QA_20261225_112054_0b2133e58e`
- **Tốc độ đo được trên QA:** `1.209,2 chương/phút` (local HTTP fixture + SQL Server QA).

## P0-G02-01 — Báo `COMPLETED` và công khai truyện dù thiếu 3/100 chương
- **Mức độ:** `P0`
- **Tệp / Hàm:** `src/services/CrawlJobManager.ts:374-380` (`finalizeJob`) & `288-310` (`upsertStoryMeta`)
- **Bằng chứng thực nghiệm:** Lượt 1 trên bộ 100 ID (5 có sẵn, 2 lỗi HTTP 503/504 tại `src-ch-061`/`src-ch-077`, 1 nội dung rỗng tại `src-ch-052`): chỉ lưu `97/100` chương nhưng điều kiện `else if (job.doneChapters === 0) ... else { job.status = "COMPLETED" }` vẫn đặt `COMPLETED` và `story.isApproved = true`.
- **Hướng sửa (G10):** Tách rõ `PARTIAL` vs `COMPLETED` dựa trên đối soát ID (`summarizeCrawl`), chặn tự công khai (`isApproved=true`) khi còn `failedIds` / `missingIds`.

## P0-G02-02 — Ghi đè metadata truyện đã được biên tập viên sửa tay khi cào lại
- **Mức độ:** `P0`
- **Tệp / Hàm:** `src/services/CrawlJobManager.ts:288-296, 340-349` (`upsertStoryMeta`, `finalizeJob`)
- **Bằng chứng:** `upsertStoryMeta` luôn ghi đè `author`, `description`, `coverImage`, `tags`; `finalizeJob` với `useAiEnrich` ghi đè vô điều kiện `title`, `category`, `tags`, `description`, `mainCharacter`.
- **Hướng sửa (G10):** Chỉ điền trường còn trống hoặc khi người dùng chọn rõ ghi đè; bảo vệ tuyệt đối metadata đã sửa tay.

## P1-G02-03 — Trạng thái job chỉ nằm trong RAM (`Map`), mất sạch khi restart giữa chừng ở mục 40/100
- **Mức độ:** `P1`
- **Tệp / Hàm:** `src/services/CrawlJobManager.ts:103`
- **Bằng chứng:** Sau khi ngắt worker ở 40/100 mục, tiến trình mới có `CrawlJobManager.list() === []`; Admin không biết còn thiếu 60 mục hay 3 mục lỗi cụ thể nào.
- **Hướng sửa (G10):** Lưu checkpoint bền vững từng mục theo `(runId, sourceKey)` kèm trạng thái & lý do lỗi (không lưu cookie plaintext).

## P1-G02-04 — Khóa chương chỉ dùng số nguyên vị trí `chapterNumber = idx + 1`
- **Mức độ:** `P1`
- **Tệp / Hàm:** `src/lib/chapter-content.ts:38-68`, `src/services/CrawlJobManager.ts`
- **Bằng chứng:** Khi nguồn có `Chương 10.5` hoặc `Ngoại truyện` chèn giữa, chỉ số `idx + 1` dịch chuyển toàn bộ các chương sau; khi chỉ 1 chương (`src-ch-015`) đổi nội dung, `rebuild=false` bỏ qua hoàn toàn còn `rebuild=true` tải thừa 99/100 chương.
- **Hướng sửa (G10):** Dùng khóa nguồn ổn định `(source, sourceKey)` + `contentHash` để cập nhật đúng duy nhất chương đổi nội dung (`0` tải thừa, `0` trùng).
