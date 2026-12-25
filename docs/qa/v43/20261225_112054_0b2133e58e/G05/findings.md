# G05 Findings — Kiểm toán Audio Tiểu Thuyết & Reader

- **Run ID:** `20261225_112054_0b2133e58e`
- **Ghi chú trung thực:** Phiên chạy tự động đã tái hiện chính xác lỗi mã nguồn & đối chiếu log thực tế (`ai-7b9c2626.out`, `web-7b9c2626.err`); phép nghe liên tục 60 phút và thẩm định âm học người thật được ghi rõ `CHƯA KIỂM CHỨNG NGHE THẬT` để đối chứng cuối ở G13/G17.

## P1-G05-01 — 2 nhân vật nam đối thoại bị lật sang giọng nữ hoặc gộp chung 1 giọng nam
- **Mức độ:** `P1`
- **Tệp / Hàm:** `src/lib/audio-emotion.ts:322-324` (`inferQuoteRole`, `splitEmotionAwareChunks`)
- **Bằng chứng tái hiện (`v43-g05.test.ts`):** Đoạn đối thoại giữa `Minh` và `Trực ga Hải` trả về `["male", "female"]` vì heuristic đổi vai A→B→A→B nhị phân (`male ↔ female`), không có `speakerId` theo nhân vật.
- **Hướng sửa (G13):** Tạo `src/lib/audio-segment.ts` (`resolveVoice(speakerId, voiceMap, defaultVoice)`) gắn giọng ổn định theo `speakerId` tác phẩm; người nói chưa rõ dùng giọng dẫn hoặc yêu cầu duyệt.

## P1-G05-02 — Thiếu kiểm tra phiên bản câu (`segmentId + revision`) khi chuyển bản dịch lúc đang nghe
- **Mức độ:** `P1`
- **Tệp / Hàm:** `src/app/api/translation/audio/[chapterId]/route.ts`, `src/context/GlobalAudioContext.tsx`
- **Hướng sửa (G13):** Bổ sung `resumeAt(segmentId, revision, segments)` và khóa cache đoạn theo nội dung thực đọc + ngôn ngữ + giọng + model + tốc độ + cảm xúc + quy tắc phát âm; hủy prefetch cũ khi đổi chương/bản dịch.

## P2-G05-03 — Kokoro-VI timeout (`>10s`) ở chunk dài và FPT TTS `429` trong log phiên thật
- **Mức độ:** `P2`
- **Bằng chứng từ log thực (`backups/service/ai-7b9c2626.out`, `web-7b9c2626.err`):** Nhiều lượt `[TTS/Kokoro-VI] Timeout (>10s)` và `[Audio V9.1 chunk]: timeout of 22000ms exceeded`, `FPT TTS 429` buộc rơi xuống `Piper (~0.35s)` sau khi đã chờ hết timeout.
- **Hướng sửa (G13):** Giữ độ dài câu đọc ngắn gọn, tách quy tắc phát âm số La Mã / ngày tháng / tên riêng chỉ áp dụng cho đầu vào TTS (giữ nguyên văn hiển thị).
