# Bàn giao V40

Đọc [kế hoạch](../../superpowers/plans/2026-12-24-lumina-v40.md) cùng AGENTS.md. Làm trên thư mục hiện có, nhánh v38-chapter-production. Kho có nhiều thay đổi từ trước. Không reset, không thay vùng staging. Giữ tệp chưa commit khi đổi tài khoản.

## Điểm tiếp tục

Chạy `node scripts/qa/v40-status.mjs` tại gốc dự án để đọc tiến độ từ kế hoạch. Mỗi gói chỉ chuyển sang “Hoàn tất” khi đã qua cổng kiểm chứng và có README tương ứng. Khi chuyển tài khoản trên cùng máy, mở đúng thư mục này và yêu cầu tiếp tục từ ô đầu chưa đạt. Nếu chuyển máy thì cần chuyển cả các tệp mới chưa commit và dựng lại QA cô lập.

- 24/12/2026 · Đã thêm G14 trước khi triển khai. Bắt đầu G00, chưa ghi SQL. Tiếp theo kiểm tra điều kiện cô lập trước khi chạy QA.
- Sau mỗi bước cập nhật ô trong kế hoạch và thêm dòng cuối sổ gồm gói, bằng chứng, thao tác tiếp theo và tiến trình đang chạy. Dòng mới nhất là điểm tiếp tục. Không ghi mật khẩu, cookie hay nội dung .env.
- G00.1 đạt 9/9 Vitest tại src/__tests__/v40-g00.test.ts sau bước đỏ thiếu module. QA ID 20261224_110512_7a2ef187da, DB LuminaV39_QA_20261224_110512_7a2ef187da do công cụ V39 đặt tên, đã restore CHECKDB 573 tệp. Không restore lại. Tiếp theo tích hợp runner và ghi chỉ số.
- G00.2 đạt cho web · xem metrics.md, build 0UxFcUaHzZlpmswpDc_ZS. Cần đo AI riêng khi GPU rảnh.
- G00.3 · coverage.md có 166 tệp, 221 dòng phân công kiểm thử. Dùng v40-inventory.mjs để khởi tạo, không ghi đè bảng sau khi đánh giá.
- G00.4 · v40-g00.mjs dựng dữ liệu QA, kiểm tra Chromium 10/10, ảnh và DB gốc không đổi. Server QA đã đóng. Tiếp tục G00.5 đo GPU. Có Ollama ngoài phiên giữ 3.875 MiB, không tắt tiến trình của người dùng.
- 11:13 · G00.5 phần web đã đo, kiểm kê chốt 220 dòng sau loại middleware. Hai lần build và Chromium đạt, xem g00/README.md. Đang đợi VRAM tự trống trong phiên lệnh 13263 (đợi tối đa 650 giây từ 11:11). Kiểm tra trước khi chạy lại để tránh trùng. Lệnh và ID ở g00/README.md. Chưa đóng G00, chưa triển khai G01.
- 11:18 · Ollama ngoài phiên đã nhả VRAM, còn Brave. Bộ đo thực chạy tại backups/20261224_110512_7a2ef187da/gpu-E9Wlcy (phiên 31352). Phiên 13263 chỉ chờ GPU, runner có kiểm tra tránh chạy trùng khi đã lưu g00-complete.json. Xem frames.json và gpu.jsonl. Chỉ chuyển gói sau khi xác nhận tiến trình QA đã dọn.
- G00.5 đã lưu số đo web, ETag, ba ảnh, tải đọc, OCR và hàng đợi tại metrics.md. Không còn phiên QA.
- G00.6 đã đối chiếu g00/README.md. Xong cổng G00, còn Brave dùng GPU riêng. Tiếp theo G01.1 tái hiện lỗi đích lưu trên bản sao.
- G01.1 · tái hiện 8/8 lỗi trên web-RJmoAF. Xem g01/README.md. Đã đóng máy chủ. Tiếp theo thêm bộ phân giải đích.
- 11:30 · G01 đang chạy bộ cổng QA session 84123, web-Aptt2E. TSC 0, Vitest 260/260 và Python 4/4. Đã sửa kiểm tra đích, số thập phân, phiên sửa, luồng Canvas và nhãn trang. Đợi kiểm tra nhãn Chromium rồi chạy node scripts/qa/v40-g01.mjs 20261224_110512_7a2ef187da không thêm --before. Chưa đánh dấu các ô còn lại cho tới khi có bằng chứng.
- G01.2 · web-Aptt2E 8/8 đích đúng, 4/4 từ chối phiên cũ, 3/3 dự án bận. Cần sửa scroll 390px.
- G01.3 · POST và PATCH giữ 1,5, 5/5 Vitest G01. Không migration. Chờ kiểm tra hiển thị và hồi quy.
- G01.4 · Kiểm tra ghi đích, phiên đồng thời 200/409 rồi phục hồi 200, 3/3 chặn dự án bận. Xem g01/README.md.
- G01.5 · kiểm tra reader 1366 và 390, nhãn đầu/cuối đều đạt. Mở ảnh đầu 75,5/50,2 ms.
- G01.6 · web-uY3fYg mã 0, 260 Vitest, 4 Python, 10 màn hình, 3 vai trò. Không còn phiên chạy. Tiếp G02.1.
- G02.1 · đã viết v40-g02.test.ts cho 15 trang, số khung, mẫu sai và định dạng cũ. Đã chạy đỏ vì thiếu page-plan.ts. Tiếp G02.2.
- G02.2 · Đã thêm pagePlan v2 và đường cho dữ liệu cũ, 30/30 Vitest G02 + V38, tsc 0. Tiếp tục UI dự toán và duyệt.
- G02.3 · UI, Production, scriptPage và drawPage dùng chung kế hoạch. 9/9 test G02 kể cả ghép Sharp sáu ô. Hero được vẽ Ultra từ đầu nếu Hybrid, không cộng trùng bước. Chạy cổng session 73896 web-9Nze0a.
- G02.4 · web-9Nze0a 3 kiểu × 3 viewport, không tràn. Manga 75→76 và Webtoon 30→29→30. 269/269 Vitest. Tiếp kiểm tra ảnh ghép từng trang.
- G02.5 · Bộ ghép thật 45 trang/120 khung với ảnh màu và tọa độ mặt giả lập, ảnh JPG và thứ tự thoại đúng. Test riêng 11,324 s, tsc 0. Chưa phải render GPU 45 trang.
- G02.6 · web-WQxtjJ tất cả cổng đạt. Không còn tiến trình QA. G03.1 cần đối chứng 409 khi đưa Chap có trang vào luồng tạo mới.
- G03.1–G03.8 · đối chứng 409 trên web-WQxtjJ, sau đó hoàn tất AppendRequest, khóa (userId, requestId), checkpoint v2 operation='append', tách helper thuần client sang page-plan.ts, UI nối/tiếp tục/hủy giữ trang. web-KWfNN6 (build FsSwu9dZ6Vg4f3LPxFom_) đạt tsc 0, lint 0 (88 cảnh báo), Vitest 274/274 (40 tệp), Python 4/4, v40-g02.mjs và v40-g03.mjs mã 0 (15→20→30→33 đủ 3 kiểu, 133 pageNumber nguyên tử, 0 tiến trình QA còn chạy). Xem g03/README.md. Tiếp theo G04.1 tạo bộ nguồn 25 tình tiết v40-story.json và kiểm thử đỏ v40-g04.test.ts.

- 24/12 · G04.1–G04.6 có bằng chứng tại [g04/README.md](g04/README.md), 32/87 đầu việc. Bản web-IAAgMQ đạt 283/283 Vitest, Python 4/4, build, Chromium và worker với ảnh mẫu. 5 ca 4B phát triển, 1 bị cắt, không mở tập kín. Đã dọn tiến trình QA và đối chiếu demo. Tiếp theo G04.7 chờ người dùng xác nhận bản thử G04-duyet-thu.html (skill codex-agent-loop-orchestrator, human_qa_hold). Nếu có phản hồi cần sửa, chạy lại các cổng trước khi đóng G04. Chưa chuyển G05, không phát hành.

- human_qa: confirmed · 24/12 14:20 · Người dùng đồng ý tiếp tục. G04.7 đã đóng, 9/9 ca G04 chạy lại đạt. 33/87. Điểm tiếp tục G05.1, ca Canvas và xuất ảnh.

- 24/12 14:27 · G05.1–G05.2 · web-9gFukA kiểm chứng Canvas 860×1680, Vitest 287/287, Python 4/4, build 0, Chromium 3 vai trò. Tiếp theo G05.3 kiểm tra ảnh công khai và hoàn tác phiên.

- 24/12 14:33 · G05.3–G05.4 · web-684LTt đạt lưu, phục hồi hai chiều, hai tab 409, kéo ngoại tuyến, đăng xuất, cách ly tài khoản và giữ ảnh sau hai lần sửa nháp. Tiếp theo G05.5–G05.6 đối chiếu bản công khai bằng tài khoản độc giả.

- 24/12 14:38 · G05.5 đã đánh dấu, 38/87. Điểm tiếp tục G05.6 · human_qa_hold theo codex-agent-loop-orchestrator. [Bằng chứng và bản thử](g05/README.md). web-cUQcHu đạt mọi ca máy, kể cả rollback và độc giả đọc hai chương. Đã tắt QA, hai demo khớp. Khi người dùng duyệt G05-Canvas.html thì đánh dấu G05.6, đóng G05 và bắt đầu G06.1. Nếu cần sửa hãy chạy lại cổng. Chưa phát hành thật.
- 24/12/2026 · G05.6 · 38/87 · [Bản thử và kết quả mới](g05/README.md) web-DCJq3d. Đã kiểm tra hoàn tác sau khi ghi 2 ảnh và đối chiếu từng byte khi đọc. Đã dọn QA, demo khớp. Còn human_qa_hold từ lần trước, chờ người dùng duyệt Canvas hoặc ủy quyền đánh giá trước khi đóng G05 và chuyển G06.1.
- 24/12 · Người dùng ủy quyền tự duyệt các gói. G05.6 đạt theo web-DCJq3d, 39/87. Tiếp tục G06, không thay kết quả người thử bằng máy.
- 24/12 · G06 · 45/87 · [Hồ sơ](g06/README.md) · web-SFEo3u, 331/331 Vitest, 7/7 Python, 10/10 Chromium, giữ gốc 10/20 trang khi phát lại do lỗi OCR hoặc dịch. Đã tắt QA. Tiếp tục G07.1.

- G07.1–3 · 48/87 · [Hồ sơ](g07/README.md). web-Xw9ALw, 337 Vitest, 7 Python, 10 màn hình và hai lượt G07 đạt. Đã dừng QA. Tiếp G07.4 đối chiếu 79 dòng còn lại, bắt đầu từ quyền nhập truyện và quản lý danh mục. Chưa chuyển G08.

- G07.4–5 · web-epcOND, [hồ sơ](g07/README.md), 50/87. Đã dọn QA. G08.1 đo lại đối chứng GPU và tải đọc.
- 24/12 · G08.1–G08.7 · 57/87 · [Hồ sơ](g08/README.md) · web-sxzbRd (build d38vf3MBow63b9i99V2lM), tsc 0, lint 0 (81 cảnh báo), 344/344 Vitest (50 tệp), 7/7 Python, v39-acceptance 3 vai trò PASS; cursor prefetch giảm p50 ~3,5× (19,8–26,6→5,8–7,2 ms), giữ thermal rest 1,5 s sau 23 khung đạt 82°C (gpu-WiLxv2), loại song song CPU và đổi FIFO vì không vượt dao động. GPU 48°C / 0% / 473 MiB, 0 tiến trình QA. Tiếp tục G09.1 (Studio Cơ bản và Nâng cao).

- 24/12 · G09.1–G09.5 · 62/87 · [Hồ sơ](g09/README.md) · web-I4q22t (build e4a6Ew_upnhxtD20GLEOx), tsc 0, lint 0 (81 cảnh báo), 348/348 Vitest (51 tệp), 9/9 Python, v40-g09.mjs PASS (Cơ bản 4 bước, 6 hành động, reload giữ nháp+seed, quay về Cơ bản không đổi giá trị nâng cao, đặt lại Seed theo phạm vi, 360px/200%/reduced-motion), v39-acceptance 3 vai trò PASS. GPU 49°C / 0% / 296 MiB, 0 tiến trình QA. Tiếp tục G10.1 (Trung tâm Lumina Guide và trợ giúp tại chỗ).
- 24/12 · G10.1–G10.5 · 67/87 · [Hồ sơ](g10/README.md) · web-zbbgU1 (build rWEqf9z67B9tSBiR6difs), tsc 0, lint 0 (81 cảnh báo), 352/352 Vitest (52 tệp), 9/9 Python, v40-g10.mjs PASS (10/10 nhóm bài khi AI tắt, tìm không dấu/đồng nghĩa, fallback gợi ý, HelpHint mở tab mới không mất nháp, Esc đóng, 360px 0 tràn ngang), v39-acceptance 3 vai trò PASS. GPU 47°C / 0% / 335 MiB, 0 tiến trình QA. Tiếp tục G11.1 (Hướng dẫn tương tác lần đầu và thử với người mới).
- 24/12 · G11.1–G11.4 · 71/87 · [Hồ sơ](g11/README.md) · web-42QeVb (build 4CNxBDgSFJgLW99ZJ2yNb), tsc 0, lint 0 (81 cảnh báo), 355/355 Vitest (53 tệp), 9/9 Python, sửa React #418 hydration trong PageTransitionShell khi bật prefers-reduced-motion, v40-g11.mjs PASS (5 lộ trình, Esc trả tiêu điểm, reload giữ trạng thái, 360px text_fallback), v39-acceptance 3 vai trò PASS; G11.5 giữ [ ] vì chưa có 5 người mới thử thực tế. GPU 47°C / 0% / 294 MiB, 0 tiến trình QA. Tiếp tục G12.1 (Trợ lý hướng dẫn có căn cứ).
- 24/12 · G12.1–G12.4 · 75/87 · [Hồ sơ](g12/README.md) · web-WG6fjy (build 3G4w-rspMNHFSRq7nNmSu), tsc 0, lint 0 (81 cảnh báo), 359/359 Vitest (54 tệp, bộ 40 câu hỏi chuẩn: 30/30 trả lời + 5/5 hỏi lại + 5/5 từ chối + chặn vượt quyền & tính năng tắt), 9/9 Python, v40-g12.mjs + v39-acceptance 3 vai trò PASS. GPU 46°C / 0% / 294 MiB, 0 tiến trình QA. Tiếp tục G13.1 (Nghiệm thu toàn hành trình và quay lui).
- 24/12 · G13.1–G13.5 · 80/87 · [Hồ sơ phát hành](release.md) · web-WG6fjy (build 3G4w-rspMNHFSRq7nNmSu), 359/359 Vitest, 9/9 Python, 81 lint warnings, v40-g03 (3 kiểu 15→20→30→33 + pause/resume + 133 trang nguyên tử) + v40-g07 (độc giả + quản trị) + v39-acceptance PASS, diễn tập cutover 697 ms / rollback 695 ms (`web-WG6fjy` ↔ `web-42QeVb`), demo nguyên vẹn, không tự phát hành production. GPU 47°C / 0% / 293 MiB, 0 tiến trình QA. Tiếp tục G14 (Tạo truyện thật 33 trang — Chuyến tàu lúc 0 giờ 17).
- 24/12 · G14.1–G14.6 · 86/87 (hoàn tất toàn bộ hạng mục kỹ thuật V40; chỉ giữ [ ] mục G11.5 chờ 5 người dùng thật đánh giá tính dễ dùng) · [Hồ sơ G14](g14/README.md) · Dự án QA riêng `817374c0-1f13-4e81-a0aa-8a0b5030c7c0` (*Chuyến tàu lúc 0 giờ 17*, `isPublic: false`), 2 nhân vật khóa (An, Minh), Chap 1 (15p, 144,96s) + Chap 2 (15p, 129,47s) + nối +3p có PAUSED/RESUME tại trang 31 (28,46s) = 33 trang SDXL Animagine XL 4.0 thật, bảo toàn 30 trang đầu 100%, sửa bóng thoại trang 15 có ảnh trước/sau, đỉnh VRAM 6438 MiB / đỉnh nhiệt 78°C / 0 retry / 0 OOM, Chromium 1366px & 390px 33/33 ảnh sạch, 2 bộ Demo vĩnh viễn nguyên vẹn. GPU sau dọn 56°C / 1% / 144 MiB, 0 tiến trình QA. Sẵn sàng chờ người dùng duyệt phát hành.
