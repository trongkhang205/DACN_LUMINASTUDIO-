# Hồ sơ nghiệm thu G09 · P1 · Studio Cơ bản và Nâng cao

- **Thời gian:** 24/12/2026
- **Bản dựng QA cô lập:** `web-I4q22t` (`Build e4a6Ew_upnhxtD20GLEOx`) tại `backups/20261224_110512_7a2ef187da/web-I4q22t`, cổng `http://127.0.0.1:3098`
- **Thiết bị:** Windows, RTX 4060 Laptop 8GB VRAM, 16GB RAM

## 1. Thay đổi đã triển khai

1. **Mô hình dữ liệu dùng chung & ước lượng ảnh hưởng ([creation-mode.ts](../../../src/lib/studio/creation-mode.ts)):**
   - Khai báo `StudioExperienceMode` (`"basic" | "advanced"`), `BASIC_WIZARD_STEPS` (4 bước: *Ý tưởng / Nguồn → Nhân vật → Kiểu truyện & Độ dài → Xem trước & Tạo*) và `STUDIO_ACTION_DEFINITIONS` phân biệt rõ 6 hành động: **Lưu nháp**, **Tạo trang**, **Viết tiếp**, **Tiếp tục tác vụ**, **Kết thúc Chap**, **Xuất bản** (kèm cờ cảnh báo ghi đè `warnsOnOverwrite`).
   - Hàm thuần `buildCreationRequestPayload` bảo đảm chế độ Cơ bản và Nâng cao sinh **cùng một payload gửi** khi không thay đổi thiết lập.
   - `listActiveAdvancedOverrides` liệt kê các thiết lập nâng cao đang còn hiệu lực (Seed riêng, chất lượng Nháp/Siêu Nét, tắt tự chỉnh độ phân giải, biên kịch Offline 4B) khi quay về Cơ bản mà **không tự thay đổi giá trị đã chọn**.
   - `resetAdvancedScope` đặt lại theo phạm vi (`seed`, `quality`, `all_advanced`) thay vì xóa sạch cả bản nháp.
   - `estimateCreationImpact` giải thích bằng tiếng Việt dễ hiểu tác động của lựa chọn hiện tại đến số khung, thời gian ước tính, chất lượng và nơi lưu.
2. **Giao diện tóm tắt & chuyển chế độ ([CreationSummary.tsx](../../../src/components/studio/CreationSummary.tsx)):**
   - Thanh chuyển `Cơ bản` / `Nâng cao` (`role="tablist"`), giữ nút quay lại/tiếp ở mọi bước Cơ bản, giải thích 6 hành động + huy hiệu nơi lưu, hộp cảnh báo thiết lập nâng cao còn hiệu lực khi quay về Cơ bản, ô chỉnh Seed và nút đặt lại có phạm vi kèm xác nhận trước khi ghi đè ở chế độ Nâng cao.
   - Hỗ trợ màn hình hẹp `360px`, thu phóng `200%`, bàn phím, Light/Dark và `motion-reduce:transition-none`.
3. **Tích hợp vào xưởng sáng tác ([NovelToComicPanel.tsx](../../../src/components/studio/NovelToComicPanel.tsx)):**
   - Lưu đầy đủ `pageBaseSeed`, `scriptQualityMode`, `adaptiveResolution`, `targetPages`, `productionMode`, `selectedCastIds` vào `COMIC_DRAFT_KEY` để khôi phục nguyên vẹn sau khi tải lại trang.
   - Ẩn các khối thuật ngữ kỹ thuật (`Biên kịch AI`, `Chất lượng GPU`) khi ở chế độ Cơ bản trong khi vẫn giữ nguyên state dùng chung.

## 2. Kết quả cổng kiểm tra bắt buộc (Mục 6)

| Cổng kiểm tra | Lệnh | Mã thoát | Kết quả thực tế |
|---|---|---|---|
| TypeScript | `npx.cmd tsc --noEmit` | `0` | 0 lỗi |
| ESLint | `npm.cmd run lint` | `0` | 0 lỗi, 81 cảnh báo (giữ nguyên trần `<= 81`) |
| Vitest | `npx.cmd vitest run` | `0` | `51/51` tệp, `348/348` PASS (thêm 4 ca `src/__tests__/v40-g09.test.ts`) |
| Python AI (`:8001`) | `py_compile` + `unittest` | `0` | `21/21` tệp biên dịch sạch, `9/9` unit test OK |
| Python GPU (`:8002`) | `py_compile` | `0` | `2/2` tệp biên dịch sạch |
| Production Build QA | `v39-baseline.mjs --gates` | `0` | `web-I4q22t` (`e4a6Ew_upnhxtD20GLEOx`), `10/10` màn hình Chromium (`1366px` + `390px`) |
| E2E riêng G09 | `node scripts/qa/v40-g09.mjs 20261224_110512_7a2ef187da` | `0` | `V40 G09 E2E PASS` — Cơ bản mặc định, wizard 4 bước, bảng 6 hành động, nhập ý tưởng → chuyển Nâng cao → sửa Seed `551199` & Ultra → reload vẫn còn → quay về Cơ bản hiện đúng `basic-active-overrides` mà không đổi giá trị → đặt lại Seed theo phạm vi → 360px / zoom 200% / reduced-motion, 0 PageError, 0 HTTP 5xx |
| Nghiệm thu 3 vai trò | `node scripts/qa/v39-acceptance.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098` | `0` | Author + Reader + Admin PASS (`emptyPublishGuard: 422`) |
| Demo vĩnh viễn | Kiểm tra SHA-256 trước/sau | `0` | 2 bộ Demo (`348ce9d3...` và `77913623...`) giữ nguyên 100% |
| GPU sau dọn | `nvidia-smi` | `0` | `49°C / 0% / 296 MiB / 8188 MiB`, 0 tiến trình QA còn sót |

## 3. Ghi chú trung thực & Cách quay lui

- **Người thử mới thực tế:** Chưa có phiên đo tay trực tiếp với người dùng mới ở G09 (nhóm người mới 5 người sẽ được ghi nhận minh bạch tại G11). Số bước tìm nút tạo trong luồng Cơ bản đã rút gọn thành 4 bước tuần tự rõ ràng trên cùng một panel.
- **Cách quay lui:** Loại bỏ import `<CreationSummary />` trong `NovelToComicPanel.tsx` và xóa 3 tệp mới (`src/lib/studio/creation-mode.ts`, `src/components/studio/CreationSummary.tsx`, `src/__tests__/v40-g09.test.ts`); không có thay đổi schema DB hay migration.
