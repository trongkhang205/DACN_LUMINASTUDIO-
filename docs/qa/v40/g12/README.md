# Hồ sơ nghiệm thu G12 · P2 · Trợ lý hướng dẫn có căn cứ

- **Thời gian:** 24/12/2026
- **Bản dựng QA cô lập:** `web-WG6fjy` (`Build 3G4w-rspMNHFSRq7nNmSu`) tại `backups/20261224_110512_7a2ef187da/web-WG6fjy`, cổng `http://127.0.0.1:3098`
- **Thiết bị:** Windows, RTX 4060 Laptop 8GB VRAM, 16GB RAM

## 1. Thay đổi đã triển khai

1. **Bộ tra cứu & trả lời có căn cứ tại máy ([answer.ts](../../../src/lib/guide/answer.ts)):**
   - Tái sử dụng 100% danh mục `GUIDE_ARTICLES` của G10, chạy hoàn toàn cục bộ (`usedGpu: false`, `groundedLocally: true`, không thêm dịch vụ AI riêng, không gửi bản thảo/lịch sử/thông tin tài khoản).
   - Khớp theo cụm từ khóa tiếng Việt có biên từ (tránh va chạm âm tiết đơn như *hoàn tiền/hoàn tác*, *tín dụng/dung lượng*, *ngân hàng/hàng đợi*).
   - Xử lý đủ 5 trạng thái: `answered` (trả tóm tắt + tối đa 4 bước + mẹo khắc phục + nguồn + liên kết đã qua whitelist), `clarify` (hỏi lại kèm nút chọn chủ đề khi câu hỏi mơ hồ), `no_guidance` (từ chối trả lời câu ngoài phạm vi, 0 nút bịa), `role_restricted` (chặn hướng dẫn vượt quyền khách), `feature_disabled` (báo rõ khi `featureId` bị tắt).
2. **Giao diện trợ lý trên `/guide` ([GuideAssistant.tsx](../../../src/components/guide/GuideAssistant.tsx), [GuideCenterView.tsx](../../../src/components/guide/GuideCenterView.tsx)):**
   - Hiển thị huy hiệu *Tra cứu cục bộ · 0 GPU · Không gửi bản thảo*, trích dẫn nguồn bài gốc và nút hỏi lại nhanh khi câu hỏi thiếu ngữ cảnh.
3. **Bộ kiểm thử 40 câu hỏi chuẩn ([v40-g12.test.ts](../../../src/__tests__/v40-g12.test.ts)):**
   - 30 câu có đáp án (gồm không dấu, từ đồng nghĩa, lỗi thường gặp), 5 câu thiếu ngữ cảnh (`clarify`), 5 câu ngoài phạm vi (`no_guidance`), kèm ca kiểm tra vượt quyền khách (`role_restricted`) và tính năng đang tắt (`feature_disabled`).

## 2. Kết quả cổng kiểm tra bắt buộc (Mục 6)

| Cổng kiểm tra | Lệnh | Mã thoát | Kết quả thực tế |
|---|---|---|---|
| TypeScript | `npx.cmd tsc --noEmit` | `0` | 0 lỗi |
| ESLint | `npm.cmd run lint` | `0` | 0 lỗi, 81 cảnh báo (giữ nguyên trần `<= 81`) |
| Vitest | `npx.cmd vitest run` | `0` | `54/54` tệp, `359/359` PASS (thêm 4 nhóm / 40+ ca `src/__tests__/v40-g12.test.ts`) |
| Python AI (`:8001`) | `py_compile` + `unittest` | `0` | `21/21` tệp sạch, `9/9` unit test OK |
| Python GPU (`:8002`) | `py_compile` | `0` | `2/2` tệp sạch |
| Production Build QA | `v39-baseline.mjs --gates` | `0` | `web-WG6fjy` (`3G4w-rspMNHFSRq7nNmSu`), `10/10` màn hình Chromium |
| E2E riêng G12 | `node scripts/qa/v40-g12.mjs 20261224_110512_7a2ef187da` | `0` | `V40 G12 E2E PASS` — câu hợp lệ `answered` khi AI tắt, câu vượt quyền khách `role_restricted`, câu mơ hồ `"sửa"` `clarify`, câu ngoài phạm vi `no_guidance`, 0 PageError, 0 HTTP 5xx |
| Nghiệm thu 3 vai trò | `node scripts/qa/v39-acceptance.mjs 20261224_110512_7a2ef187da --base-url http://127.0.0.1:3098` | `0` | Author + Reader + Admin PASS (`emptyPublishGuard: 422`) |
| Demo vĩnh viễn | SHA-256 trước/sau | `0` | 2 bộ Demo giữ nguyên 100% |
| GPU sau dọn | `nvidia-smi` | `0` | `46°C / 0% / 294 MiB / 8188 MiB`, 0 tiến trình QA còn sót |

## 3. Cách quay lui

- Gỡ `<GuideAssistant />` trong `GuideCenterView.tsx` (giữ nguyên tìm kiếm G10) và xóa `src/lib/guide/answer.ts`, `src/components/guide/GuideAssistant.tsx`, `src/__tests__/v40-g12.test.ts`.
