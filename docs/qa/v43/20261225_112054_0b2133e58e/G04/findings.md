# G04 Findings — Kiểm toán Manga, OCR, Dịch Bóng Thoại & Dàn Chữ

- **Run ID:** `20261225_112054_0b2133e58e` · **Bộ mẫu:** 30 trang (10 JA, 10 KO, 10 ZH — 24 dev + 6 holdout), khớp 1-1 IoU ≥ 0.5, CER sau NFC tách riêng trang im lặng.

## P0-G04-01 — `/api/studio/translate-bubbles` chèn nguyên văn vào bóng thiếu và vẫn trả `success: true`
- **Mức độ:** `P0`
- **Tệp / Hàm:** `src/app/api/studio/translate-bubbles/route.ts:212-227`
- **Bằng chứng mã nguồn xác minh:** Khi AI dịch được `3/5` bóng và NMT lỗi `2/5` bóng còn lại (`mapped.size = 3 > 0`), dòng `translatedText: mapped.get(b.id) ?? b.text` âm thầm chép nguyên văn nguồn vào `translatedText` và trả HTTP 200 `{ success: true, translatedCount: 3, translations }` (không có `status: "PARTIAL"`, không có `missingIds`).
- **Hướng sửa (G12):** Áp dụng `mergeBubbleResults` / `assessCoverage` chung giữa Studio, Manga job và scan-batch; trả `PARTIAL` + danh sách `missingIds` chính xác; cấm đánh `COMPLETED`.

## P0-G04-02 — `MangaStudioView` ưu tiên `translatedText` làm nguồn khi dịch lại (lỗi dịch nối cầu) và đặt `COMPLETED` vô điều kiện
- **Mức độ:** `P0`
- **Tệp / Hàm:** `src/views/MangaStudioView.tsx:997, 1022-1034`
- **Bằng chứng mã nguồn xác minh:**
  - Dòng 997 gửi `text: (b.translatedText || b.originalText || "").trim()` — khi trang đã có `originalText` tiếng Nhật và `translatedText` tiếng Việt rồi bấm dịch sang tiếng Anh, hệ thống dịch từ bản Việt thay vì `correctedSource ?? originalText`.
  - Dòng 1034 gán cứng `status: "COMPLETED"` ngay cả khi bản dịch chỉ đạt 3/5 bóng.
- **Hướng sửa (G12):** Dùng `chooseSource(segment)` (`correctedSource ?? original`), yêu cầu xác nhận rõ nếu chỉ có bản dịch trung gian; chỉ đặt `COMPLETED` khi `coverage.status === "COMPLETE"`.

## P1-G04-03 — Không có bảo vệ `editRevision` khi phản hồi dịch trả về muộn sau khi người dùng đã sửa tay
- **Mức độ:** `P1`
- **Tệp / Hàm:** `src/views/MangaStudioView.tsx:1011-1035`
- **Bằng chứng:** Callback cập nhật bóng thoại sau `fetch("/api/studio/translate-bubbles")` ghi đè thẳng toàn bộ mảng `bubbles` hiện hành mà không đối chiếu `editRevision`, khiến bản sửa tay của biên tập viên bị mất nếu phản hồi cũ về muộn.
- **Hướng sửa (G09 + G12):** Kiểm tra `editRevision` trước khi áp dụng, đánh dấu phản hồi cũ là `STALE` và bảo toàn bản đã sửa tay.

## P2-G04-04 — Chưa đo thực nghiệm trực tiếp 30 trang ảnh manga thật qua GPU `:8001` (OCR/Inpaint/Typeset) trong phiên này
- **Trạng thái trung thực:** `CHƯA KIỂM CHỨNG ẢNH THẬT` (đã có bộ chấm `v43-manga.mjs` + test `v43-g04.test.ts` xác minh công thức IoU/CER/order/overflow và tái hiện chính xác 3 lỗi code P0/P1 ở trên). Ghi nhận rõ để G12 đối chứng thêm với mẫu ảnh thật khi sửa pipeline.
