# G03 Findings — Kiểm toán Dịch Văn Bản & Tiểu Thuyết (10 chương, 4 ngôn ngữ, 20 thuật ngữ)

- **Run ID:** `20261225_112054_0b2133e58e` · **DB QA:** `LuminaV43_QA_20261225_112054_0b2133e58e`
- **Trạng thái chấm thủ công thang 1–5:** `PENDING_HUMAN_REVIEW` (không bịa điểm văn phong thay người đọc).
- **Bảo vệ đã hoạt động tốt (giữ nguyên):** SQL trigger `V39GlossaryRevision` tăng `glossaryRevision` đúng +1 khi thêm/sửa/xóa từ điển; `saveCachedChapterTranslation` dùng `UPDLOCK,HOLDLOCK` chặn ghi cũ (`"stale"`) khi từ điển đổi giữa lúc stream.

## Các lỗi đã xác minh đưa sang G08 / G09 / G11

- **`P1-G03-01` (`src/app/api/translation/translate/[chapterId]/route.ts:305-338`):** Chế độ AI chỉ truyền `prevTail` (300 ký tự cuối trong cùng chương) + danh sách phẳng `StoryGlossary`, hoàn toàn thiếu bộ nhớ liên chương (`priorSummary`, đổi quan hệ giữa chương, tên trùng giữa 2 truyện, chặn rò rỉ chương tương lai).
- **`P1-G03-02` (`src/lib/chapter-translation-cache.ts:67-86`):** `provenance = new Map()` nằm trong RAM khiến sau mỗi lần khởi động lại server Next.js, 100% bản dịch đã lưu trong `dbo.ChapterTranslation` bị coi là cache miss và phải dịch lại từ đầu.
- **`P1-G03-03` (`src/app/api/translation/translate/[chapterId]/route.ts:320-343`):** Không gắn `provider` thực và lý do dự phòng theo từng đoạn; khi một chunk giữa lỗi `checkTranslation`, stream ngắt luôn thay vì trả hợp đồng `PARTIAL` cho phép thử lại đúng các `missingIds`.
- **`P1-G03-04` (`src/lib/translation-quality.ts`):** `checkTranslation` chưa đối chiếu tỷ lệ tuân thủ thuật ngữ khóa `StoryGlossary` sau khi dịch.
- **`P1-G03-05` (`src/lib/translation-quality.ts:15`):** Phép so `numbers(from) !== numbers(to)` trong `checkTranslation` gây báo lỗi giả khi nguồn viết chữ số Hán/Nhật (ví dụ `四号站台` → `Sân ga số 4`, `第一章` → `Chương 1`) làm bản dịch đúng bị từ chối oan.
