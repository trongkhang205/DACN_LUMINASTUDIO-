# G06 Findings — Kiểm toán Studio & Phép Thử 50 Cảnh / 6 Cảnh Khó

- **Run ID:** `20261225_112054_0b2133e58e`
- **Ghi chú trung thực:** Đã đối chiếu trực tiếp mã nguồn Studio, kết quả ảnh thật V42 (`g02-results.json`, `page_08.jpg`), và telemetry GPU thật (`backups/service/gpu-7b9c2626.jsonl`, `renderer-7b9c2626.out`). Chưa chạy lô 50 ảnh GPU mới trước khi sửa 3 lỗi gốc dưới đây (`DEFERRED_TO_G15_AFTER_UNLOAD_AND_DIRECTION_FIX`) để tránh đốt thời gian GPU vào pipeline đang có lỗi reload lặp.

## P1-G06-01 — Xả VRAM (`unloadAfter=true`) giữa các khung & reload lại model khi chuyển `ip=True ↔ ip=False` làm chậm gấp 2.5–3×
- **Mức độ:** `P1`
- **Tệp / Hàm:** `src/components/studio/NovelToComicPanel.tsx:867,945,1021`, `D:\MyLocalAIGateway\comic_renderer\server.py`
- **Bằng chứng thực đo (`gpu-7b9c2626.jsonl`, `renderer-7b9c2626.out`):**
  - Khung ấm (`memory_mib=6665`): **`11.39s`**.
  - 4 khung kế tiếp bị `unload_after requested` + đổi `ip=True ↔ ip=False` phải nạp lại `11.3s–21.5s` mỗi khung → **`32.75s` / `34.26s` / `20.16s` / `27.38s`**.
- **Hướng sửa (G15 + G16):** Không truyền `unloadAfter=true` cho các khung giữa lô; chỉ xả ở khung cuối hoặc để idle timeout; giữ nóng pipeline khi chuyển `ip=False` (scale=0.0).

## P1-G06-02 — `planShot`, `resolvePanelQuality`, `inspectPanel` chưa nối vào đường chạy thật (`render-panel/route.ts`, `chapter-execution.ts`)
- **Mức độ:** `P1`
- **Bằng chứng:** Xác minh ở G01 & G06: các mô-đun V42 chỉ chạy trong unit test và script V42; đường chạy thật chưa áp dụng `offscreenIds` (Minh qua radio) hay `allowRegionalSplit=false` (cảnh ôm) có cấu trúc.

## P1-G06-03 — Chưa có mô hình trạng thái nhân vật xuyên chương (`character-state`) và kiểm soát cắt đuôi CLIP >77 token
- **Mức độ:** `P1`
- **Bằng chứng:** V42 `scene_33` vượt `86 > 77` token CLIP, `page_08.jpg` bị đổi 1 mắt An từ hổ phách sang xanh; chưa có `stateAt(characterId, eventId, timelineVersion)` để khóa vết thương cổ tay trái An, quyền sở hữu vé đồng của Minh ở chương 3, và tách mốc hồi tưởng khỏi mốc kể chuyện.
- **Hướng sửa (G14 + G15):** Xây dựng `src/lib/studio/character-state.ts` và `src/lib/studio/frame-plan.ts`, kiểm đếm token thực và ưu tiên đặc điểm nhận diện cố định lên đầu prompt.
