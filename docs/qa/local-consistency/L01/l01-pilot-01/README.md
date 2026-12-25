# L01 · Thí điểm Lumina Local trên 30 ca

Ngày 23/12/2026. Đang làm L01, chưa quyết định đổi mặc định. [Kế hoạch](../../../../superpowers/plans/2026-12-23-lumina-local-consistency.md).

## Kiểm kê trước phiên

- Nhánh v38-chapter-production, HEAD `47bc54680e53d64f754c1232d41c361c5bbab3f4`. Git ban đầu có 667 A, 32 MM, 97 M staged, 5 M chưa staged, 37 AM và 125 mục chưa theo dõi. Không dùng HEAD đơn lẻ làm bản sao của thư mục hiện tại.
- Ollama 0.40.25, driver 617.71. D trống khoảng 233 GiB, RAM trống 4,63 GiB theo Node. GPU trước phép thử 1.057 MiB, 0%, 51°C. Không có model nạp sẵn, không có job render dang dở trong SQL tại lúc kiểm tra.
- `scripts/windows/lumina.ps1` trỏ Ollama qua relay 18093. `scripts/windows/gpu_host.py` giữ gpu_slot cho POST rồi gọi Ollama :11434. Khóa mặc định của `ai-service/gpu_gate.py` tại LocalAppData/Lumina/gpu. Test bằng khóa tạm riêng, xác nhận luồng thứ hai đợi và marker pending chặn công việc. Không đụng khóa thật. Chưa kiểm chứng biến môi trường của mọi tiến trình đang chạy.
- 3 digest đầy đủ từ relay khớp tệp lịch sử. Chín ID en, zh, ja, ko, time, quantity, manga, voice, tags có cùng system và input. Cả 27 đều stop. Điểm check lịch sử lần lượt 6, 6 và 8 trên 9. Không chạy lại evaluate.mjs vì lệnh đó ghi đè tệp cũ.

| Model | SHA-256 tệp eval lịch sử |
|---|---|
| 4B | `7361cff45c3c949a8ede0eab85b5426719cc6a2dda8893f9fa6932d20ea13947` |
| V3 | `1d4c1f3de4ca855aff1138564e3e9232bde96cff3a78c9c4d652d05a6c80c101` |
| RC1 | `ca09d43b6e80d152092921571215d68770c0ccda09a42eb97a44a629fe81771d` |

## Kiểm kê đường gọi và khác biệt với phép đo

| Nơi gọi | Thiết lập đọc từ mã | Kết quả và rủi ro |
|---|---|---|
| src/app/api/translate/text/route.ts | askGemini, dịch đơn tối đa 2.048 token, phân tích 1.800. Chỉ vào nhánh AI khi ≤2.500 ký tự | Trả translatedText và provider qua callback, có thể trả NMT |
| src/app/api/studio/translate-bubbles/route.ts | askGemini, temperature 0,25, 140 token/bóng giới hạn 400–2.400 | Ghép ID, có nhánh dùng vị trí nếu thiếu ID. Kiểm tra pilot manga nghiêm hơn nhánh parser này |
| ai-service/translator.py | Gọi /api/chat qua get_ollama_base_url, temperature 0,15, num_predict 1.400 ở nhánh đã đọc | Chuyển kết quả sang bóng thoại. Cần đo riêng qua pipeline dịch ảnh |
| src/app/api/studio/novels/write/route.ts | askGemini, 0,65, 2.400 token, cloud_first, cloudBudgetMs 8.000 | Prompt có voice bible và đuôi chương, ghi StudioNovelChapter. Chưa gọi route có ghi |
| src/lib/gemini.ts | Văn bản mặc định 0,35, 4.096 context, timeout 35 s. AI_LOCAL_ONLY phải là chuỗi 1 | v39-release.mjs dùng true và cô lập mạng. Không tái dùng nguyên cấu hình này cho phép đo web local |
| scripts/v4/evaluate.mjs | Bài voice, tags qua Ollama trực tiếp. Pilot thêm storyboard với schema riêng | Chỉ chấm hợp đồng của bài thí điểm, chưa xác nhận tương thích mọi schema sản phẩm |

## Thiết kế và giới hạn

Dữ liệu tổng hợp UTF-8 trong `scripts/v4/consistency/pilot.jsonl`. Mỗi nhóm 5 ca. Kiểm tra trùng toàn chuỗi sau NFC, casefold và thu gọn khoảng trắng với train, valid và 9 ca cũ. Chưa xác nhận mọi dạng gần trùng. SHA-256 của tệp pilot nằm trong manifest từng phiên.

Sáu lượt l01-smoke-01 kiểm tra relay, không cộng điểm. Model đầu tiên đã dịch lẫn ngữ cảnh tham khảo. Tách phần này sang system trước khi chạy pilot, có test hồi quy. Model chỉ nhận hướng dẫn và input, không nhận đáp án.

Ba model chạy tuần tự qua cùng relay trong các vòng ABC, BCA, CAB. Cùng temperature 0,35, context 4.096, giới hạn 200 token, think false. Dỡ model giữa các khối. Tốc độ là tổng token sinh chia tổng thời gian giải mã. Độ trễ gồm cả lượt nạp, không bao gồm thời gian dỡ sau mỗi khối. Thử nghiệm này chưa đo p95 trên chương dài, đỉnh VRAM liên tục hay thời gian xếp hàng riêng.

## Kết quả thí điểm

| Phiên | Model | stop | Đúng cấu trúc | Giống nguyên văn cả ba lượt | p50 / p95 toàn yêu cầu | token/s |
|---|---|---:|---:|---:|---:|---:|
| 17, 42, 73 | 4B | 90/90 | 11/15 | 2/30 | 407 / 1.515 ms | 75,39 |
| 17, 42, 73 | V3 | 90/90 | 9/15 | 6/30 | 484 / 1.609 ms | 80,04 |
| 17, 42, 73 | RC1 | 90/90 | 14/15 | 8/30 | 422 / 1.578 ms | 77,56 |
| 42 × 3 | 4B | 90/90 | 12/15 | 30/30 | 406 / 1.500 ms | 80,18 |
| 42 × 3 | V3 | 90/90 | 9/15 | 30/30 | 406 / 1.422 ms | 79,50 |
| 42 × 3 | RC1 | 90/90 | 15/15 | 30/30 | 438 / 1.265 ms | 78,37 |

- 540 bản ghi hợp lệ theo ID. Có thêm một yêu cầu không đủ số đo trong phiên fixed, không cộng vào kết quả. Bộ đọc từ chối load_duration thiếu hoặc không hợp lệ sau dòng thứ 162. Ollama báo HTTP 200. Không lưu payload lỗi nên chưa phân biệt thiếu trường hay giá trị bất hợp lệ. Đã kiểm tra backend rảnh, resume bằng manifest cũ, thêm 108 dòng. Không dùng phiên gián đoạn để suy ra độ trễ liên tục.
- Vòng đổi seed mất khoảng 191 giây từ lúc bắt đầu yêu cầu đầu đến cuối yêu cầu cuối. Nếu 3.600 lượt đều ngắn như pilot, ngoại suy thô khoảng 43 phút. Chưa gồm chấm tay và chưa phản ánh sinh chương dài. Không so trực tiếp tốc độ với phép đo 128 token trước đó.
- pilot-11, 18/18 đầu ra hai vòng không dịch được ferry thành phà. 4B luôn dùng “xe buýt”, V3 lặp “xe điện thoại”, RC1 có lần dùng ô tô. Dù số giờ có thể đúng, sai phương tiện làm mất nghĩa.
- pilot-08, V3 gọi chị gái là “sư huynh” ở cả ba seed khác nhau. pilot-23, 4B đổi xe đạp xanh lá thành xanh dương trong cả ba seed. pilot-28, RC1 giữ nhan đề bốn tiếng “Cánh buồm bay trời” trong cả ba seed.
- 15 lượt cấu trúc/model/vòng chỉ là 5 ca × 3 lượt. Chưa xếp hạng đúng nghĩa, chưa đủ căn cứ thay model. Seed cố định giúp tái lập lỗi trên bộ mẫu này. Dùng phép so sánh nguyên văn như thông tin chẩn đoán, không thay thước đo đúng 3/3.

## Tái lập và chấm độc lập

Thư mục riêng `backups/v4/consistency/l01-pilot-01` và `l01-fixed-01` chứa manifest, attempts.jsonl và review. Tên phiên không tái sử dụng. Chỉ chạy phiên mới khi Ollama rảnh và relay đang quản lý GPU. Đặt tệp STOP trong thư mục phiên để dừng giữa hai yêu cầu. Trường hợp mất kết nối phải kiểm tra backend đã ngừng rồi mới resume. Không xóa marker khóa.

```powershell
.\ai-service\venv\Scripts\python.exe -X utf8 -B -m unittest discover -s scripts/v4/consistency -p "test_*.py"
.\ai-service\venv\Scripts\python.exe -X utf8 -B -m unittest discover -s scripts/qa -p "test_local_pilot_report.py"
.\ai-service\venv\Scripts\python.exe -X utf8 -B scripts/v4/consistency/suite.py
```

Lệnh chạy `scripts/v4/consistency/run.py --phase pilot --run-id <mã-mới>`, thay pilot bằng fixed để lặp seed 42. Chỉ thêm `--resume` với đúng mã, manifest, tệp dữ liệu và phiên bản mã chưa thay đổi. Phiên bản công cụ hiện chỉ phục vụ smoke, pilot và fixed. Chưa cho chạy dev/holdout.

Sau phiên đủ 270 lượt, chạy `scripts/qa/local_pilot_report.py <mã>` rồi chạy lại với `--sample`. Bước này đã thực hiện cho hai phiên. Mỗi phiên có 270 phiếu ẩn danh và 54 phiếu đối chứng chọn theo nhóm và model. Không chuyển tệp private-key hoặc nội dung thô của log cho người chấm. Không gửi tệp ra ngoài trong phiên này.

Người chấm thứ nhất dùng bản sao review/blind.json, lưu review/first.json. Người thứ hai dùng review/sample.json, lưu review/second.json. Điền reviewer, fidelity, naturalness, criticalFlags và note theo mục 2.3. Không sửa token hoặc câu gốc. Chạy lại lệnh báo cáo với `--check` để xem bất đồng. Công cụ này chỉ kiểm tra đồng thuận của hai lượt chấm, chưa tự động xác nhận đúng ngữ nghĩa. Đưa mọi lỗi nghiêm trọng còn tranh cãi ra đọc lại trước khi chốt.

## An toàn và kiểm chứng

- Hai DB QA cũ có khác biệt ở title, panelsJson, composedImageUrl và updatedAt của trang thứ hai theo thứ tự ID trong demo thứ nhất. Không chỉnh dữ liệu nguồn hoặc đồng bộ ngược. Tạo SQL COPY_ONLY, VERIFYONLY, DBCC CHECKDB và khôi phục sang `LuminaV39_QA_20261223_203304_947486cb3f`. Đã xác nhận 573 tệp, 552 tham chiếu tới 442 tệp riêng. Giữ lại backup, DB và thư mục QA riêng. Không chạy migration.
- Dấu kiểm hai demo trên nguồn trước và sau bằng nhau, khớp QA mới cả trước và sau khi chạy. Phạm vi theo V39 gồm project, pages, comicChapters, characters, novelChapters, loại views, likesCount, updatedAt cấp project. SHA-256 lần lượt là `98a8479be731723cba8b88fc8f990fd763ffd64824af3a317d130696521d6d8c` và `791fcbbd8a76a913516fa7554636326f88ec658d9732ab0a79228570faef2b63`. Ba eval lịch sử giữ nguyên SHA-256.
- Lệnh `node scripts/qa/v39-baseline.mjs 20261223_203304_947486cb3f --base-url http://127.0.0.1:3098 --gates`. Bản QA `backups/20261223_203304_947486cb3f/web-TLzvyv`, build `29wjxmYC8g3IJihZAWsHf`. tsc 0, Vitest 246/246 trong 35 tệp, lint 0 lỗi 88 cảnh báo, build 0. Có cảnh báo middleware cũ và cấu hình TLS SQL cục bộ. Không thay đổi cấu hình máy.
- Chromium kiểm tra đăng ký, đăng nhập và tạo dự án riêng trong QA. 6 trang × 2 kích thước đạt HTTP 200, tràn ngang 0, không ghi nhận lỗi trang. Trang dịch được kiểm tra bổ sung qua Playwright khi token QA khớp. Web QA tắt đường AI bên ngoài. Chưa kiểm thử 120 ca AI qua web.
- 14 test công cụ và 4 test báo cáo đạt. py_compile đạt 21 AI + 10 V4 + gpu_host + 2 script QA + 2 renderer. Đã quan sát kiểm thử lỗi trước khi thêm suite, score, runner, báo cáo, phân tách ngữ cảnh và ghi riêng số đo lỗi. Bản cập nhật cuối chỉ đổi công cụ thử. Nếu có số đo sai, lưu trường thời gian trong invalid.jsonl và dừng, không bịa số hay lưu câu trả lời vào nhật ký lỗi. Kiểm tra bằng backend giả. Hai manifest thật ghi phiên bản trước thay đổi này, không resume vào phiên đã kết thúc.
- Sau QA không còn model nạp, không còn listener 3098/8099. Web 3000 và relay 18093 vẫn hoạt động. GPU toàn máy 697 MiB, 4%, chưa đạt 0 MiB / 0%. Python 15064 và 12316 cùng Brave 38540, 38416 vẫn hiện trong nvidia-smi. Không kết thúc dịch vụ thật hoặc trình duyệt người dùng.

## Điểm tiếp tục

L01 chưa đóng. Cần người đọc thông thạo ngôn ngữ nguồn rà nghĩa và chấm đối chứng, duyệt cách chấm 30 ca trước khi khóa bộ 400 + 100. Chưa có số liệu 3.600 lượt, đánh giá theo họ, theo dõi đỉnh VRAM, phép thử nóng/lạnh chuẩn hoặc nghiệm thu kín. Không dùng pilot để đổi mặc định, chỉnh trọng số hay tự xác nhận L02. Khi mở rộng cần đưa những lỗi đã đọc vào nhóm hồi quy phát triển và giữ tách biệt tập kín.
