# KẾ HOẠCH NÂNG CẤP HOÀN THIỆN & TỔNG KIỂM THỬ THỰC TẾ (V31)

- **Bản chính (Artifact để duyệt):** `C:\Users\Admin\.gemini\antigravity\brain\77a29904-ae32-4629-b1f8-88f05d7d1834\KE_HOACH_NANG_CAP_VA_KIEM_THU_TOAN_DIEN_V31.md`
- **Phạm vi 5 hạng mục nâng cấp & vá lỗi:**
  1. **V31-1:** Modal xác nhận trước khi xóa tác phẩm trong `/my-works` (chống bấm nhầm mất bài Demo).
  2. **V31-2:** Phiên bản dự phòng 1 bước (`previousSnapshot` trong `panelsJson` v3) + API `PUT /api/studio/pages` (`restore_previous`) + nút `Khôi phục bản lưu trước` ở cả `/create` & `/studio`.
  3. **V31-3:** API `DELETE /api/studio/pages?pageId=...` xóa riêng từng trang + tự đánh số lại `pageNumber` & cập nhật `coverUrl` + nút xóa trang có xác nhận ở `/create`.
  4. **V31-4:** Bỏ cắt cụt `3.000` ký tự (`slice(0, 120_000)`) khi chuyển thể chương Truyện Chữ từ `/my-works` + hiện nút `Sửa khung ảnh` cho cả trang nháp (`proj.pages.length > 0`).
  5. **V31-5:** Hiển thị nhãn ước lượng thời gian thực theo cấu hình khung/trang/chất lượng trên `/create`.
- **Kiểm thử thực tế:** 10 nhóm (`K1`–`K10`) phủ từ tính năng nhỏ nhất đến toàn bộ tính năng mới V31 bằng dữ liệu thật trên Chrome + stack Production 4 tầng, bảo toàn `Thanh Vân Tử Lôi Kiếm (Demo V30)` và tắt sạch `0% GPU`.
