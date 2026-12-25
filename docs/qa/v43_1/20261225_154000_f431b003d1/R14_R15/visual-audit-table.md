# BẢNG ĐỐI CHIẾU THỊ GIÁC C1–C5 — LUMINA V43.1 (`20261225_154000_f431b003d1`)

> Đánh giá AI sơ bộ bằng mắt thật (`read_file` trên ảnh gốc). Chấm người thật: **`PENDING_HUMAN_REVIEW`**.

## 1. Bảng Chi Tiết 6 Hard Probes & 4 Cảnh Nhóm 3 Người (Cả Ảnh Bị Loại & Ảnh Đạt)

| Mã ảnh | Nhóm | Lượt / Biến A-B | Số người đếm được | Nhận diện & Trang phục | Hành động & Giải phẫu | Quyết định | Thời gian (ms) | Lý do cụ thể |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `probe_clean_04_handover_ticket.jpg` (Run 2 cũ) | C1 Baseline | Mask 46/54 blur 36px | 2 (1 bị cắt) | FAIL (lệch mắt xanh/hổ phách) | FAIL (không thấy trao vé) | **LOẠI** | 12,150 | Nhiễm màu mắt Minh sang An qua biên 46–54%, góc quá cận cắt mất tay và vé |
| `c5_probe_04_handover_ticket.jpg` | C1 Lượt 1 | Mask mới 44/56 blur 16px | 2 | PASS (An 2 mắt hổ phách, Minh 2 mắt xanh) | FAIL (đứng thẳng, không thấy vé) | **LOẠI** | 13,766 | Diệt sạch lệch màu mắt nhờ biên 44/56 nhưng từ khóa hành động rơi cuối prompt |
| `c5_v2_probe_04_handover_ticket.jpg` | C1 Lượt 2a | Action-first 20 token đầu (seed 4301) | 2 | PASS | PARTIAL (nhiều thẻ vàng bay giữa) | **LOẠI** | 13,037 | Hai tay chạm nhau nhưng xuất hiện nhiều mảnh vé trùng lặp |
| `c5_v2_probe_04_handover_ticket_s4302.jpg` | C1 Lượt 2b | Action-first + IP 0.22 (seed 4302) | **2** | **PASS** (An áo vàng mắt hổ phách, Minh áo xanh mắt xanh) | **PASS** (2 tay trao trực tiếp 1 vé đồng giữa khung) | **ĐẠT** | 11,110 | Đúng người, đúng mắt, rõ hành động trao chiếc vé đồng |
| `probe_clean_05_embrace_no_split.jpg` (Run 2 cũ) | C2 Baseline | Không chặn băng má | 2 (1 quay lưng) | PARTIAL | FAIL (2 miếng băng má thừa + 2 tay rối) | **LOẠI** | 13,900 | Băng dán thừa trên má An và rối tay áo vàng |
| `c5_probe_05_embrace_clean.jpg` | C2 Lượt 1 | Clean cheeks + single wrist neg | **2** | **PASS** (rõ nghiêng mặt cả An & Minh) | **PASS** (má sạch, 1 băng cổ tay trắng, tay tự nhiên) | **ĐẠT** | 15,556 | Khắc phục triệt để băng má và rối tay |
| `c5_probe_01_an_ticket.jpg` | C5 Probe 1 | Clean Forge ref | **1** | **PASS** (An áo vàng, 2 mắt hổ phách) | **PASS** (tay cầm vé đồng rõ) | **ĐẠT** | 31,123 (cold) | Đúng nhân vật và đạo cụ vé đồng |
| `c5_probe_02_minh_radio_offscreen.jpg` | C5 Probe 2 | Offscreen Minh excl. | **1** | **PASS** (chỉ có An, 0 Minh) | **PASS** (bộ đàm đen trước mặt, 1 mình) | **ĐẠT** | 11,321 | Không kéo Minh vào khung khi nói qua radio |
| `c5_probe_03_clock_no_human.jpg` | C5 Probe 3 | `ipScale=0` object | **0** | **PASS** (0 người/mặt) | **PASS** (đồng hồ đồng cổ) | **ĐẠT** | 12,748 | Đúng vật thể không dính mặt người |
| `c5_probe_06_flashback_uninjured.jpg` | C5 Probe 6 | Flashback `storyTime < injury` | **1** | **PASS** (An mỉm cười ánh nắng) | **PASS** (2 cổ tay trần không băng) | **ĐẠT** | 11,111 | Không rò thương tích tương lai về hồi tưởng |
| `c5_trio_pass1/2_s4333..4336` | C3 Lượt 1 | txt2img + fixed column refine | 3,1,2,2 | FAIL (sai vị trí, 1 ảnh chia đôi) | FAIL | **LOẠI (4/4)** | 23,019 TB | Pass 1 txt2img ngẫu nhiên rơi người nên Pass 2 refine cột cố định không sửa được bố cục |
| `c5_v2_trio_harmonized_s4333..4336` | C3 Lượt 2 | Layout-First + naive alpha (`minC>228`) | 3,3,3,3 | PARTIAL (mặt Minh bị trong suốt) | FAIL (lộ phản chiếu xanh lên mặt Minh) | **LOẠI (4/4)** | 7,051 TB | Ngưỡng tách nền trắng ăn nhầm da mặt sáng của Minh |
| `c5_v3_trio_s4333.jpg` | C3 Lượt 3 | Exterior BFS flood-fill + bottom-anchor + Img2Img 0.54 | **3** | **PASS** (An vàng / Minh xanh / Hải xám có râu+mũ) | **PASS** (0 loang màu, 3 mặt nét; kiểu bust/poster) | **ĐẠT** | 28,388 (cold) | Đủ 3/3 người & đúng 3 trang phục (ghi rõ giới hạn kiểu bán thân khi không có ControlNet) |
| `c5_v3_trio_s4334.jpg` | C3 Lượt 3 | nt | **3** | **PASS** | **PASS** | **ĐẠT** | 8,005 | Đủ 3/3 người, 0 loang màu, 0 chia cột |
| `c5_v3_trio_s4335.jpg` | C3 Lượt 3 | nt | **3** | **PASS** | **PASS** | **ĐẠT** | 7,807 | Đủ 3/3 người, 0 loang màu, 0 chia cột |
| `c5_v3_trio_s4336.jpg` | C3 Lượt 3 | nt | **3** | **PASS** | **PASS** | **ĐẠT** | 7,765 | Đủ 3/3 người, 0 loang màu, 0 chia cột |

## 2. Kết Luận Cổng Nhanh C5 & Chi Phí Thời Gian Thực

- **6/6 Hard Probes đạt** (trong `<= 2` lượt sửa mỗi khung; tổng thời gian thực kể cả 2 lượt bỏ của C1: `(31.1 + 11.3 + 12.7 + 13.8 + 13.0 + 11.1 + 15.6 + 11.1)s / 6 = 19.95s/khung đạt` có gồm cold start 20s; tính ấm không gồm cold start đầu tiên: **`16.6s/khung đạt`** cho lô thử khó có lượt bỏ).
- **4/4 cảnh Trio (`4333..4336`) đạt đủ đúng 3 người & 3 trang phục tách biệt** nhờ Layout-First Harmonization (`7,86s` ấm/khung, `0` loang màu áo vàng, `0` chia dải dọc).
- **Giới hạn kỹ thuật ghi nhận trung thực (C5):** Không cài thêm trọng số ControlNet/OpenPose nên Layout-First dùng chân dung bán thân cho khung 3 người đối mặt/hội thoại (tạo cảm giác bố cục áp-phích/bán thân đồng dạng giữa các seed thay vì toàn thân hành động tự do). Cần bổ sung full-body character sheet hoặc ControlNet OpenPose ở phiên bản sau nếu muốn 3 nhân vật toàn thân hành động phức tạp.
