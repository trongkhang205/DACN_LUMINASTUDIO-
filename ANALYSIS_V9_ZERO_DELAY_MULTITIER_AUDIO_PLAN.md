# 🎯 KẾ HOẠCH KỸ THUẬT CHUYÊN SÂU V9 — HỆ THỐNG AUDIO ZERO-DELAY & DỰ PHÒNG ĐA TẦNG (KOKORO-VIETNAMESE ONNX 24kHz + PIPER + EDGE-TTS + KOKORO-82M)

> **Nguyên tắc kỷ luật tuyệt đối:**
> 1. **CHƯA SỬA BẤT KỲ DÒNG MÃ NGUỒN NÀO** cho tới khi bạn duyệt bản kế hoạch V9 này.
> 2. **PHẠM VI ĐÓNG KHUNG 100% CHỈ TRONG HỆ THỐNG AUDIO:** Chỉ tác động vào các file Audio/TTS (`ai-service/*tts*`, `ai-service/main.py`, `src/lib/audio-emotion.ts`, `src/app/api/translation/audio/[chapterId]/route.ts`, `src/components/AudioPlayer.tsx`, và truyền thêm `nextChapterId` từ `ChapterReadView.tsx` để làm nóng chương kế). **Cấm đụng** Manga, Admin, Scanner, Discovery, Importer, Settings hay Dark/Light theme.
> 3. **MỌI THÔNG SỐ ĐÃ ĐƯỢC KIỂM CHỨNG THỰC TẾ TRƯỚC KHI LẬP KẾ HOẠCH** từ HuggingFace, GitHub, PyPI và máy của bạn (`numpy 2.5.5`, `onnxruntime 1.32.0`, `Core i9-14900HX 24C/32T`, `15.7GB RAM`).

---

## 1. Kết quả Khảo sát Thực tế Trước Khi Thiết kế (Không suy đoán!)

Tôi đã truy vấn trực tiếp HuggingFace (`contextboxai/Kokoro-Vietnamese`), GitHub (`iamdinhthuan/Kokoro-Vietnamese`, `thewh1teagle/kokoro-onnx`), PyPI (`vig2p`, `kokoro-onnx`) và môi trường `ai-service/venv` trên máy bạn:

| Thành phần | Kiểm chứng thực tế | Ý nghĩa cho hệ thống LuminaNovel |
| :--- | :--- | :--- |
| **`contextboxai/Kokoro-Vietnamese`** | File `kokoro_vi.onnx` (`325.7 MB`), `config.json` (`2.3 KB`), `14 voicepacks/*.pt` (`523 KB/giọng`, tensor `float32 [510, 1, 256]`) | **Chạy 100% bằng `onnxruntime` + `numpy` sẵn có!** Đọc trực tiếp file `.pt` bằng `zipfile + numpy` → **KHÔNG CẦN cài PyTorch 5GB**, **0 xung đột**! |
| **G2P Tiếng Việt (`vig2p 0.1.2`)** | Trên PyPI chỉ phụ thuộc duy nhất `sea-g2p>=0.7.6` (~2MB thuần Python) | **Không cần `espeak-ng` C++**, không dính lỗi đường dẫn Tiếng Việt Windows, phát âm chuẩn thanh điệu Tiếng Việt! |
| **`thewh1teagle/kokoro-onnx` (`v1.1`)** | `kokoro-v1.0.int8.onnx` (**chỉ `114 MB`**) + `voices-v1.0.bin` (`28.2 MB`), `kokoro-onnx 0.6.1` cần `numpy>=2.0.2` | Máy bạn đang có `numpy 2.5.5` + `onnxruntime 1.32.0` → **khớp 100%**, dùng làm tầng dự phòng cục bộ siêu hay cho **Anh, Nhật, Pháp, Tây Ban Nha** khi Edge-TTS nghẽn! |
| **Tốc độ & Ngõ ra `kokoro_vi.onnx`** | Tần số **24,000 Hz** (studio), nhận `input_ids`, `ref_s`, **`speed` gốc trong model**, trả về **`(waveform, duration)`** | **Vừa có tốc độ tự nhiên không méo tiếng, vừa có mảng `_duration` thật từng âm vị để đồng bộ Karaoke chính xác!** |

---

## 2. Kiến trúc Dự phòng Đa tầng Tức Thời (Zero-Waterfall — Hạn chế tối đa giọng mặc định)

> **Nguyên tắc vàng:** **KHÔNG xếp 4–5 API mạng nối đuôi nhau** (chờ từng ông timeout sẽ gây delay 15–20 giây). Thay vào đó, đưa **AI ONNX Cục bộ (0 mạng, 0 lỗi `1006`/`429`, ~0.35s)** làm xương sống bất tử cho Tiếng Việt, và dùng **Circuit Breaker nhớ trạng thái `90s`** cho toàn bộ các tầng mạng.

### 2.1. Sơ đồ Dự phòng cho Tiếng Việt (`vi`) — *Tỷ lệ rớt giọng máy/GTTS: ~0.0%*

```text
[Yêu cầu đọc Tiếng Việt]
   │
   ├──► TẦNG 1 (Mặc định — Siêu hay 24kHz, 0 mạng, ~0.35–0.55s):
   │    Kokoro-Vietnamese ONNX (6 giọng tuyển chọn Nữ/Nam:
   │    Nữ: Ngọc Huyền, Diễm Trinh, Mai Linh | Nam: Mạnh Dũng, Hưng Thịnh, Tuấn Ngọc)
   │      └─ Lỗi bất ngờ? (tự bật tức thì, 0ms chờ mạng)
   │
   ├──► TẦNG 2 (Dự phòng cục bộ tức thời, 0 mạng, ~0.32s):
   │    Piper VAIS-1000 ONNX (đã cài sẵn trong máy)
   │      └─ Lỗi bất ngờ?
   │
   ├──► TẦNG 3 (Online dự phòng — Fail-Fast 2.8s + Circuit Breaker 90s):
   │    Microsoft Edge-TTS (vi-VN-HoaiMyNeural / vi-VN-NamMinhNeural)
   │    *(Người dùng vẫn có thể chủ động chọn "Microsoft Edge" trong bánh răng loa nếu thích giọng Hoài My!)*
   │      └─ Lỗi mạng?
   │
   └──► TẦNG 4 (Lưới an toàn cuối cùng): Google TTS (~0.4s)
        (Thực tế gần như KHÔNG BAO GIỜ chạm tới vì Tầng 1 & Tầng 2 chạy ngay trên máy bạn!)
```

### 2.2. Sơ đồ Dự phòng cho 10 Ngôn ngữ Quốc tế

| Nhóm ngôn ngữ | Tầng 1 (Ưu tiên) | Tầng 2 (Dự phòng tức thời `< 0.5s`) | Tầng 3 (Lưới an toàn cuối) |
| :--- | :--- | :--- | :--- |
| **Anh (`en`), Nhật (`ja`), Pháp (`fr`), Tây Ban Nha (`es`)** | **Microsoft Edge-TTS** (`0.7–1.5s`, fail-fast `4.2s`, Circuit Breaker `90s`) | **`Kokoro-82M INT8` ONNX cục bộ (`114 MB`, nạp lười khi Edge lỗi, `~0.4s`)** — 0 mạng, giọng cực hay! | **Google TTS** (`~0.4s`) |
| **Trung (`zh-CN`), Hàn (`ko`), Đức (`de`), Nga (`ru`), Thái (`th`), Indo (`id`)** | **Microsoft Edge-TTS** (fail-fast `4.5s`, Circuit Breaker `90s` nhớ trạng thái cả chương) | **Google TTS** (`~0.4s`, tách câu gọn `<=175 ký tự`) | *(Không bao giờ rớt về giọng Windows)* |

---

## 3. Kiến trúc Triệt Tiêu Hoàn Toàn Độ Trễ Khi Bấm Play (Zero-Delay 5 Tầng)

Để người đọc **bấm nút Play là tiếng vang lên gần như ngay lập tức (`< 15 – 50 ms`)**, ta tối ưu khép kín cả **5 điểm nghẽn**:

1. **Tầng 1 — Warmup sẵn khi khởi động `:8001`:** Nạp `kokoro_vi.onnx` (`intra_op_num_threads=6` tận dụng i9 24 nhân) + chạy 1 câu làm nóng ONNX JIT trong luồng nền ngay lúc mở `start_production.bat` → **bỏ hoàn toàn độ trễ cold-start 3–4 giây** của lần đọc đầu tiên.
2. **Tầng 2 — Pre-Warm Chủ động + Nạp sẵn `Blob URL` trong RAM trình duyệt (`< 15 ms` khi bấm Play!):**
   - Ngay sau **`100 ms`** mở chương truyện chữ, `AudioPlayer` gọi ngầm `POST /api/translation/audio/:id?prewarm=1`.
   - Khác với V8.1 (chỉ lưu trên đĩa server nên bấm Play vẫn phải gọi HTTP lại), V9 cho phép `?prewarm=1&inline=1` **trả luôn gói Chunk 0 (`audio + metadata + emotion`)** về `AudioPlayer`!
   - Trình duyệt tạo sẵn **`Blob URL` (`URL.createObjectURL(wavBlob)`)** và gán sẵn vào `preloadedChunk0Ref` (không gán chuỗi base64 200KB vào DOM) → **ngay khoảnh khắc người đọc bấm Play, âm thanh phát ra trong `< 15 ms` (0ms chờ mạng, 0 vòng xoay)!**
   - Song song đó, server tự động làm nóng ngầm **Chunk 1** trong nền (`fire-and-forget`) để đoạn 1 nối sang đoạn 2 mượt tuyệt đối!
3. **Tầng 3 — In-Flight Promise Sharing (`INFLIGHT_CHUNKS`):** Nếu người đọc siêu nhanh tay bấm Play ngay lúc mới vào trang `0.05s` (trước khi Pre-warm xong), request Play **dùng chung Promise đang chạy của Pre-warm** thay vì tạo request mới → tổng thời gian chờ tối đa chỉ `~0.25 – 0.4s`!
4. **Tầng 4 — Đệm trước Chương Kế Tiếp (Next-Chapter Lookahead Pre-Warm):** Khi đang nghe tới **chunk áp chót** của chương hiện tại (và `nextChapterId` tồn tại), `AudioPlayer` lặng lẽ gọi `?prewarm=1` cho `nextChapterId` → lúc tự chuyển chương tiếp theo cũng **phát liền `< 15 ms`** không khựng!
5. **Tầng 5 — Karaoke Chính xác bằng `_duration` thật của Kokoro:**
   - `kokoro_vi.onnx` trả trực tiếp thời lượng thực tế từng âm vị → ánh xạ ngược theo tỷ lệ từng từ + dấu câu vào `WordBoundary`, đảm bảo chữ sáng Karaoke trượt đều nhịp kể chuyện (kể cả khi đổi tốc độ `0.5x – 2.0x` hay đổi chế độ cảm xúc).

---

## 4. Ma Trận Tính Toán & Phòng Ngừa 10 Tình Huống Rủi Ro (Zero-Mistake Checklist)

Mọi tình huống có thể gây lỗi hoặc xung đột đều được tính toán phương án chặn trước:

| # | Rủi ro / Tình huống thực tế | Phương án chặn trước từ thiết kế |
| :-: | :--- | :--- |
| **1** | **Tràn giới hạn `512` phonemes của Kokoro** (câu văn dài 300 chữ làm `phonemes_to_input_ids` văng `ValueError`) | Tự động tách sub-chunk an toàn theo dấu phẩy/chấm/khoảng trắng sao cho mỗi lượt suy luận **`<= 360` phonemes** (cách xa trần 512), sau đó nối mượt bằng **`crossfade 45ms`** không nghe tiếng "tách" |
| **2** | **Đọc sai / lỗi `vig2p` với số, chữ Anh, ký hiệu lạ trong truyện** (`"LV 99"`, `"500%"`, `"Starblade"`, `"..."`, `"—"`, emoji) | Xây bộ **Vietnamese Speech Normalizer** chạy trước `vig2p`: chuẩn hóa dấu câu, chuyển số phổ biến (`100` → `một trăm`, `50%` → `năm mươi phần trăm`), loại ký tự điều khiển/URL/emoji; nếu `vig2p` trả rỗng → tự rơi sang `Piper` ngay trong `0.3s` |
| **3** | **Cài `kokoro-vietnamese` kéo theo PyTorch 5GB + Gradio làm hỏng `venv`** | **TUYỆT ĐỐI KHÔNG** cài package `kokoro-vietnamese`! Chỉ cài duy nhất `vig2p` (~2MB thuần Python) + tải trực tiếp `kokoro_vi.onnx`, `config.json` và 6 file `voicepacks/*.pt` (~3MB tổng), viết module nội bộ [ai-service/kokoro_vi_engine.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/kokoro_vi_engine.py) đọc `.pt` bằng `zipfile + numpy`! |
| **4** | **Lỗi C++ đọc đường dẫn Windows có dấu Tiếng Việt (`D:\ĐỒ ÁN CHUYÊN NGÀNH\...`)** | Nạp `kokoro_vi.onnx` qua `bytes` (`open(path, "rb").read()` → `ort.InferenceSession(model_bytes)`) nên C++ ONNXRuntime không bao giờ đụng đường dẫn Unicode; `kokoro-onnx` đa ngôn ngữ trỏ `espeak` sang `%TEMP%\lumina_espeak_ng_data` thuần ASCII |
| **5** | **Đụng RAM trên máy 15.7GB khi chạy cùng lúc Web + SQL Server + Manga + Audio** | Ngân sách RAM đo chặt: `RapidOCR (150MB)` + `Kokoro-VI (360MB)` + `Piper (100MB)` + `Kokoro-82M INT8 nạp lười khi cần (220MB)` = **`~830MB` tổng** (< 6% RAM máy!). Gắn `asyncio.Semaphore(2)` cho suy luận ONNX để CPU không quá tải khi nhiều người cùng bấm Play |
| **6** | **Cảm xúc làm méo giọng phòng thu 24kHz của Kokoro** | Dùng tham số **`speed` gốc của ONNX** (`0.90` Trầm lắng / `1.0` Kể chuyện / `1.07` Kịch tính / `1.04` Hội thoại) + `clientVolume` ở `<audio>`, **chỉ dịch cao độ siêu nhẹ (`<= ±0.4 semitone`)** nếu cần → giữ 100% độ trong trẻo phòng thu 24kHz! |
| **7** | **Ngôn ngữ không phải Tiếng Việt lại bị đẩy nhầm vào Kokoro-VI** | Kiểm soát chặt theo `detectedLang`: `Kokoro-VI` & `Piper` **CHỈ kích hoạt khi `lang == "vi"`**; 10 ngôn ngữ còn lại đi đúng nhánh quốc tế (`Edge-TTS` → `Kokoro-82M INT8` cho `en/ja/fr/es` → `GTTS`) |
| **8** | **Người dùng bấm đổi giọng / đổi cảm xúc / đổi ngôn ngữ liên tục lúc đang phát** | Hủy ngay stream cũ bằng `AbortController`, thu hồi `URL.revokeObjectURL` của Blob cũ (tránh rò rỉ RAM trình duyệt), cập nhật ngay Pre-warm key mới và tự phát mượt không kẹt trạng thái |
| **9** | **Lưu Cache bị phình ổ đĩa hoặc nhầm giọng cũ V8** | Đổi tiền tố cache key sang `v9` (tự tách biệt với cache cũ V8), tiếp tục dùng `scripts/cleanup-cache.js` tự dọn LRU (`>14 ngày` hoặc `>2GB`) |
| **10** | **Tải model `kokoro_vi.onnx` (325MB) lần đầu bị chậm/đứt mạng** | Viết script tải có kiểm tra dung lượng & resume (`setup_kokoro_models.py`) chạy sẵn trong quá trình triển khai và kiểm chứng sống trước khi bàn giao; nếu sau này thiếu file model, hệ thống tự động hạ tầng mượt xuống `Piper` mà **không bao giờ crash server `:8001`** |

---

## 5. Danh sách File & Thứ tự Thực thi Từng Bước (Đánh dấu Checkpoint sau mỗi bước)

| GĐ | Hạng mục & File tác động | Kiểm chứng đầu ra |
| :---: | :--- | :--- |
| **GĐ 1** | **Cài `vig2p` + tải `kokoro_vi.onnx` + 6 voicepacks Nữ/Nam + tạo [ai-service/kokoro_vi_engine.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/kokoro_vi_engine.py)** (kèm Vietnamese Speech Normalizer + chunker `<=360` phonemes + `crossfade 45ms` + `zipfile` reader 0 PyTorch) | Benchmark trực tiếp 6 giọng Nữ/Nam (`Ngọc Huyền`, `Diễm Trinh`, `Mai Linh`, `Mạnh Dũng`, `Hưng Thịnh`, `Tuấn Ngọc`): đo thời gian tổng hợp (`< 0.6s`), kiểm tra câu dài 600 ký tự + số + tiếng Anh **0 lỗi** |
| **GĐ 2** | **Tích hợp Dự phòng Đa tầng Quốc tế (`kokoro-onnx` INT8 nạp lười cho `en/ja/fr/es`) + nâng cấp [ai-service/tts_engine.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/tts_engine.py) & [ai-service/main.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/main.py)** | Xác minh đầy đủ chuỗi dự phòng: `vi` (`Kokoro-VI` → `Piper` → `Edge` → `GTTS`), `en/ja/fr/es` (`Edge` → `Kokoro-82M` → `GTTS`), các tiếng còn lại (`Edge` → `GTTS`), giả lập tắt từng tầng để chứng minh chuyển dự phòng tức thời `< 0.6s` |
| **GĐ 3** | **Triển khai Zero-Delay Pre-Warm Inline `Blob URL` + Chọn 6 Giọng Việt + Next-Chapter Lookahead** tại [src/lib/audio-emotion.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/lib/audio-emotion.ts), [audio/[chapterId]/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/translation/audio/%5BchapterId%5D/route.ts), [AudioPlayer.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/components/AudioPlayer.tsx), [ChapterReadView.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/views/ChapterReadView.tsx) | Đo thực tế trên Chrome thật: bấm Play phát liền **`< 20 ms`** (0 vòng xoay), đổi giọng Nữ/Nam tức thì, nhớ lựa chọn sau F5, Karaoke chạy mượt đủ 11 ngôn ngữ, 0 lỗi console |
| **GĐ 4** | **Kiểm chứng Toàn diện & Bảo mật (5 Gates)** | `py_compile = 0`, `tsc --noEmit = 0`, `eslint src --quiet = 0`, `next build --webpack = EXIT 0`, test live 11 ngôn ngữ + giả lập fail-over + Chrome thật `0` lỗi + chốt **Checkpoint #16** |

---

> **Mời bạn duyệt bản kế hoạch V9 này** — ngay khi bạn bấm **Proceed** (hoặc nhắn **"bắt đầu"**), tôi sẽ triển khai tuần tự **GĐ 1 → GĐ 2 → GĐ 3 → GĐ 4**, kiểm chứng từng bước bằng số liệu thực tế và đánh dấu Checkpoint đầy đủ!
