# KẾ HOẠCH V32 — PROMPT TỔNG HỢP ĐA CHƯƠNG, CHẾ ĐỘ TẬP TRUNG GPU & GIẢM TẢI PHÍA MÁY KHÁCH

- **Bản chính chi tiết (Artifact để duyệt):** `C:\Users\Admin\.gemini\antigravity\brain\77a29904-ae32-4629-b1f8-88f05d7d1834\KE_HOACH_V32_ARC_PLANNER_GPU_FOCUS_OFFLOAD.md`
- **3 Trụ cột triển khai (0 sửa DB schema, 0 phá cơ chế 1-Prompt cũ):**
  1. **Multi-Chapter Arc Planner (`arc-planner.ts` + `/api/studio/arc-planner`):** Tự nhận diện Prompt Tổng Hợp nhiều chương (như mẫu *Thế Thần Avatar 4 Chương*), bóc tách chính xác Chương/Tông màu/Nhân vật Canon & OC, viết từng chương chi tiết `TRANG 1..5`, hỗ trợ bấm `Tiếp tục Chương 2..4` và đẩy sang vẽ ngay.
  2. **GPU Focus Mode (`gpu-focus.ts` + `/api/studio/gpu-focus` + `MangaPreTranslateManager.ts`):** Khóa tập trung GPU có TTL tự nhả `120s` (chống deadlock), chủ động xả VRAM `:8001` và tạm ngưng mềm job dịch Manga nền khi đang vẽ, tự mở lại khi xong, KHÔNG chặn các tác vụ đọc/tìm kiếm/TTS nhẹ.
  3. **Safe Client-Side Offloading (`client-capabilities.ts` + `client-page-composer.ts` + `StudioDubbingPlayer.tsx`):** Tự đo năng lực máy khách, thêm chế độ Lồng tiếng `Trình duyệt (0 tải Server)` và ghép tải ảnh PNG ngay trên Canvas trình duyệt.
- **Kiểm thử thực tế `K1`–`K12`:** Dùng chính prompt *Thế Thần Avatar 4 Chương* của người dùng để kiểm thử trọn quy trình + hồi quy toàn bộ V1–V31 + chịu tải 15 user + bảo toàn bộ Demo 4 trang + tắt sạch `0% GPU`.
