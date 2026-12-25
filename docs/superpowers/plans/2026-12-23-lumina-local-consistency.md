# Kế hoạch triển khai tính nhất quán đầu ra của Lumina Local · 23/12/2026

> Dành cho người triển khai. Dùng skill `executing-plans` để thực hiện tuần tự từng bước. Chỉ đánh dấu [x] sau khi có bằng chứng. Đang thực hiện L01. Xem [hồ sơ thí điểm](../../qa/local-consistency/L01/l01-pilot-01/README.md).

**Mục tiêu** Đo khả năng trả lời đúng nhiều lần, cải thiện dịch thuật và nối chương, chọn phiên bản theo bằng chứng mà vẫn vận hành được trên RTX 4060 Laptop 8 GB.

**Kiến trúc** Tách phép đo trực tiếp qua Ollama khỏi phép đo toàn tuyến qua web. Giữ một bộ ca cố định, thay một yếu tố mỗi thí nghiệm. Áp dụng lần lượt cấu hình sinh, kiểm tra đầu ra, bộ nhớ và cuối cùng mới cân nhắc thay trọng số.

**Công nghệ** Windows PowerShell, Next.js 16.5.1, React 19, TypeScript, Vitest, Python, Ollama, Prisma 5.22, SQL Server, Chromium.

**Tài liệu gốc** Đọc [kế hoạch V4](../../KE_HOACH_TRAIN_LUMINA_V4_VA_LORA.md), [quy trình QA V39](2026-12-23-lumina-v39.md) và [quy tắc dự án](../../../AGENTS.md). Mã L01–L06 độc lập với số gói V38/V39. Kế hoạch này chỉ điều phối nhánh AI văn bản.

## 1. Phạm vi và giới hạn chung

- Giữ mặc định `lumina-story:4b`. So với `lumina-story:4b-v3` và `lumina-story:4b-v4-rc1`. Giữ nguyên alias, tệp GGUF, adapter và checkpoint gốc. Ghi digest đầy đủ mỗi phiên.
- Máy có 16 GB RAM. Chỉ một tác vụ GPU trên toàn máy theo khóa chung. Không chạy train, render, OCR GPU và benchmark cùng lúc. Tôn trọng `ollama.pending`, không xóa khóa hoặc kết thúc tiến trình của người dùng. Không tự khởi động server dự phòng nếu sai kho model.
- Web thật :3000, AI :8001, renderer :8002, Ollama :11434. Cô lập bản build, SQL, uploads và tài khoản QA theo V39. Web QA :3098, AI QA :8099. Xác minh cổng relay thực trước khi chạy. Mọi mẫu thử dùng dữ liệu tổng hợp, khóa đường ra cloud trong phép đo local.
- Cấm ghi vào hai demo `348ce9d3-e705-4555-ae68-16de7b09b625` và `77913623-5454-4f11-a7e6-a581d3ba68a6`. Đối chiếu dấu kiểm nội dung, liên kết và ảnh trước/sau. Dừng nếu đích QA trùng nguồn.
- Không thay renderer. Giữ SDXL ≥0,52 MP, chỉ cache text `prompt_embeds` trên CPU, cấm cache mask IP-Adapter. Nếu cần hiển thị lỗi giữ #E91E8C / #0B0D17, `@layer base`, `motion/react`.
- Không triển khai thay đổi web thật, dịch vụ trả phí hay xuất dữ liệu ra ngoài trong giai đoạn thử. Không gộp huấn luyện LoRA ảnh vào kế hoạch này.

### Mốc đã biết và giới hạn suy luận

| Bằng chứng | Điều cần quyết định |
|---|---|
| 27/27 đầu ra cũ kết thúc bằng stop. Kiểm tra tự động 4B 6/9, V3 6/9, RC1 8/9. RC1 dịch midnight thành “đêm giữa tháng” | Tách kiểm tra định dạng và nghĩa. Giữ 9 ca cũ làm hồi quy công khai, loại khỏi 500 ca mới |
| candidate02 hoàn tất 630/630, RC1 từ bước 560 | Không tiếp tục train từ 630 theo quán tính. So sánh checkpoint trên tập phát triển nếu có lý do |
| 5 lượt 128 token sau nạp đạt 61,94 tok/s với 4B, 60,39 với RC1. Lượt đầu RC1 từng 37,959 s rồi 6,808 s | Đo riêng thời gian nạp, xử lý đầu vào, sinh, xếp hàng và toàn tuyến. Chưa có kết luận về tải dài |
| 9 lượt dịch web hợp lệ trên 4B. Cùng câu có lần trả “lâu đài đèn lighthouse”, lần khác đúng danh từ. Hai lượt lỗi mã hóa đã loại | Chạy thử Unicode trước suy luận. Đánh giá mốc giờ và từ chỉ vật riêng |
| `src/lib/gemini.ts` chờ văn bản 35 s, `src/app/api/studio/novels/write/route.ts` yêu cầu tối đa 2.400 token và ưu tiên cloud trừ chế độ local-only | 2.400 / 60 ≈ 40 s chỉ cho sinh. Kiểm tra timeout và model thật theo từng route |
| Web health đọc model_ready, AI Service trả ollama_ready | Sửa phép đo sẵn sàng theo từng dịch vụ. Kiểm tra sinh thật tách khỏi health |

Các điểm 6,5/10 và 9/10 trong trao đổi chỉ là nhận định. Thay bằng tỷ lệ ca đạt có mẫu số, khoảng bất định và ví dụ sai. Tất cả ngưỡng bên dưới là đề xuất cần khóa trước khi xem kết quả.

### Năm rủi ro phải có ca kiểm tra

| Rủi ro | Kỳ vọng | Bước |
|---|---|---|
| JSON hợp lệ nhưng đảo original/translated hoặc đảo phủ định cả ba lần | Tính sai nghĩa dù đầu ra giống hệt | L01.3, L03.1 |
| Chuỗi Trung/Nhật bị đổi thành dấu hỏi, tên Latin hợp lệ bị xóa | Chặn lỗi truyền, giữ nguyên tên được phép | L01.2, L03.1 |
| Web báo thành công sau fallback hoặc sau khi máy khách hết giờ | Phân biệt provider, không chạy chồng hoặc ghi chương lỗi | L02.2, L03.2 |
| Chèn chương 1.5 hoặc sửa chương 2 làm lộ tình tiết chương 3 | Dựng lại đúng phạm vi và nguồn, không lẫn dự án | L04.1–2 |
| Mất điện giữa lượt, checkpoint nhầm tập dữ liệu, GPU còn bận | Phục hồi theo manifest, tránh tính trùng và ghi đè | L01.4, L05.2, L06.3 |

## 2. Thiết kế phép đo trước khi sửa

### 2.1. Bộ 500 ca độc lập

Tạo 400 ca phát triển và 100 ca nghiệm thu niêm phong. Tách theo họ tình huống, nhân vật, cốt truyện và mẫu câu trước khi viết biến thể. Chỉ mở tập nghiệm thu một lần sau khi khóa ứng viên ở L06. Tập valid khi train là tập thứ ba riêng biệt.

| Nhóm | Phát triển | Nghiệm thu | Phân bổ tổng và tiêu chí bắt buộc |
|---|---:|---:|---|
| Dịch | 96 | 24 | EN/ZH/JA/KO mỗi ngôn ngữ 30. Đúng nghĩa, không sót câu, không tự thêm sự kiện |
| Tên và xưng hô | 64 | 16 | 20 bí danh, 20 quan hệ vai vế, 20 đổi người nói, 20 thuật ngữ. Đúng người và chiều xưng hô |
| Dữ kiện | 64 | 16 | 20 giờ/ngày, 20 số lượng/đơn vị, 20 phủ định, 20 kết hợp. Đúng chủ thể, phạm vi và giá trị |
| Nối chương | 64 | 16 | 20 thương tích, 20 đồ vật, 20 vị trí, 20 trình tự. Mỗi ca có lịch sử, yêu cầu viết và dữ kiện cấm tiết lộ |
| Dữ liệu có cấu trúc | 56 | 14 | 20 manga, 20 storyboard, 15 voice, 15 tag cảnh. Đúng schema thực và nghĩa |
| Lặp và tuân thủ | 56 | 14 | 20 lặp đoạn, 20 bố cục, 15 độ dài, 15 chỉ dẫn nhiều điều kiện. Có ca điệp ngữ hợp lệ |
| **Tổng** | **400** | **100** | **500 ca, mỗi ca một nhóm chính** |

Trong 400 ca chọn 30 ca thử đường chạy, mỗi nhóm 5. Chọn sẵn 120 ca đại diện để sàng lọc thay đổi, mỗi nhóm 20, bao gồm 30 ca trên. Không cộng các lượt sàng lọc vào kết quả chính.

### 2.2. Giao diện dữ liệu và mẫu chấm

Tệp mới dự kiến trong `scripts/v4/consistency/`. Lưu dữ liệu cục bộ ngoài Git ở `backups/v4/consistency/<suiteId>/`. Mỗi dòng UTF-8 có một đối tượng. Tách đáp án khỏi thông điệp gửi model.

```json
{"id":"demo-time-01","family":"rail-demo","group":"facts","task":"translate","lang":"en","input":"The train left at 9:15 p.m., not at 9:50 p.m.","context":[],"must":["train","departed@21:15","not_departed@21:50"],"forbid":["passenger_as_subject"],"rubricVersion":1}
```

Đây là ca minh họa đã biết, không đưa vào tập mới. Chấp nhận “9 giờ 15 tối” và “21h15”. Câu “tàu rời ga lúc 21h50 chứ không phải 21h15” có đủ số nhưng sai quan hệ. Câu “hành khách rời ga…” sai chủ thể.

| Bản ghi | Trường tối thiểu |
|---|---|
| manifest.json | runId, suiteId, split, hash dữ liệu và prompt, digest model, phiên bản Ollama, mã nguồn và thay đổi chưa commit, tokenizer, options, thứ tự chạy, GPU, thời điểm, phiên bản bộ chấm |
| attempts.jsonl | runId, caseId, repeat, seed, attempt, provider thực, requestId, HTTP, done_reason, prompt_eval_count, eval_count, load_ms, prompt_ms, decode_ms, wall_ms, queue_ms nếu đo được, peak_vram_mib, outputRef, error |
| grades.jsonl | khóa lượt, verdict, criticalFlags, factsMatched, factsRequired, schemaPass hoặc null, fidelity, naturalness, reviewer, note |
| summary.json | số yêu cầu dự kiến/thực, thiếu, lỗi, điểm từng nhóm, lần đầu/sau sửa, p50/p95, số ca thắng/thua/hòa, quyết định |

### 2.3. Cách tính và điều kiện quyết định

- Mỗi ca chạy ba lần với seed 17, 42, 73 theo cùng thứ tự cho các model. Giữ nguyên các tham số khác theo nhiệm vụ. Thêm phép kiểm tra riêng lặp seed 42 ba lần trên 30 ca để phát hiện dao động môi trường. Khi temperature bằng 0 ghi rõ giới hạn của phép đổi seed.
- Điểm nghĩa 0 nếu sai dữ kiện quan trọng, 1 nếu thiếu ý, 2 nếu đủ ý. Tự nhiên 0 nếu khó hiểu, 1 nếu hiểu được nhưng gượng, 2 nếu tự nhiên. Một lượt đạt khi nghĩa 2, tự nhiên ≥1, đủ ràng buộc, đúng schema nếu có và không lỗi vận hành. Với JSON thuần, bỏ tiêu chí văn phong nếu không có câu văn.
- **Đúng ổn định** = số ca đạt cả 3/3 và giữ cùng dữ kiện bắt buộc / tổng ca. Cho phép khác văn phong. Báo riêng số ca sai cả ba, đúng 1/3, 2/3, đúng 3/3 nhưng mâu thuẫn. Ví dụ 8 ca đạt ổn định trong 10 ca cho 80%, dù 28/30 lượt có thể đạt.
- Timeout, fallback ngoài local, cắt dở, thiếu đầu ra tính trượt lượt. Lỗi công cụ hoặc sai digest làm vô hiệu cả khối bị ảnh hưởng, giữ dấu vết và chạy lại đúng khối. Thiếu đánh giá thủ công thì ghi chờ chấm, chưa ra quyết định.
- Tách tỷ lệ đúng ngay lần đầu khỏi sau sửa, tỷ lệ phải sửa, sửa hỏng câu đúng và chi phí tăng. Không dùng kết quả sau sửa để nâng điểm model thô.
- Chấm ẩn tên model, đảo thứ tự, có người đọc thông thạo ngôn ngữ nguồn rà các ca ngữ nghĩa. Chấm đôi tối thiểu 20% phân tầng và mọi ca bất đồng về lỗi nghiêm trọng. Nếu đồng thuận dưới 90%, hiệu chỉnh hướng dẫn trên tập phát triển và chấm lại nhóm liên quan. Không dùng chính model dự thi làm giám khảo duy nhất.
- Tốc độ sinh = tổng eval_count / tổng eval_duration tính bằng giây. Độ trễ lấy p50, p95 theo nhóm và trạng thái nạp. Nêu cỡ mẫu, báo từng lượt khi n < 20. Báo riêng thời gian bị timeout. Đo đỉnh VRAM toàn máy mỗi 500 ms và mức nền, không coi lượng cấp phát Ollama là đỉnh toàn máy.
- So sánh ghép cặp trên cùng caseId. Ước lượng khoảng 95% của chênh lệch bằng 10.000 lần lấy mẫu lại theo họ tình huống trong nhóm, seed cố định. Ba lần sinh không phải ba ca độc lập. Nếu khoảng còn bao gồm 0, ghi chưa đủ bằng chứng và giữ mặc định.

## 3. Trình tự thực hiện

Mỗi mục có đầu ra kiểm chứng riêng. Tệp không có trong cây mã hiện tại là tệp dự kiến tạo. Mọi đường dẫn tính từ gốc dự án. Với mỗi thay đổi mã, viết ca lỗi trước, chạy đúng tệp test và xác nhận thất bại vì lý do dự kiến, sửa tối thiểu, chạy lại rồi đọc diff. Ghi lệnh, kết quả đỏ/xanh và mã phiên vào hồ sơ. Đóng từng gói theo mục 4 trước khi sang gói kế tiếp.

### L01 · Đường chuẩn và công cụ đo

**L01.1 · Kiểm kê chỉ đọc**

- [x] Ghi `git status --short`, `git rev-parse HEAD`, `ollama list`, `ollama ps`, phiên bản driver, dung lượng đĩa, RAM khả dụng và GPU. Tách thay đổi người dùng có sẵn khỏi thay đổi QA.
- [x] Đọc ba tệp `backups/v4/*-eval.json`, so 9 ID, digest, prompt, kết thúc và điểm 6/6/8 trên 9 ca mỗi model. Lưu checksum. Không chạy lại `scripts/v4/evaluate.mjs` tại chỗ vì nó ghi đè tệp theo tên model.
- [x] Lập bảng route → hàm → prompt → giới hạn → provider → cách lưu cho dịch văn bản, bóng thoại, viết chương, giọng và tag. Đối chiếu `src/lib/gemini.ts`, `src/app/api/translate/text/route.ts`, `src/app/api/studio/translate-bubbles/route.ts`, `src/app/api/studio/novels/write/route.ts`, `ai-service/translator.py`. Đánh dấu tác vụ chỉ có trong bộ eval.
- [ ] Xác minh relay `scripts/windows/gpu_host.py` dùng cùng thư mục khóa với `ai-service/gpu_gate.py`. Nếu gửi qua relay thì để relay giữ khóa. Nếu gọi trực tiếp Ollama QA thì dùng một tiến trình Python giữ gpu_slot cho khối đo. Không khóa hai lần. Thử yêu cầu giả đợi đến khi nhả khóa.

**L01.2 · Xây bộ dữ liệu**

- [x] Tạo `scripts/v4/consistency/suite.py` với `validate_suite(path, train_paths) -> dict` và `scripts/v4/consistency/test_suite.py`. Kiểm tra trùng ID, lệch phân bổ, thiếu đáp án, tên nguồn không rõ và rò họ dữ liệu giữa các tập.
- [x] Đọc UTF-8 nghiêm ngặt, so chuỗi và số ký tự sau vòng ghi/đọc JSON cho “Đừng đi”, “七時半”, “从来没有”, “안녕”. Tạo mẫu sai mã hóa để chứng minh dừng trước khi gọi GPU. Giữ dấu hỏi hợp lệ trong hội thoại.
- [ ] Chuẩn hóa Unicode NFC và khoảng trắng khi dò trùng. So với train, valid, 9 ca lịch sử và các biến thể chung mẫu. Rà thủ công cặp gần giống, thay ca trùng trước khi khóa. Nếu thiếu dữ liệu train đời cũ ghi giới hạn này.
- [ ] Soạn và duyệt 30 ca trước, sau đó đủ 500. Mỗi ca có dữ kiện bắt buộc, ví dụ được chấp nhận, lỗi nghiêm trọng và nguồn hợp lệ. Tách đáp án, đóng băng manifest và chỉ cho lệnh nghiệm thu đọc tập kín.

**L01.3 · Bộ chấm**

- [ ] Tạo `score.py` với `grade_attempt(case, result) -> dict`, `summarize(rows) -> dict`, cùng `test_score.py` trong thư mục trên. Test 3 đúng khác câu chữ, 3 sai y hệt, 2 đúng 1 timeout, ca thiếu lượt, kết quả sửa trùng ID.
- [ ] Dùng bộ chấm 9 ca cũ như đối chứng. Bổ sung cặp đảo vai, sai nửa đêm, đúng số sai phủ định, nhầm chìa khóa thành nhẫn, mất ID và sai ngôn ngữ. Chuyển trường hợp không chắc cho người chấm, không tự nhận đúng bằng regex.
- [ ] Xuất bảng chấm ẩn danh và tệp ghép ID riêng. Test đảo vị trí A/B không đổi điểm tổng và trạng thái chưa chấm không bị tính đạt.

**L01.4 · Chạy, dừng và tiếp tục**

- [ ] Tạo `run.py`, `test_run.py` cùng thư mục. Giao diện dự kiến `run.py --suite <path> --models <names...> --phase pilot|dev|holdout --run-id <id> [--resume]`. Mặc định từ chối holdout nếu thiếu manifest quyết định đã khóa. Từ chối đích ngoài local.
- [ ] Test backend giả trả HTTP lỗi, thiếu duration, model sai, dừng giữa dòng, mất kết nối khi đang sinh, `done_reason=length`. Lưu append-only, flush từng lượt. Khóa duy nhất gồm runId, digest, caseId, repeat, attempt. Resume chỉ tiếp tục khi manifest trùng và backend đã xác nhận nhàn rỗi.
- [x] Chạy `.\ai-service\venv\Scripts\python.exe -m unittest discover -s scripts/v4/consistency -p "test_*.py"`. Xác nhận toàn bộ test qua trước khi cấp GPU.
- [x] Đo tải lạnh ba lần/model bằng cùng câu giới hạn 128 token, xác nhận đã dỡ trước từng lần. Sau mỗi tải lạnh đo 5 lượt nóng, không tính vào điểm chất lượng. Giữ context 4.096, think false, ghi tệp cấu hình và nhiệt độ. V3 kết thúc sớm 10/15 lượt nóng.
- [x] Chạy 30 × 3 × 3 = 270 lượt pilot. Lặp seed cố định riêng 270 lượt. Chia theo vòng model ABC, BCA, CAB để cân bằng thứ tự. Dỡ model khi chuyển khối. Điều tra ngay nếu mất dữ kiện đầu vào, có OOM, sai provider hoặc lỗi tiếp diễn.
- [ ] Ước tính tổng thời gian từ trung bình từng nhóm × số ca × số lượt × số model cộng thời gian chuyển model và chấm tay. Ví dụ nếu trung bình 5 s thì riêng 3.600 lượt khoảng 5 giờ. Báo ước tính mới từ pilot trước khi chạy dài.
- [ ] Chạy 400 × 3 × 3 = 3.600 lượt chính thức, không trộn pilot. Dùng cùng prompt, seed, context và giới hạn theo nhiệm vụ cho cả ba model. Soạn bảng 10 lỗi gây thiệt hại lớn nhất kèm ID và tác động. Ghi rõ model nào mạnh ở tác vụ nào.
- [ ] **Kết thúc L01** khi đủ 1.200 lượt/model, khớp số ca, có điểm tự động và chấm nghĩa, có số liệu nóng/lạnh, resume được, tập kín chưa mở. Chốt đường chuẩn web 4B bằng cách phát lại 120 ca phù hợp qua handler QA hoặc adapter tương ứng, đánh dấu riêng các tác vụ chưa có route.

### L02 · Cấu hình sinh và thời gian phản hồi

**L02.1 · Thử thay đổi độc lập**

- [ ] Tạo `src/lib/ai/generation-profile.ts` với `resolveProfile(task: Task, variant: "baseline" | "candidate"): GenerationProfile`. Các trường gồm temperature, topP, numCtx, numPredict, timeoutMs. Viết `src/__tests__/generation-profile.test.ts` kiểm tra ưu tiên tham số và nhiệm vụ chưa biết giữ cấu hình cũ.
- [ ] Trên 4B và 120 ca, giữ nguyên prompt, thay riêng temperature. Thử lần lượt dịch 0/0,1, manga 0,1, JSON 0, tóm tắt 0,15, nối chương 0,45, sáng tác 0,65. Chỉ thử tác vụ có ca đối chứng. Sau đó mới thử topP 0,85 hoặc 0,9 cho nhóm có biến động. Giữ seed cố định trong QA.
- [ ] So sánh cấu hình thắng với prompt cũ rồi thử prompt mới riêng. Mỗi prompt có ngôn ngữ đích, vai người nói, dữ kiện phải giữ, ví dụ định dạng và giới hạn phần được sáng tạo. Không đưa đáp án test vào prompt.
- [ ] Giữ cấu hình đơn giản hơn nếu đồng điểm. Bỏ biến thể làm mất nghĩa, tăng lặp hoặc làm văn sáng tác rập khuôn. Lưu số đúng ổn định, latency, token và diff cấu hình theo nhóm.

**L02.2 · Toàn tuyến**

- [ ] Viết `src/__tests__/local-routing.test.ts` cho local-first, local-only, cloud-first, model vắng, bận, timeout, phản hồi chậm và hai request xen kẽ. Dùng fake timer và provider giả. Chứng minh local-only gọi cloud 0 lần.
- [ ] Truyền task và provider theo request qua `src/lib/gemini.ts`. Ưu tiên callback `onProvider` thay vì trạng thái toàn cục khi ghi số liệu. Xác minh provider của câu cuối cùng được chấp nhận. Tách thời gian đợi khóa khỏi suy luận nếu relay có số đo.
- [ ] Thử ngân sách dịch ngắn 20–30 s, chương dài 90–120 s trong QA. Kiểm tra cả mốc tổng 52 s, thời hạn client, relay và retry. Tính một deadline chung, giữ thời gian dự phòng để xác nhận hoàn tất. Không retry khi GPU chưa nhả. Kiểm tra 2.400 token với prompt vừa và gần trần context.
- [ ] Trong `src/app/api/studio/novels/write/route.ts` thử local-first bằng cấu hình QA, đối chiếu với đường cũ. Giữ lựa chọn cloud hiện hữu của người dùng. Không tự thay policy thật. Đo trước khi quyết định có cần streaming.
- [ ] Viết `src/__tests__/health-readiness.test.ts`. Sửa `src/app/api/health/route.ts` đọc `ollama_ready` cho AI Service khi phản ánh khả năng Ollama, giữ `model_ready` và CUDA cho renderer. Tách online, có model, đang nạp, bị chặn và có thể xử lý. Không sinh văn bản trong health.
- [ ] **Kết thúc L02** khi không gán nhầm provider, không timeout giả trong ca kiểm soát, có bảng trước/sau cho từng thay đổi. Có thể hoàn nguyên bằng chọn profile baseline và policy cũ.

### L03 · Kiểm tra đầu ra và sửa có giới hạn

**L03.1 · Kiểm tra trước khi ghi**

- [ ] Tạo `src/lib/ai/output-check.ts` với `checkOutput(input: CheckInput): {status: "pass" | "review" | "reject", reasons: string[]}`. Viết `src/__tests__/output-check.test.ts`. Dùng schema thật theo route. Phân biệt định dạng bốn tiêu đề của viết chương với JSON storyboard.
- [ ] Kiểm tra giờ 12/24, tên riêng, số đơn vị, đoạn trống và lặp bất thường. Thử “không phải 3 mà là 2”, tên Alice, tên lai, từ được phép giữ nguyên, điệp khúc chủ ý. Đưa nghi ngờ ngữ nghĩa vào review. Không thay số hoặc xóa tên bằng regex.
- [ ] Manga kiểm tra đúng tập ID, thứ tự, original, translated. Voice giữ nguyên người nói và lời thoại, kiểm tra miền thông số thực. Tag và storyboard giữ thuộc tính bắt buộc của cảnh. Chặn JSON cắt dở, sai kiểu hoặc trùng ID.
- [ ] Chạy chế độ chỉ ghi nhận trên 120 ca. Chấm thủ công các cảnh báo, đếm dương tính giả và bỏ sót. Chỉ bật chặn cứng cho lỗi có điều kiện xác định.

**L03.2 · Sửa một lần**

- [ ] Tạo `src/lib/ai/repair-output.ts` và `src/__tests__/repair-output.test.ts`. Dùng chung ngân sách với retry hiện có trong `askGemini`. Tối đa hai lần sinh cho một yêu cầu local kể cả lần đầu. Timeout khi backend chưa xác nhận thì dừng.
- [ ] Đưa vào lần sửa đúng phần sai, nguồn và mã lỗi. Khóa phần đúng theo ID. Chấm lại toàn văn. Nếu vẫn lỗi, trả trạng thái rõ ràng để người dùng thử lại, giữ bản nháp cũ. Không coi fallback NMT là chiến thắng của local.
- [ ] Tích hợp lần lượt dịch, bóng thoại và viết chương. Test với Prisma giả rồi SQL QA rằng lỗi không tạo chương, không ghi đè, không nhân đôi sau retry. Chế độ `manual_save` giữ nguyên.
- [ ] **Kết thúc L03** khi các ca lỗi cứng đều bị chặn, không sửa hỏng ca đúng trong bộ đối chứng, tỷ lệ sửa có lợi và chi phí có số liệu. Tắt sửa nếu không cải thiện, vẫn giữ kiểm tra xác định.

### L04 · Bộ nhớ tác phẩm và nối chương

**L04.1 · Dựng ngữ cảnh có nguồn**

- [ ] Đọc truy vấn StudioProject, StudioNovelChapter, characters trong `prisma/schema.prisma` và route viết. Đối chiếu `extractVoicePronounBible`, `formatVoiceBibleForPrompt` trong `src/lib/studio/mangaka-director.ts`, `src/app/api/manga/glossary/route.ts` và quy tắc quyền sở hữu. Không mặc định glossary manga dùng được cho mọi project.
- [ ] Tạo `src/lib/studio/story-memory.ts` với `buildStoryContext(snapshot: ProjectSnapshot, target: ChapterRef, budget: number): StoryContext` và `src/__tests__/story-memory.test.ts`. Đầu ra gồm đoạn prompt, sourceIds, conflicts, omitted, estimatedTokens. Mỗi sự kiện có chủ thể, thuộc tính, giá trị, chương nguồn, phiên bản và phạm vi hiệu lực.
- [ ] Khởi đầu bằng cách đọc dữ liệu đã có. Chỉ lấy chương trước mục tiêu theo thứ tự thực. Tách tên/bí danh, xưng hô theo cặp, quy luật thế giới, vật sở hữu, thương tích, địa điểm, mục tiêu còn mở. Phân biệt dữ kiện tác giả xác nhận và suy luận từ tóm tắt.
- [ ] Ưu tiên chỉ dẫn rõ của tác giả cho chương hiện tại, dữ kiện được xác nhận, rồi sự kiện gần nhất có nguồn. Không ghi suy luận thành sự thật vĩnh viễn. Nếu hai nguồn cùng mức mâu thuẫn thì nêu xung đột, không tự quyết định nội dung chính thức.
- [ ] Test chương 12 bị thương tay trái, chương 13 chưa chữa, chương 14 đã chữa. Test viết lại 13 không thấy 14. Thêm ca chèn 1.5 nếu miền dữ liệu cho phép, đổi tên, xóa chương nháp, đổi project nhưng trùng tên nhân vật và đổi quyền truy cập. Không tự thay kiểu số chương.

**L04.2 · Ngân sách và tích hợp**

- [ ] Đo prompt thực bằng tokenizer tương ứng, đối chiếu prompt_eval_count với prompt mới không dùng cache. Ví dụ context 4.096 trừ 2.400 đầu ra và 256 dự phòng còn 1.440 token cho toàn bộ đầu vào kể cả template. Trừ tiếp system, yêu cầu và đuôi chương trước khi chia ngân sách bộ nhớ.
- [ ] Nếu thiếu chỗ, bỏ chi tiết xa và ít liên quan trước. Giữ chỉ dẫn, nhân vật đang nói và dữ kiện bắt buộc. Khi phần bắt buộc đã quá giới hạn, dừng rõ lý do hoặc giảm độ dài theo lựa chọn có sẵn. Không âm thầm cắt. Thử 8K riêng sau khi đo VRAM, không đổi mặc định.
- [ ] Tích hợp trong route viết, bảo toàn `previousSummaryVi`, rolling history, đuôi chương và voice bible. Dựng lại từ nguồn mỗi lần ở bản đầu. Chỉ đề xuất bảng SQL mới nếu thí nghiệm chỉ ra thiếu khả năng lưu sự kiện, kèm kế hoạch migration riêng trên QA.
- [ ] Chạy A/B 64 ca nối chương và 64 ca xưng hô × 3 lượt với cùng model/profile, so bộ nhớ hiện tại và mới. Đo mâu thuẫn, lộ tương lai, sai vai, token đầu vào và p95. Thêm kịch bản viết liên tiếp 5 chương rồi sửa chương giữa trên project QA.
- [ ] **Kết thúc L04** khi không lẫn project hoặc tình tiết tương lai, không bỏ dữ kiện bắt buộc trong bộ test, có bảng so sánh trên 128 ca. Nếu lợi ích chưa rõ, giữ đường cũ làm mặc định.

### L05 · Quyết định huấn luyện V4

**L05.1 · Phân loại lỗi còn lại**

- [ ] Chạy lại 400 ca phát triển trên 4B với cấu hình đã chọn. Với mỗi lỗi ghi nguyên nhân chính gồm dữ liệu vào, prompt, thiếu bộ nhớ, cắt context, schema, timeout hoặc năng lực model. Phát lại với ngữ cảnh đầy đủ và đúng profile để tách lỗi hệ thống.
- [ ] Dùng cùng cấu hình để sàng lọc V3/RC1 trên 120 ca, sau đó xác nhận ứng viên tốt trên 400 ca. Chấm riêng hiệu quả thay model và hiệu quả thay phần mềm. Có thể giữ 4B nếu phần mềm mới đã giải quyết vấn đề.
- [ ] Chỉ đề xuất train nếu còn một nhóm lỗi nội tại lặp lại ở ít nhất 10 họ tình huống phát triển sau đối chứng, có dữ liệu mới được duyệt và phép đo xác định được tác dụng. Đây là ngưỡng thử nghiệm đề xuất. Nếu không đủ, ghi quyết định bỏ qua huấn luyện cùng lý do rồi sang L06 sau cổng chung.
- [ ] Kiểm tra `scripts/v4/build_data.py`, `train.py`, `export.py` trước mọi lần chạy. Hiện script build ghi train/valid vào vị trí cố định, train chấm translate/tags/voice trên một phần valid. Không dùng riêng loss này để chọn model sáng tác.

**L05.2 · Nếu cần ứng viên mới**

- [ ] Tạo `scripts/v4/consistency/test_training_io.py`. Thử bằng thư mục tạm. Bổ sung tham số đường dẫn dữ liệu và đầu ra riêng cho pipeline V4, lưu digest base/tokenizer/dataset và tham số chạy. Từ chối trùng thư mục, sai digest, resume khác cấu hình. Không ghi vào candidate02.
- [ ] Dùng lỗi phát triển để xây loại tình huống, viết dữ liệu mới khác nhân vật, con số và ngữ cảnh. Không chép input hoặc đáp án đánh giá vào train. Lập cặp dễ nhầm, kể cả trường hợp đúng cần giữ. Duyệt câu đích, cân bằng nhiệm vụ cũ, tách valid theo họ, ghi thống kê trước và sau lọc.
- [ ] Kiểm tra checkpoint 560 và 630 có đủ artifact và tương thích trước khi export. Nếu so bước 630, đặt tên thử riêng, lưu quantization và template. Không dùng latest.pt như tệp GGUF. Nếu 630 không tốt hơn, ghi số liệu và giữ 560.
- [ ] Khi GPU rảnh và đủ hơn 6 GiB trống theo điều kiện train hiện tại, thử tối đa 60 bước bằng cấu hình có thể tái lập, đo VRAM, RAM, thời gian từng bước, loss từng nhiệm vụ và mẫu giải mã. Dừng nếu OOM, NaN, mất checkpoint hoặc mất khóa GPU. Không tự khôi phục bằng cách xóa kết quả cũ.
- [ ] Chốt số bước tối đa, khoảng lưu, lịch đánh giá và tiêu chí dừng trước lượt dài dựa trên pilot. Dừng sớm sau 3 mốc liên tiếp không cải thiện điểm valid đã chọn hoặc xuất hiện suy giảm nghiêm trọng. Lưu checkpoint tốt nhất và checkpoint tiếp tục riêng. Test gián đoạn và phục hồi trên lượt ngắn.
- [ ] Export ứng viên với tên mới chưa tồn tại, kiểm tra template, EOS, Unicode, giới hạn context và digest. Chạy 9 ca lịch sử, 30 pilot và 400 ca phát triển với cấu hình cố định. So kết quả sau lượng tử hóa.
- [ ] **Kết thúc L05** bằng biên bản chọn tối đa một cấu hình ứng viên và một đối chứng. Khóa model, prompts, tham số, bộ nhớ, bộ chấm, tiêu chí thắng và danh sách test trước khi mở nghiệm thu. Nếu không có ứng viên tốt hơn thì ghi giữ 4B, bỏ phần train hoặc thay model không cần thiết.

### L06 · Nghiệm thu và quay lui

**L06.1 · So sánh kín**

- [ ] Chọn đối chứng là web 4B ban đầu và ứng viên hoàn chỉnh. Nếu đổi cả model lẫn phần mềm, thêm 4B trên phần mềm mới để tách ảnh hưởng. Phát lại bằng cùng adapter thật, cùng dữ liệu và không ghi dữ liệu ngoài QA.
- [ ] Chạy 100 × 3 × 2 = 600 lượt hoặc 900 lượt với ba cấu hình. Nếu chỉ còn cấu hình gốc, đo 300 lượt làm mốc nếu cần, không tuyên bố có cải tiến. Không dùng kết quả tập kín để chỉnh prompt rồi chấm lại cùng tập như mới.
- [ ] Chấm ẩn danh theo mục 2.3, liệt kê mọi lỗi nghiêm trọng mới. Nếu phải sửa sau khi mở tập kín, chuyển các ca đã xem thành hồi quy, tạo tập nghiệm thu độc lập cho vòng mới.

| Tiêu chí đề xuất cho việc đổi mặc định | Điều kiện |
|---|---|
| Đúng ổn định | Tăng ít nhất 5 điểm phần trăm trên 100 ca, cận dưới khoảng 95% > 0. Khi đổi model, cũng phải chứng minh lợi ích trước 4B cùng phần mềm |
| Giữ kỹ năng | Báo từng nhóm, không nhóm nào giảm quá 1 ca ổn định. Không có ca mới đảo phủ định, sai số quan trọng, lẫn nhân vật hoặc sai ID gây ghi nhầm |
| Vận hành | Không OOM, không ghi trùng, không chạy GPU chồng, không lọt cloud khi local-only. Không có ca mất dữ liệu hoặc lộ dữ kiện ngoài phạm vi |
| Tốc độ | Mục tiêu ≥55 token/s trên bài 128 token nóng. p95 từng nhóm ngắn không tăng quá 15% trên cùng tải. Báo riêng chi phí sửa và nạp lạnh |
| Tính trung thực | Đủ ID và chấm điểm, không đổi đề sau khi nhìn kết quả. Nếu chưa đủ bằng chứng, giữ bản đang dùng |

**L06.2 · Kiểm thử web thật**

- [ ] Tạo `scripts/qa/local-consistency.mjs` dựa vào bộ kiểm tra đích V39. Xác nhận đúng build, DB QA, cổng và bật local-only. Dùng Chromium kiểm tra nhập văn bản → chọn AI → dịch → đối chiếu nội dung UI, phản hồi API và provider.
- [ ] Kiểm tra dịch EN/ZH/JA/KO, đổi ngôn ngữ, hai yêu cầu sát nhau, giữ ID bóng thoại, tạo chương QA, nối chương, chỉnh sửa thủ công, làm mới và mở lại. Đo từ click tới nội dung hiển thị. Lưu ảnh đã lọc và lỗi console.
- [ ] Thử backend giả chậm, hủy khi xếp hàng, ngắt giữa sinh, khởi động lại sau gián đoạn và model không có. Kiểm tra không mất nháp và yêu cầu kế tiếp chạy được. Thử hai yêu cầu cùng lúc để xác nhận thứ tự GPU, không chạy hai model song song.
- [ ] Chạy một phiên 60 phút trên QA với lịch lặp 6 dịch ngắn, 2 manga, 1 JSON và 1 nối chương. Nghỉ giữa chu kỳ nếu cần, ghi tổng lượt thực. So 15 phút đầu/cuối, số timeout, p95, tốc độ, nhiệt và RAM/VRAM. Ghi rõ thử một giờ chưa chứng minh ổn định nhiều ngày.

**L06.3 · Quyết định và phục hồi**

- [ ] Lưu cấu hình trước đổi, digest cũ, trạng thái feature flags và bản build có thể quay lại. Thử đổi rồi hoàn nguyên trên QA. Xác nhận model trả về đúng 4B và dữ liệu đã lưu vẫn mở được.
- [ ] Nếu có sai nghĩa nghiêm trọng mới, OOM, timeout lặp, lẫn dự án hoặc fallback sai policy, ngừng cấp yêu cầu thử, chờ GPU xác nhận kết thúc, phục hồi cấu hình cũ rồi chạy 9 ca hồi quy và một lượt nối chương QA.
- [ ] **Kết thúc L06** bằng quyết định giữ nguyên, chỉ nhận cải tiến phần mềm hoặc đề xuất thay model. Không tự đổi alias hay cấu hình thật. Báo giới hạn mẫu, rủi ro còn lại và đường dẫn bằng chứng.

## 4. Cổng kiểm chứng bắt buộc cuối từng gói

Thực hiện trong bản sao QA đã xác minh theo [V39, mục Cổng kiểm chứng](2026-12-23-lumina-v39.md#cổng-kiểm-chứng-cuối-mỗi-gói). Không chạy build đè web thật. Thay `$id` bằng mã phiên QA đã đăng ký. Chạy từng dòng, kiểm tra exit code ngay sau lệnh, dừng tại lỗi đầu tiên. Các lệnh phụ thuộc tệp mới chỉ chạy khi tệp đã được tạo ở bước tương ứng.

```powershell
npx.cmd tsc --noEmit
npx.cmd vitest run
.\ai-service\venv\Scripts\python.exe -m unittest discover -s scripts/v4/consistency -p "test_*.py"
$aiFiles = (Get-ChildItem -LiteralPath ai-service -File -Filter '*.py').FullName
$v4Files = (Get-ChildItem -LiteralPath scripts/v4 -File -Recurse -Filter '*.py').FullName
.\ai-service\venv\Scripts\python.exe -m py_compile @aiFiles @v4Files scripts/windows/gpu_host.py
& 'D:\MyLocalAIGateway\venv_comic\Scripts\python.exe' -m py_compile 'D:\MyLocalAIGateway\comic_renderer\server.py' 'D:\MyLocalAIGateway\comic_renderer\face_detector.py'
npm.cmd run lint
npm.cmd run build
```

Sau khi bật web production QA và kiểm tra đúng build, DB và AI QA, chạy bộ trình duyệt chung rồi ca riêng của gói.

```powershell
node scripts/qa/v39-baseline.mjs $id --base-url http://127.0.0.1:3098
nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader
nvidia-smi --query-compute-apps=pid,process_name,used_gpu_memory --format=csv,noheader
ollama ps
```

- [ ] Chụp Chromium 1366×900 và 390×844, tắt cache. Kiểm tra /studio, /create, /my-works, /showcase, /login, /translate. Không tràn ngang, lỗi trang hoặc 5xx ngoài ca giả lập. Kiểm tra thao tác chính của gói, không chỉ HTTP 200.
- [ ] Dỡ đúng model do QA nạp, đóng trình duyệt và tiến trình QA sở hữu, đo lại GPU sau dọn. Mục tiêu 0% / 0 MiB. Nếu có ứng dụng khác ghi PID, số thực, trạng thái chưa đạt và giữ nguyên tiến trình đó.
- [ ] Đối chiếu hai demo, checksum kết quả V4 cũ và danh sách tệp thay đổi. Mọi cổng bắt buộc phải có kết quả thực. Nếu lỗi, ghi nguyên nhân, sửa, chạy lại ca lỗi và cả chuỗi trước khi đánh dấu hoàn tất.
- [ ] Lưu báo cáo đã lọc tại `docs/qa/local-consistency/LNN/<runId>/README.md`. Giữ prompt thô, output, log và checkpoint ngoài Git. Cập nhật hàng tương ứng ở mục 5 và đánh dấu riêng từng bước có bằng chứng. Không đánh dấu bước bỏ qua là đã thực hiện.

## 5. Sổ bàn giao

| Gói | Trạng thái | Bằng chứng cần điền | Phụ thuộc |
|---|---|---|---|
| L01 | [ ] Đang thực hiện | 500 ca đã chia tập. Đủ 3.600 lượt phát triển, 54 nóng/lạnh, 120 qua mã ứng dụng. Chờ chấm nghĩa độc lập. [Kết quả](../../qa/local-consistency/L01/l01-dev-01/README.md) | QA cô lập, khóa GPU |
| L02 | [ ] Chưa chạy | Bảng A/B profile, provider, timeout, health | L01 |
| L03 | [ ] Chưa chạy | Tỷ lệ lỗi trước/sau sửa, chặn nhầm, chi phí | L02 |
| L04 | [ ] Chưa chạy | 128 ca A/B, token, mâu thuẫn, kiểm tra quyền | L03 |
| L05 | [ ] Chưa chạy | Quyết định train hoặc giữ, digest, cấu hình khóa | L04 |
| L06 | [ ] Chưa chạy | Tập kín, E2E, phiên 60 phút, phục hồi | L05 |

**Mẫu ghi mỗi phiên** Ghi thời điểm, mã build, model và digest, nhóm ca, lệnh và exit code, số lượt dự kiến/đã chạy/thiếu, đúng 3/3, lỗi nghiêm trọng, độ trễ và bộ nhớ, đường dẫn báo cáo, số test từng cổng, GPU sau dọn, quyết định, bước tiếp theo và điều kiện resume.

**Điểm bắt đầu** L01.1 chỉ đọc và lập bảng đối chứng. Sau đó kiểm thử công cụ trên dữ liệu giả và 30 ca nhỏ. Chưa mở 100 ca kín, chưa chạy lại train và chưa đổi web thật.
