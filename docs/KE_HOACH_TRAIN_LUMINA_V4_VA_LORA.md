# KẾ HOẠCH HUẤN LUYỆN AI V4 & CHARACTER LORA (TẬN DỤNG CHATGPT PLUS + RTX 4060 8GB)

## Ghi nhận câu dịch do người dùng duyệt

1. Ở trang Dịch văn bản, chọn nguồn Anh, Trung, Nhật hoặc Hàn và đích tiếng Việt. Mở **Mẫu dịch cho AI** bên dưới bản dịch rồi chọn **Sửa và lưu câu này**. Đọc lại câu gốc và bản dịch trước khi bấm **Xác nhận lưu mẫu**.
2. Mẫu nằm trong localStorage của trang trên trình duyệt hiện tại. Mọi người dùng chung hồ sơ trình duyệt có thể thấy các mẫu này. Không lưu nội dung riêng tư. Có thể sửa hoặc xóa từng mẫu. Xóa mẫu trên trình duyệt không tác động tới tệp đã tải hoặc model đã train.
3. Chọn **Xuất tệp JSONL** để tải các cặp câu đã duyệt về máy. Không tự dùng lịch sử dịch, không tải mẫu lên máy chủ huấn luyện. Nếu hai ngôn ngữ dùng cùng mặt chữ nhưng khác nghĩa, cần thêm ngữ cảnh ở câu nguồn hoặc bỏ một mẫu trước khi xuất.
4. Chuẩn bị bộ riêng bằng lệnh bên dưới tại thư mục ứng dụng. Chọn tên thư mục và tên lần chạy mới cho mỗi đợt. Công cụ chặn câu trùng bộ kiểm tra và câu có đáp án mâu thuẫn. Đầu vào và đầu ra gộp cả khuôn chat phải vừa 512 token. Nếu quá dài, chia câu rồi xuất lại.

```powershell
.\ai-service\venv\Scripts\python.exe scripts/v4/reviewed.py "$HOME\Downloads\lumina-reviewed.jsonl" backups/v4/review-01
```

5. Khi GPU rảnh, có thể huấn luyện một lượt từ RC1. Ví dụ với 85 dòng, 2 mẫu mỗi batch và tích lũy 2 batch thì 22 bước bao phủ cả bộ. Tăng số bước tương ứng nếu thêm mẫu. Không chạy đồng thời với render hoặc Ollama trên GPU.

```powershell
$env:PYTHONPATH = (Resolve-Path backups/v4/packages).Path
D:\MyLocalAIGateway\venv_comic\Scripts\python.exe -u scripts/v4/train.py --data backups/v4/review-01 --init-adapter backups/v4/candidate02/step-560.safetensors --run review-01-run --steps 22 --batch 2 --accum 2 --lr 0.00004
```

Theo dõi bằng `Get-Content backups/v4/review-01-run/metrics.jsonl -Wait` trong cửa sổ khác. Tệp ghi loss từng bước, số đo GPU theo đợt và kết quả kiểm tra khi lưu checkpoint. Khi tiếp tục cùng bộ dữ liệu và cấu hình, thay `--init-adapter` cùng đường dẫn bằng `--resume`, giữ tên lần chạy và đặt tổng số bước lớn hơn mốc đã lưu. Chỉ thay model mặc định sau khi đối chứng đầu ra thực tế.

## Huấn luyện bổ sung ngày 25/12/2026

**Giữ mặc định `lumina-story:4b`.** Hai bản thử vẫn mắc lỗi nghĩa và sửa lời nhân vật. Các tên RC2, RC3 chỉ dùng khi chạy Ollama QA trên 127.0.0.1:11439. Đã dừng dịch vụ và dọn bản sao tạm. Tệp GGUF và LoRA được giữ trong `backups/v4/dialogue-rc2`.

- [x] Khởi tạo từ LoRA RC1 bước 560, tạo lại bộ tối ưu AdamW với tốc độ học 0,00004. Chạy 40 bước, batch 2, tích lũy 2, 1.310.720 tham số. Đỉnh cấp phát PyTorch 4.660 MiB, nhiệt độ lấy mẫu cao nhất 71°C.
- [x] Kiểm tra 84 mẫu học (48 dịch, 24 chia lời, 12 mô tả ảnh dùng lại) và 33 mẫu đánh giá (16 dịch, 9 chia lời, 8 mô tả ảnh). Các câu dịch là 4 tình huống kiểm tra × 4 ngôn ngữ. Một số câu chia lời dùng lại văn bản trong cùng tập. Xem [mã tạo mẫu](../scripts/v4/tune_dialogue.py) và [số đo](../backups/v4/dialogue-rc2/metrics.jsonl).
- [x] Đối chứng trên 14 yêu cầu mỗi bản, seed 42, nhiệt độ lấy mẫu 0. Cả 42 lượt kết thúc bằng stop. Điểm tự động chủ yếu kiểm tra chữ nguồn và cấu trúc. Cột loss đo lỗi dự đoán token, càng thấp càng tốt.

| Bản | Loss dịch | Loss chia lời | Loss mô tả ảnh | Kiểm tra tự động |
|---|---:|---:|---:|---:|
| [RC1](../backups/v4/dialogue-rc2/4b-v4-rc1-eval.json) | 0,5014 | 0,0226 | 0,6539 | 12/14 |
| [RC2, thêm 20 bước](../backups/v4/dialogue-rc2/4b-v4-rc2-eval.json) | 0,4454 | 0,0156 | 0,6662 | 11/14 |
| [RC3, thêm 40 bước](../backups/v4/dialogue-rc2/4b-v4-rc3-eval.json) | 0,4528 | 0,0135 | 0,6578 | 12/14 |

RC2 và RC3 dịch đúng “midnight” và bỏ lỗi lặp “khỏi khỏi”. RC2 trả boolean ở trường breath_cue. RC3 dịch “Bố ơi” thành “Con trai ơi” và đảo nghĩa số người còn lại bên cầu. Cả hai rút gọn 小さな声で話して。 thành 小声で話して。 khi cần giữ nguyên lời. Cả ba sai định dạng hoặc nội dung bóng thoại. Chưa đủ căn cứ thay model mặc định. Đợt này chỉ huấn luyện văn bản, không đánh giá âm thanh.

## Đã đối chứng RC1 ngày 23/12/2026

**Giữ mặc định `lumina-story:4b`.** Đã kiểm tra 27/27 đầu ra đều kết thúc bằng stop, cùng 9 cặp system/input, seed 42, temperature 0. Dùng lại RC1 bước 560 (68eaf922d514). Chạy V3 (913d802f21e4) và 4b (58725e7aadd1) tuần tự trên Ollama QA 127.0.0.1:11439 vì 11434 trả danh sách trống sau khi đổi tiến trình. Chỉ đổi cổng trong bản chạy tạm của evaluate.mjs. Đã dỡ model, tắt 11439. Kết quả trong `backups/v4/*-eval.json`. Khác phiên chạy nên không so tốc độ.

| Ca | 4b | V3 | V4 RC1 |
|---|---|---|---|
| Kiểm tra tự động | 6/9 | 6/9 | 8/9 |
| Hải đăng | Đúng nửa đêm, vẫn tối | Mất giờ, đảo tối thành sáng | “Đêm giữa tháng” sai thời điểm |
| Lời thầy | Đúng vai và lệnh cấm | Sai vai “Sư huynh, ngươi” | Đúng vai và phủ định, sai “cửa cây này” |
| Cầu | Đúng lời gọi chờ và số người | Thêm nghề thợ săn | Thêm “Tôi còn thấy”, đổi lời gọi |
| Về nhà | Giữ phủ định, tự thêm giới tính | Tương tự | Tương tự, thiếu “về” trong “quay nhà” |
| Tàu | Đúng chủ thể, 9:15 và phủ định 9:50 | Đổi thành hành khách | Giữ giờ, lặp “khỏi khỏi”, tự thêm loại tàu |
| Chìa khóa | Đúng 2/3 | Đổi chìa thành nhẫn | Đúng 2/3 |
| Bóng thoại | Sai trường và câu chuông | Đúng cấu trúc nhưng dịch thành nhảy lên trời | Đúng ID, đảo original và translated |
| Giọng | Đúng lời, sai cấu trúc segments | Đúng lời, sai cấu trúc và tốc độ 9/10 | Đúng lời, người nói, cấu trúc và khoảng thông số |
| Cảnh | Đúng chi tiết, sai loại cảnh theo bộ kiểm tra | Thiếu prompt_en | Đủ tag và đúng trường |

Sáu phép thử dịch tự động chủ yếu phát hiện chữ nguồn còn sót. Điểm cao hơn chưa chứng minh đúng nghĩa. Bộ nhỏ này chưa kiểm tra âm thanh hay ảnh thật. Lần sau cần dữ liệu ngữ cảnh được biên tập và tiêu chí đúng nghĩa riêng. Tiếp tục V39, không huấn luyện lại candidate02.

### Nhật ký trước khi tắt máy (đã xử lý phần đối chứng bên trên)

Đã ghi đủ 9 đầu ra RC1 tại `backups/v4/4b-v4-rc1-eval.json`. Dừng giữa lượt V3, chưa có đối chứng đầy đủ. Khi mở lại chạy `node scripts/v4/evaluate.mjs lumina-story:4b-v3 lumina-story:4b`. RC1 còn dịch sai “midnight” thành “đêm giữa tháng”. Đã tắt kiểm thử, dỡ model và đo lại GPU 0 MiB, 0%.

**Đã lưu 630/630 bước. Không cần huấn luyện lại.** Lượt candidate02 hoàn tất mã thoát 0. Chỉ đang dừng phần so sánh đầu ra. Chưa đổi cấu hình web. Xem [kế hoạch V39](superpowers/plans/2026-12-23-lumina-v39.md).

- Thư mục cục bộ `backups/v4/candidate02/` có `latest.pt` gồm optimizer và bước 630, `step-630.safetensors`, `step-560.safetensors`, `step-560.gguf`, `step-560.Modelfile`, `metrics.jsonl`. Đã tạo Ollama `lumina-story:4b-v4-rc1` từ bước 560. Tệp nhị phân trong backups ngoài Git. Giữ nguyên thư mục và kho Ollama trên máy.
- Tập 5.040 mẫu phần lớn sinh theo khuôn hoặc phối hợp lại V3, gồm 2.040 dịch, 1.500 nhịp đọc và 1.500 mô tả ảnh. 79 mẫu tách riêng. Đây là thử nghiệm, chưa đạt yêu cầu bộ dữ liệu ngữ cảnh đã biên tập. Dùng scripts/v4/build_data.py, train.py, export.py với PyTorch, GGUF Qwen3 4B Instruct 2507, NF4 cho 28 lớp đầu và LoRA Q/V 8 lớp cuối, rank 16, 1.310.720 tham số học. Khác phương án Unsloth bên dưới. Chưa huấn luyện LoRA nhân vật SDXL.
- 513,31 giây theo log huấn luyện, đỉnh bộ nhớ cấp phát PyTorch 4.743 MiB, nhiệt cao nhất ghi mẫu 74°C. Loss dịch trung bình trên 8 câu từ 1,4271 xuống 0,8326 ở bước 560, bước 630 là 0,9598. Chưa thể kết luận chất lượng dịch thực tế.
- **Khi tiếp tục** kiểm tra Ollama có RC1, GPU rảnh và không có tác vụ sản xuất. Đọc các tệp *-eval.json nếu có trong backups/v4, kiểm số ca, chạy lại phần kiểm tra còn thiếu. Lệnh đánh giá đầy đủ là `node scripts/v4/evaluate.mjs lumina-story:4b-v4-rc1 lumina-story:4b-v3 lumina-story:4b`. Chấm thủ công phủ định, xưng hô, số lượng, mốc giờ, JSON và bám sát nguyên văn. Chưa thay model mặc định cho tới khi kiểm chứng. Sau đó tiếp tục Gói 02.1.


> **Mục tiêu:** Dùng **ChatGPT Plus** làm **Teacher Model (Mô hình Thầy giáo sinh dữ liệu chuẩn — Knowledge Distillation)** để huấn luyện trực tiếp các mô hình cục bộ chạy trên **RTX 4060 8GB** giúp dự án Lumina Studio vượt trội ở 3 năng lực cốt lõi:
> 1. **Dịch thuật theo ngữ cảnh & xưng hô tự nhiên hơn** (`lumina-story:4b-v4`)
> 2. **Giọng nói có nhịp điệu, khoảng nghỉ, tốc độ & cảm xúc thật hơn** (`Prosody Director` + nâng cấp `ai-service/tts_service.py`)
> 3. **Vẽ nhân vật nhất quán hơn, giảm mạnh lỗi sai mặt / thừa tay** (`Danbooru Tag Translator` + `Character LoRA SDXL`)

---

## PHẦN 1 — TRAIN MODEL ĐA NHIỆM `lumina-story:4b-v4` (3 KỸ NĂNG TRONG 1 LƯỢT QLoRA 4-BIT)

Thay vì train 3 LLM riêng (tốn VRAM xoay vòng), ta gộp chung **4.500 – 5.000 mẫu chuẩn JSONL** thuộc 3 nhiệm vụ vào **1 model duy nhất `lumina-story:4b-v4`** (chỉ ~2.8 GB ở định dạng GGUF `Q4_K_M`, chạy tức thì trên Ollama `:11434`).

### Cơ cấu Bộ Dữ Liệu Vàng (`lumina_v4_dataset.jsonl`)

| Nhóm nhiệm vụ | Số lượng mục tiêu | Đầu vào (`user`) | Đầu ra (`assistant`) | Mục tiêu cải thiện |
| :--- | :---: | :--- | :--- | :--- |
| **A. Dịch ngữ cảnh & xưng hô** | 2.000 mẫu | Thể loại + Quan hệ nhân vật + 2–3 câu trước + Câu gốc (ZH/JA/EN/KO) | Bản dịch tiếng Việt sắc nét, đúng xưng hô, vừa bong bóng thoại, **0 chữ Hán/Pinyin** | Chấm dứt dịch cứng, nhảy xưng hô *ta/ngươi ↔ tôi/anh* |
| **B. Đạo diễn Nhịp Điệu Giọng Đọc** | 1.500 mẫu | Đoạn truyện/thoại tiếng Việt thô + Danh sách nhân vật | JSON `segments[]` gồm `speaker`, `emotion`, `speed` (0.84–1.16), `pause_ms`, `breath_cue`, `text` | Biến Kokoro-VI từ đọc ngang thành Radio Drama có hơi thở & tiết tấu |
| **C. Chuyển cảnh Việt → Tag Animagine XL 4.0** | 1.500 mẫu | Mô tả khung tranh tiếng Việt + Dàn nhân vật khóa + Bố cục/Góc máy | Chuỗi **Danbooru Tag** chuẩn thứ tự Animagine 4.0 + `negative_extra` | Giảm mạnh lỗi thừa tay, méo tư thế, lệch bố cục trên SDXL |

---

### Bộ 3 Prompt Chuẩn Copy-Paste Ngay Vào ChatGPT Plus Để Sinh Dataset

> **Mẹo dùng ChatGPT Plus sinh nhanh & sạch:**
> - Mỗi lượt gọi sinh **25–30 mẫu JSONL** (mỗi dòng là 1 JSON hợp lệ `{"messages":[...]}`), chia theo từng thể loại (*Tiên Hiệp*, *Hành Động/Cyberpunk*, *Học Đường*, *Hài Hước*, *Kinh Dị/Trinh Thám*, *Lãng Mạn*).
> - Lưu nối vào 3 tệp `dataset_a_translate.jsonl`, `dataset_b_prosody.jsonl`, `dataset_c_danbooru.jsonl`, sau đó chạy script Python kiểm tra JSON hợp lệ + lọc trùng trước khi gộp thành `lumina_v4_dataset.jsonl`.

#### Prompt Mẫu A — Sinh dữ liệu Dịch Theo Ngữ Cảnh & Xưng Hô (Copy dán vào ChatGPT Plus)
```text
Bạn là chuyên gia biên dịch truyện tranh & Light Novel (Trung/Nhật/Anh/Hàn -> Tiếng Việt) hàng đầu.
Hãy tạo đúng 25 mẫu dữ liệu huấn luyện định dạng JSONL (mỗi dòng đúng 1 JSON hợp lệ, KHÔNG bọc markdown ngoài từng dòng, KHÔNG giải thích thêm) theo chuẩn OpenAI chat messages:
{"messages":[{"role":"system","content":"Bạn là Lumina Translator chuyên dịch truyện theo ngữ cảnh. Giữ chặt xưng hô nhân vật, văn phong tự nhiên như người Việt bản xứ, câu thoại ngắn gọn vừa bong bóng truyện tranh, tuyệt đối không để sót chữ Hán/Nhật/Hàn hay Pinyin."},{"role":"user","content":"[THE_LOAI]: ...\n[QUAN_HE]: ...\n[NGU_CANH_TRUOC]: ...\n[NGON_NGU_GOC]: ...\n[VAN_BAN_GOC]: ..."},{"role":"assistant","content":"..."}]}

Yêu cầu chất lượng BẮT BUỘC cho 25 mẫu lượt này:
- Chủ đề lượt này: [THAY TÊN THỂ LOẠI: ví dụ Tiên Hiệp / Hành Động Cyberpunk / Đô Thị Hài Hước / Học Đường].
- Đa dạng ngôn ngữ gốc: 10 mẫu tiếng Trung (có thành ngữ/xưng hô cổ trang hoặc hiện đại), 8 mẫu tiếng Nhật (Manga Shonen/Seinen), 5 mẫu tiếng Anh (Comic/Action), 2 mẫu tiếng Hàn (Webtoon).
- Phải có ít nhất 5 mẫu "khó" (câu thoại ngắn dứt khoát lúc đánh nhau, câu cà khịa, câu ẩn ý cảm xúc).
- Xưng hô trong câu trả lời phải KHỚP 100% với [QUAN_HE] và [NGU_CANH_TRUOC].
```

#### Prompt Mẫu B — Sinh dữ liệu Đạo Diễn Nhịp Điệu Giọng Đọc (Prosody Director)
```text
Bạn là Đạo diễn Lồng tiếng Radio Drama tiếng Việt chuyên nghiệp.
Hãy tạo đúng 25 mẫu dữ liệu huấn luyện định dạng JSONL (mỗi dòng 1 JSON hợp lệ) dạy model chuyển đoạn truyện/thoại tiếng Việt thành kịch bản nhịp điệu giọng đọc JSON:
{"messages":[{"role":"system","content":"Bạn là Lumina Prosody Director. Hãy chia đoạn văn/thoại thành các phân đoạn đọc giàu nhịp điệu dưới dạng JSON hợp lệ {\"segments\":[{\"speaker\":\"...\",\"emotion\":\"calm|warm|tense|angry|sad|whisper|excited|sarcastic\",\"speed\":0.85..1.16,\"pause_ms\":150..800,\"breath_cue\":\"none|inhale|sigh|gasp|pant\",\"text\":\"...\"}]}. Không tự bịa thêm cốt truyện, giữ nguyên trọn vẹn nội dung chữ."},{"role":"user","content":"..."},{"role":"assistant","content":"{\"segments\":[...]}"}]}

Quy tắc nhịp điệu chuẩn âm học:
- Câu dẫn chuyện bình tĩnh: speed 0.96–1.00, pause_ms 300–420.
- Trước cú ngoặt (twist) hoặc lời tiết lộ bất ngờ: pause_ms 600–750, breath_cue "inhale" hoặc "gasp".
- Cảnh giao chiến / hối hả / hét: speed 1.08–1.16, pause_ms 150–240, breath_cue "pant" khi thở dốc.
- Cảnh thì thầm / đau buồn / hồi tưởng: speed 0.85–0.92, pause_ms 450–650, breath_cue "sigh".
- Đa dạng tình huống: độc thoại nội tâm, đối thoại 2–3 người xen dẫn chuyện, cảnh chiến đấu dồn dập, cảnh chữa lành nhẹ nhàng.
```

#### Prompt Mẫu C — Sinh dữ liệu Chuyển Cảnh Việt → Tag Danbooru Chuẩn Animagine XL 4.0
```text
Bạn là Art Director chuyên viết prompt Danbooru tag chuẩn cho Animagine XL 4.0 (SDXL Anime/Manhwa).
Hãy tạo đúng 25 mẫu JSONL (mỗi dòng 1 JSON hợp lệ) chuyển mô tả khung truyện tranh tiếng Việt + hồ sơ nhân vật sang chuỗi Danbooru Tag có cấu trúc chặt chẽ giúp hạn chế tối đa lỗi thừa tay, méo mặt, sai tư thế:
{"messages":[{"role":"system","content":"Bạn là Lumina Animagine Prompt Engineer. Chuyển mô tả cảnh truyện tranh sang JSON {\"prompt_en\":\"...\",\"negative_extra\":\"...\",\"scene_category\":\"character|action|scenery|object\"}. Quy tắc bắt buộc cho prompt_en: (1) Đếm chủ thể trước (1boy, solo / 2boys, multiple boys / no humans), (2) Ngoại hình cố định nhân vật, (3) Đúng 1 tư thế rõ ràng không mâu thuẫn vật lý, (4) Góc máy & bố cục, (5) Ánh sáng & hiệu ứng, (6) Bối cảnh khóa, (7) Kết thúc bằng: masterpiece, best quality, anime coloring, clean lineart, no text, no speech bubbles."},{"role":"user","content":"[NHAN_VAT_KHOA]: ...\n[GOC_MAY]: ...\n[BOI_CANH_KHOA]: ...\n[MO_TA_KHUNG]: ..."},{"role":"assistant","content":"{\"prompt_en\":\"...\",\"negative_extra\":\"...\",\"scene_category\":\"...\"}"}]}

Yêu cầu:
- KHÔNG viết câu văn xuôi tiếng Anh dài dòng; CHỈ dùng cụm tag ngắn chuẩn Danbooru cách nhau bằng dấu phẩy.
- Tránh tuyệt đối các mô tả dễ gây lỗi tay chân (ví dụ không bắt 1 nhân vật vừa cầm 2 vũ khí vừa làm cử chỉ phức tạp trong 1 khung nhỏ).
- Có đủ các góc máy: close-up face, dutch angle slash, low-angle establishing shot, over-the-shoulder dialogue, silhouette backlit, impact frame.
```

---

### Quy Trình Train QLoRA 4-Bit Trên RTX 4060 8GB (Unsloth)

1. **Môi trường:** Python 3.11 + `unsloth` (hoặc chạy miễn phí trên Google Colab T4 16GB nếu muốn để trống laptop).
2. **Siêu tham số an toàn cho 8GB VRAM:**
   - Base model: cùng họ với `lumina-story:4b` hiện tại (ví dụ `Qwen/Qwen2.5-3B-Instruct` hoặc `Qwen/Qwen3-4B` / `google/gemma-3-4b-it`)
   - `load_in_4bit = True`, `max_seq_length = 2048`
   - LoRA: `r = 16`, `lora_alpha = 32`, `lora_dropout = 0`, `target_modules = ["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"]`
   - Training: `per_device_train_batch_size = 1`, `gradient_accumulation_steps = 8`, `bf16 = True`, `optim = "adamw_8bit"`, `learning_rate = 2e-4`, `num_train_epochs = 2` (tổng ~45–90 phút cho 4.500 mẫu, đỉnh VRAM ~6.0 GB).
3. **Xuất GGUF & Nạp vào Ollama:**
   - Merge LoRA → `quantization_method = "q4_k_m"` → `lumina-story-4b-v4-Q4_K_M.gguf`.
   - Đăng ký vào Ollama: `ollama create lumina-story:4b-v4 -f Modelfile` (cấu hình `PARAMETER temperature 0.35`, `PARAMETER num_ctx 4096`).
   - Đặt `OLLAMA_MODEL=lumina-story:4b-v4` trong `.env` để hệ thống dùng ngay không cần sửa kiến trúc!

---

## PHẦN 2 — NÂNG CẤP TẦNG ÂM THANH CÓ NHỊP ĐIỆU (`ai-service/tts_service.py`)

Kết hợp đầu ra JSON của **Prosody Director** ở Phần 1 với nâng cấp nhẹ trong `ai-service/tts_service.py` (`:8001`):

1. **Endpoint mới (hoặc tham số mở rộng trên `/api/v1/tts/edge`):** nhận `prosody_segments: [{ text, voice, speed, pause_ms, emotion, breath_cue }]`.
2. **Xử lý ghép sóng âm học chuẩn Radio Drama (dùng `numpy`/`soundfile` đã có sẵn trong venv `:8001`):**
   - Đọc từng phân đoạn nhỏ với đúng `speed` riêng (`0.85`–`1.16`).
   - Chèn đoạn im lặng chính xác `pause_ms` (đồng bộ cộng dồn offset vào `metadata[]` để **Karaoke Word Highlight vẫn khớp từng miligiây!**).
   - Áp dụng **Linear/Cosine Crossfade 20–25ms** giữa các phân đoạn để không có tiếng "tách/khựng" ở mối nối.
   - Điều chỉnh biên độ mềm (`gain_db`: `-3dB` cho `whisper`, `+1.5dB` có limiter chống rè cho `angry/excited`).
3. **Bước nâng cao tùy chọn (sau khi ổn định):** Tích hợp thêm 1 engine **Zero-shot Expressive TTS** tiếng Việt (`F5-TTS-VN` / `VieNeu-TTS`) dùng 6 đoạn audio mẫu 8 giây cho 6 chất giọng biểu cảm, chạy song song làm tùy chọn `"Giọng Diễn Cảm Pro"` bên cạnh Kokoro-VI tốc độ cao.

---

## PHẦN 3 — TRAIN `CHARACTER LORA SDXL` TRÊN RTX 4060 8GB (GIẢM MẠNH LỖI VẼ NHÂN VẬT)

Dành cho nhân vật chính của các bộ truyện dài kỳ (ví dụ `Kael` trong *Phá Vây Hủy Diệt* hoặc nhân vật chủ lực của bộ Webtoon mới) để đẩy độ nhất quán từ ~80–85% (IP-Adapter thuần) lên **95–98% ở mọi góc máy**.

### Bước 1 — Tạo Bộ 18 Ảnh Dataset Bằng ChatGPT Plus (GPT Image)
Sinh 18 ảnh cùng 1 nhân vật trên **nền trắng/xám phẳng đơn giản** (tránh nền rối để LoRA không học nhầm hậu cảnh):
- **6 ảnh chân dung góc độ (Headshot/Bust):** chính diện, nghiêng trái 3/4, nghiêng phải 3/4, góc nghiêng 90°, ngước lên, cúi nhẹ.
- **6 ảnh biểu cảm (Expressions):** lạnh lùng tập trung, cười tự tin, giận dữ gầm thét, bị thương chảy máu nhẹ khóe miệng, bất ngờ, nhắm mắt bình thản.
- **6 ảnh nửa thân & toàn thân (Upper/Full body + Vũ khí):** đứng thẳng chính diện rõ trang phục, xoay lưng 3/4, tư thế rút kiếm/vũ khí, tư thế thủ, tư thế lao tới, ngồi nghỉ.

### Bước 2 — Tạo File Caption Tag `.txt` Chuẩn Animagine XL 4.0
Mỗi ảnh `01.png` đi kèm `01.txt` bắt đầu bằng **trigger word duy nhất** (ví dụ `kael_lumina_char`):
```text
kael_lumina_char, 1boy, solo, spiky black hair, amber eyes, small bandage on nose, silver white high-collar tactical jacket, black undershirt, fingerless black gloves, dark gray cargo pants, portrait, looking at viewer, simple white background
```
*(Quy tắc vàng: chi tiết nào cố định thì gắn với `kael_lumina_char`, chi tiết nào thay đổi theo ảnh như tư thế/biểu cảm/nền thì ghi rõ trong caption để LoRA tách riêng được nhân vật khỏi tư thế và nền!)*

### Bước 3 — Thông Số Train `kohya_ss` An Toàn 100% Trên RTX 4060 8GB
- **Base checkpoint:** Đường dẫn `Animagine XL 4.0` hiện đang nằm tại `D:\MyLocalAIGateway\models\comic\...`
- **Cấu hình tiết kiệm VRAM (đỉnh ~6.8–7.3 GB):**
  - `resolution = 1024,1024` (bật `enable_bucket = True`)
  - `network_module = networks.lora`, `network_dim = 16`, `network_alpha = 8`
  - `mixed_precision = bf16`, `save_precision = fp16`
  - `optimizer_type = Adafactor` (`scale_parameter=False`, `relative_step=False`, `warmup_init=False`)
  - `learning_rate = 1e-4`, `unet_lr = 1e-4`, `text_encoder_lr = 1e-5` (hoặc `train_unet_only = True` để tiết kiệm thêm VRAM!)
  - `gradient_checkpointing = True`, `cache_latents = True`, `cache_latents_to_disk = True`, `cache_text_encoder_outputs = True`
  - `train_batch_size = 1`, tổng **~1.200 – 1.600 steps** (~25–40 phút trên RTX 4060 8GB).
- **Đầu ra:** 1 file `kael_lumina_char.safetensors` (~50–80 MB) lưu tại `D:\MyLocalAIGateway\models\comic\loras\`.

### Bước 4 — Tích Hợp Gọn Vào `:8002` (`server.py`)
- Thêm trường tùy chọn `character_lora_name: Optional[str] = None` và `character_lora_scale: float = 0.8` vào `GenerateRequest`.
- Trước khi vẽ nếu có `character_lora_name`: nạp an toàn (`_pipe.load_lora_weights(...)`, `fuse_lora` hoặc `set_adapters`), sau khi xong hoặc khi đổi nhân vật thì `unload_lora_weights()` sạch sẽ.

---

## PHẦN 4 — BẢNG ĐO KIỂM A/B ĐỂ ĐƯA THẲNG VÀO BÁO CÁO ĐỒ ÁN

Để chứng minh khoa học giá trị của việc huấn luyện (ăn điểm tuyệt đối trước hội đồng), ghi lại bảng đo so sánh Trước vs Sau trên cùng bộ 30 mẫu kiểm thử cố định:

| Chỉ số đo | Trước (V37 Baseline) | Sau (V38 + V4 Train + LoRA) | Cách đo khách quan |
| :--- | :--- | :--- | :--- |
| **Tỷ lệ sót chữ Hán/Pinyin & sai xưng hô** | Đo trên 50 câu khó | Mục tiêu **0% sót Hán tự**, giảm >70% lỗi xưng hô | Script kiểm tra tự động + chấm tay 50 mẫu |
| **Độ tự nhiên giọng đọc (Prosody MOS 1–5)** | Kokoro đọc tốc độ phẳng `1.0x` | Kokoro + Prosody Director (`speed/pause/breath`) | Nghe mù A/B trên 5 đoạn đối thoại/hành động |
| **Độ giống nhân vật qua 20 góc máy (%)** | IP-Adapter thuần (~80–85%) | Animagine 4.0 + Character LoRA (mục tiêu **≥ 93%**) | So sánh Cosine Similarity khuôn mặt + chấm mắt |
| **Tốc độ vẽ trung bình (giây/khung)** | ~7–15s/khung | Mục tiêu **~3.5–6s/khung** (giữ đỉnh nhiệt ≤ 82°C) | Đo log thật từ `:8002` trên cùng `seed=424242` |
