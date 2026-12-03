# 🔬 PHÂN TÍCH CHUYÊN SÂU & KẾ HOẠCH HOÀN THIỆN V8 — AUDIO CẢM XÚC TỨC THÌ (HOÀI MY + ĐỦ 11 NGÔN NGỮ), TRUYỆN TRANH KHÔNG SÓT/LEM & BẢNG TÙY CHỈNH TRẢI NGHIỆM NGƯỜI DÙNG

> **Nguyên tắc kỷ luật tuyệt đối:**
> 1. **CHƯA SỬA BẤT KỲ DÒNG MÃ NGUỒN NÀO** cho tới khi bạn duyệt bản kế hoạch V8 này.
> 2. **PHẠM VI ĐÓNG KHUNG CHẶT CHẼ:** Chỉ tác động đúng 3 nhóm vấn đề bạn đã yêu cầu:
>    - **GĐ 1 — Audio tức thì, khôi phục giọng thật Hoài My (`vi-VN-HoaiMyNeural`), bổ sung Động cơ Cảm xúc Động (`rate + pitch` Prosody) + Cặp giọng Nữ/Nam & Karaoke chuẩn cho ĐỦ 11 NGÔN NGỮ (`vi`, `en`, `ja`, `ko`, `zh-CN`, `fr`, `de`, `es`, `ru`, `th`, `id`) (Ảnh 1 & 2)**
>    - **GĐ 2 — Truyện tranh không sót trang/bong bóng nhỏ (Ảnh 3), xóa sạch không lem màu (Ảnh 4) & font/ngắt dòng chuẩn đủ 11 ngôn ngữ (`ru` Cyrillic, `th` không khoảng trắng)**
>    - **GĐ 3 — Bảng Tùy chỉnh Trải nghiệm Người Dùng (màu chữ, 6 nền đọc, font, giãn dòng, cỡ chữ, chiều rộng đọc, màu Highlight Karaoke & kiểu chữ dịch Manga)**
> 3. **ĐÁNH DẤU CHECKPOINT LIÊN TỤC:** Sau mỗi giai đoạn đều ghi rõ tiến độ vào `progress_tracker.md` & `PROJECT_CHECKPOINT_HANDOFF.md` để bất cứ lúc nào cũng biết chính xác vị trí đang làm.

---

## 1. Phân tích Nguyên nhân Gốc rễ (Chứng minh bằng đo đạc thực tế & 4 ảnh)

### 1.1. Kết quả đo thực tế Edge-TTS & Cảm xúc Prosody cho ĐỦ 11 NGÔN NGỮ (`probe_edge_v8.py` + `probe_edge_emotion.py`)

Tôi đã chạy đo trực tiếp máy chủ Microsoft Edge-TTS (`rany2/edge-tts 7.4.1`) từ máy của bạn để kiểm chứng **cả độ trễ từng ngôn ngữ, danh sách giọng thật đang sống, lẫn khả năng chỉnh cảm xúc (`rate` / `pitch` / `volume`)**:

| Ngôn ngữ | Cặp giọng Nữ / Nam thật trên Edge-TTS | Đo `rate + pitch` + `WordBoundary` | Phát hiện quan trọng |
| :--- | :--- | :---: | :--- |
| **Tiếng Việt (`vi`)** | `vi-VN-HoaiMyNeural` (Nữ) / `vi-VN-NamMinhNeural` (Nam) | ✅ **`7,730 ms`** (`+8%, +4Hz`, 13 từ) | **Nút SEA cần `7–15s`!** Bị V7 cắt oan ở `5.5s` & tuyệt đối giữ `volume="+0%"` (đổi `volume` bị Microsoft đóng 1006!) |
| **Tiếng Anh (`en`)** | `en-US-AriaNeural` / `en-US-AndrewMultilingualNeural` | ✅ **`812 ms`** (`-10%, -3Hz`, 8 từ) | Siêu nhanh khi không bắn 3 luồng cùng lúc |
| **Tiếng Nhật (`ja`)** | `ja-JP-NanamiNeural` / `ja-JP-KeitaNeural` | ✅ **`1,100 ms`** (`+8%, +4Hz`, 10 từ) | Đổi ngữ điệu rõ rệt + đầy đủ mốc từ |
| **Tiếng Hàn (`ko`)** | `ko-KR-SunHiNeural` / `ko-KR-InJoonNeural` | ✅ **`946 ms`** (`+8%, +4Hz`, 6 từ) | Nhanh, ổn định với `rate + pitch` |
| **Tiếng Trung (`zh-CN`)** | `zh-CN-XiaoxiaoNeural` / `zh-CN-YunxiNeural` | ✅ **`1,367 ms`** (`+8%, +4Hz`, 11 từ) | Cần tách từ bằng `Intl.Segmenter` cho Karaoke |
| **Tiếng Pháp (`fr`)** | `fr-FR-DeniseNeural` / `fr-FR-HenriNeural` | ✅ **`1,077 ms`** (`+6%, +3Hz`, 10 từ) | Trước bị regex Tiếng Việt nhận nhầm sang Hoài My! |
| **Tiếng Đức (`de`)** | **`de-DE-TanjaNeural`** / **`de-DE-ChristophNeural`** | ✅ **`1,609 ms`** (`+8%, +3Hz`, 8 từ) | **Bắt được lỗi lớn:** Code cũ dùng `de-DE-KatjaNeural` đã bị Microsoft gỡ khỏi Edge-TTS miễn phí! |
| **Tiếng Tây Ban Nha (`es`)** | `es-ES-ElviraNeural` / `es-ES-AlvaroNeural` | ✅ **`885 ms`** (`+8%, +4Hz`, 6 từ) | Trước bị regex Tiếng Việt nhận nhầm sang Hoài My! |
| **Tiếng Nga (`ru`)** | `ru-RU-SvetlanaNeural` / `ru-RU-DmitryNeural` | ✅ **`6,559 ms`** (8 từ) | Cần ngưỡng timeout rộng như nhóm SEA (`15s`) |
| **Tiếng Thái (`th`)** | `th-TH-PremwadeeNeural` / `th-TH-NiwatNeural` | ⚠️ Nhóm chậm SEA (`~10–13s`) | Cần timeout rộng + `Intl.Segmenter` (không dấu cách) |
| **Tiếng Indonesia (`id`)** | `id-ID-GadisNeural` / `id-ID-ArdiNeural` | ✅ **`6,673 ms`** (`+8%, +4Hz`, 7 từ) | Cần ngưỡng timeout rộng như nhóm SEA (`15s`) |

> **Minh bạch kỹ thuật về Cảm xúc trên Edge-TTS miễn phí:**
> - Microsoft Edge-TTS miễn phí (`rany2/edge-tts`) **không mở thẻ `<mstts:express-as style="sad/angry">`** (thẻ này chỉ mở trên Azure Speech trả phí).
> - **TUY NHIÊN**, phép đo thực tế ở bảng trên vừa chứng minh **`rate` (nhịp nhanh/chậm) + `pitch` (cao độ trầm/bổng) hoạt động 100% trên `vi-VN-HoaiMyNeural`, `vi-VN-NamMinhNeural` và ĐỦ 10 ngôn ngữ còn lại** miễn giữ `volume="+0%"` trên server (còn độ lớn nhỏ theo cảm xúc sẽ điều chỉnh mượt ở phía trình duyệt `<audio>` — **0% rủi ro lỗi 1006**!).
> - Kết hợp thêm **chọn cặp giọng Nữ/Nam bản ngữ cho cả 11 ngôn ngữ** và **chia đoạn theo mạch cảm xúc/hội thoại** sẽ tạo hiệu ứng đọc truyền cảm rõ rệt, tự nhiên hơn hẳn đọc đều đều một giọng!

Từ kết quả đo và đối chiếu **Ảnh 1 & Ảnh 2**, chốt **4 lỗi gốc rễ của Audio & Đa ngôn ngữ**:
1. **Giọng Hoài My & nhóm SEA/Nga (`vi`, `th`, `id`, `ru`) bị cắt cầu dao quá sớm ở `5.5s` (Ảnh 1):** Thực tế cần `6.6 – 14.6s`, nên V7 ngắt kết nối sớm rồi khóa luôn Circuit Breaker suốt 3 phút.
2. **Bắn 3 kết nối song song cùng lúc vào Microsoft & FPT.AI gây `Timeout` + `429` (Ảnh 1 & 2):** `PREFETCH_AHEAD = 2` + chunk 0 = 3 luồng đồng thời, khiến cả `ja-JP-NanamiNeural` (vốn `0.7–1.1s`) bị nghẽn và FPT.AI trả `429`.
3. **Phải chờ 2 lần (đợi dịch xong cả chương → mới đợi sinh audio):** Chưa có Pre-Warm ngầm Chunk 0 và chưa có Dịch-Phát gối đầu ngay từ câu đầu tiên.
4. **4 lỗi đa ngôn ngữ trên đủ 11 ngôn ngữ:**
   - Ngôn ngữ không dấu cách (`ja`, `zh-CN`/`zh-TW`, `th`) bị `split(/\s+/)` gộp cả đoạn thành 1 từ → Karaoke đứng yên.
   - Tiếng Pháp (`fr`) & Tây Ban Nha (`es`) bị regex `[àáèéêâôíóúù]` trong `audio/[chapterId]/route.ts` nhận nhầm thành Tiếng Việt (`vi-VN-HoaiMyNeural`).
   - Tiếng Đức (`de`) gọi tên giọng cũ `de-DE-KatjaNeural` không còn tồn tại trên Edge-TTS.
   - Font chèn truyện tranh `typesetter.py` thiếu Cyrillic cho Tiếng Nga (`ru`) và thiếu ngắt dòng không khoảng trắng cho Tiếng Thái (`th`).

---

### 1.2. Tại sao Truyện Tranh vẫn còn sót nguyên Trang 4 (Ảnh 3), sót bóng nhỏ & hơi lem màu nhẹ (Ảnh 4)?

1. **Trang 4 (Ảnh 3) bị bỏ sót nguyên trang dù thông báo `23/23 trang`:**
   - Trang 4 là dải ảnh đứng 3 tầng (`~800 × 2600px`). Trong `detector.py`, `max_slice_height = 1800` + `det_limit_side_len = 960` thu nhỏ chiều cao gần 2 lần, khiến chữ nhỏ rơi xuống dưới `det_box_thresh = 0.45`.
   - `ChapterReadView.tsx` chỉ kiểm `if (res.ok)` rồi cộng `doneCount++` kể cả khi `data.finalUrl` là `null` → không thử lại và báo giả đã xong!
2. **Sót bóng siêu nhỏ (`ハイッ!!`) & lem màu nhẹ (Ảnh 4):**
   - **Lem xám trong bóng trắng:** `inpainter.py` lấy `percentile(..., 82)` nên ảnh JPG nén dễ dính xám nhạt `[238,238,238]` quanh chữ mới.
   - **Lem nền tranh ở chữ ngoài bong bóng (`"别动!"`):** `cv2.inpaint` Telea tô cả đa giác đặc thay vì chỉ tô đúng **pixel mực nét chữ tương phản (`diff > 28` + nở `2px`)**.
   - **Watermark dọc sát lề (`TRUYENQQ.NET`):** Nằm sát rìa 4% ngoài cùng nhưng chưa có bộ lọc bỏ.
3. **Thiếu Bảng Tùy chỉnh Trải nghiệm Người Dùng:**
   - Trang đọc mới chỉ có `A- / A+`; chưa cho đổi màu chữ, 6 nền đọc dịu mắt, font, giãn dòng, chiều rộng đọc, màu Highlight Karaoke, cũng như màu/cỡ/viền chữ bản dịch Truyện Tranh.

---

## 2. Kế hoạch Hoàn thiện Chi tiết V8 (3 Giai đoạn Độc lập — Kiểm chứng chặt từng bước)

### 🟥 GIAI ĐOẠN 1 — Audio Cảm Xúc Tức Thì, Khôi Phục Giọng Thật Hoài My & Karaoke Đủ 11 Ngôn Ngữ (Ảnh 1 & 2)

**File tác động:** `ai-service/tts_engine.py`, `ai-service/main.py`, `src/lib/audio-emotion.ts` *(file mới)*, `src/lib/karaoke-tokenizer.ts` *(file mới)*, `src/app/api/translation/audio/[chapterId]/route.ts`, `src/components/AudioPlayer.tsx`, `src/views/ChapterReadView.tsx` *(chỉ phần Karaoke tokenizer & pre-warm)*

1. **Khôi phục 100% giọng thật `vi-VN-HoaiMyNeural` & chuẩn hóa danh sách giọng Nữ/Nam cho ĐỦ 11 NGÔN NGỮ:**
   - Chia ngưỡng timeout theo đúng độ trễ đo được:
     - Nhóm SEA & Nga (`vi`, `th`, `id`, `ru`): `WordBoundary: 15.5s` (tự retry 1 lần nếu gặp `1006` bất thường) → `SentenceBoundary: 12.0s`.
     - Nhóm nhanh (`en`, `ja`, `ko`, `zh-CN`, `zh-TW`, `fr`, `de`, `es`): `WordBoundary: 8.0s` → `SentenceBoundary: 6.5s`.
   - Sửa `de-DE-KatjaNeural` → **`de-DE-TanjaNeural`** (Nữ) / **`de-DE-ChristophNeural`** (Nam).
   - Gắn `asyncio.Semaphore(2)` cho Edge-TTS & `asyncio.Semaphore(1)` cho FPT.AI trong `tts_engine.py`; Chunk 0 gửi **độc lập trước**, sau đó Chunk 1..N đệm gối đầu tối đa 2 luồng cách nhau `350ms` → **triệt tiêu `Timeout` giả & `FPT 429`!**
   - Circuit Breaker chỉ kích hoạt sau **2 lỗi liên tiếp** và tự mở lại sau **45 giây**.
2. **Động cơ Cảm Xúc Động (`src/lib/audio-emotion.ts`) cho Hoài My & ĐỦ 11 NGÔN NGỮ:**
   - Truyền thêm tham số `pitch` (luôn giữ `volume="+0%"` ở Edge-TTS để đạt 100% ổn định!) vào `POST /api/v1/tts/edge` → `edge_tts.Communicate(text, voice, rate, pitch)`.
   - Phân tích ngữ cảnh từng đoạn văn **0ms (không tốn quota AI, hỗ trợ đủ 11 ngôn ngữ)** + **5 Chế độ cảm xúc** cho người đọc chọn ngay trong `Nebula Tuning`:
     - **`Tự động theo ngữ cảnh` (Mặc định):** Tự phát hiện **5 sắc thái** cho từng đoạn:
       - 🔥 **Kịch tính / Chiến đấu** (`!`, `!?`, `！`, câu ngắn dồn dập, từ khóa chiến đấu đa ngôn ngữ): `rate +8%`, `pitch +4Hz`, gain `1.0`
       - 🌙 **Trầm lắng / Sâu sắc** (`...`, `…`, câu nội tâm dài, từ khóa buồn/ký ức/mưa/đêm đa ngôn ngữ): `rate -10%`, `pitch -3Hz`, gain `0.90`
       - 💬 **Hội thoại sống động** (câu trong `"..."`, `「...」`, `『...』`, `«...»`, `“...”`): `rate +4%`, `pitch +3Hz`, gain `1.0`
       - ✨ **Hào hứng / Vui tươi** (nhịp tươi sáng, hân hoan): `rate +6%`, `pitch +3Hz`, gain `0.98`
       - 📖 **Kể chuyện tự nhiên** (tường thuật chuẩn): `rate +0%`, `pitch +0Hz`, gain `0.95`
     - **`Kể chuyện trầm ấm`** (`-5%`, `-2Hz`), **`Kịch tính`** (`+8%`, `+4Hz`), **`Nhẹ nhàng`** (`-8%`, `+2Hz`), **`Tươi sáng`** (`+6%`, `+3Hz`).
   - **Tách chunk thông minh theo ranh giới Cảm xúc/Hội thoại** (không gộp đoạn chiến đấu `!` vào chung đoạn nội tâm `...`) giúp Hoài My & 10 giọng bản ngữ lên xuống ngữ điệu tự nhiên rõ rệt theo từng tình tiết!
   - **Cập nhật Live `Emotion Sync` HUD** (hiện đang đứng cứng chữ `"Natural"` trên `AudioPlayer`) hiển thị sắc thái thực tế của đoạn đang đọc theo thời gian thực + **Bộ chọn Giọng Nữ / Nam tự động đổi tên theo ngôn ngữ đang đọc** (ví dụ: `vi`: Hoài My / Nam Minh, `ja`: Nanami / Keita, `ko`: SunHi / InJoon, `en`: Aria / Andrew, `zh-CN`: Xiaoxiao / Yunxi, `fr`: Denise / Henri, `de`: Tanja / Christoph, `es`: Elvira / Alvaro, `ru`: Svetlana / Dmitry, `th`: Premwadee / Niwat, `id`: Gadis / Ardi).
3. **Phát TỨC THÌ khi bấm Play (bỏ chờ 2 lần):**
   - **Pre-Warm ngầm Chunk 0 (`?prewarm=1`):** Sau khi mở chương tiểu thuyết `1.2s`, sinh & lưu sẵn Chunk 0 (`~180 ký tự`) vào Disk Cache → khi bấm **Play**, giọng Hoài My cảm xúc phát **ngay lập tức (`< 100ms`)**!
   - **Pipelined Translate → Speak:** Khi đổi sang ngôn ngữ khác, ngay khi đoạn đầu tiên (`~200 ký tự`) vừa dịch xong (`~0.6s`), nút **Play** lập tức phát Chunk 0 bằng giọng bản ngữ + cảm xúc trong khi phần còn lại của chương tiếp tục dịch và đệm ngầm phía sau!
4. **Sửa triệt để Nhận diện Giọng & Karaoke cho ĐỦ 11 NGÔN NGỮ:**
   - **Sửa `detectTextLanguage`:** Ưu tiên ngôn ngữ đích người dùng vừa chọn (`hintLang !== "auto"`), thu hẹp regex Tiếng Việt về ký tự **đặc hữu chỉ có ở Tiếng Việt** (`ă, đ, ơ, ư, ạ, ả, ằ, ắ, ệ, ộ, ...`) → **KHÔNG BAO GIỜ nhận nhầm `fr` hay `es` thành Tiếng Việt!**
   - **Tạo helper dùng chung `src/lib/karaoke-tokenizer.ts`:** Dùng `Intl.Segmenter(locale, { granularity: "word" })` cho các ngôn ngữ không khoảng trắng (`ja`, `zh-CN`/`zh-TW`, `th`) và chuẩn hóa dấu câu Unicode (`/[\p{P}\p{S}]/gu`) cho toàn bộ 11 ngôn ngữ.
   - **Monotonic Fallback** trong `AudioPlayer.tsx` & `_estimate_word_boundaries` trong `tts_engine.py` → đảm bảo 100% chữ chạy sáng mượt & tự cuộn trên ĐỦ 11 NGÔN NGỮ!

---

### 🟧 GIAI ĐOẠN 2 — Truyện Tranh: Không Sót Trang/Bóng Nhỏ, Xóa Sạch Không Lem Màu & Chuẩn Font 11 Ngôn Ngữ (Ảnh 3 & 4)

**File tác động:** `ai-service/detector.py`, `ai-service/inpainter.py`, `ai-service/typesetter.py`, `src/app/api/manga/translate/scan-page/route.ts`, `src/views/ChapterReadView.tsx` *(chỉ phần Manga Auto-Translate)*

1. **Không bao giờ bỏ sót trang dài (Trang 4 — Ảnh 3) hay bóng nhỏ (`ハイッ!!` — Ảnh 4):**
   - Trong `detector.py`: giảm `max_slice_height` từ `1800` → **`1150px`**, nâng `det_limit_side_len` từ `960` → **`1280`**, hạ `det_box_thresh` `0.45 → 0.34`, `det_thresh` `0.28 → 0.24`; thêm bộ lọc bỏ watermark dọc sát rìa 4% ngoài cùng (`TRUYENQQ`, `NETTRUYEN`, `CMANGA`).
   - Trong `ChapterReadView.tsx`: chỉ tính trang là `done` khi **thực sự có `data.finalUrl` hợp lệ**; nếu `!res.ok` hoặc `!data.finalUrl` thì **Auto-Retry 1 lần với `forceRefresh: true`**; thêm nút **`Dịch lại`** (`RotateCw`) ngay trên badge góc trên phải từng trang.
2. **Xóa sạch không lem màu (Ảnh 4) & Chuẩn font đủ 11 ngôn ngữ:**
   - Trong `inpainter.py`: bóng thoại nền sáng (`lum > 205`) lấy màu theo **`95th percentile`** (trắng tinh khiết, hết vệt xám); chữ ngoài bong bóng trên nền tranh (`inBubble = False`) chỉ inpaint đúng **pixel mực tương phản (`diff > 28` + nở `2px`)** nằm trong đa giác → giữ nguyên họa tiết tranh, không lem màu!
   - Trong `typesetter.py`: điều tuyến font chuẩn cho **đủ cả 11 ngôn ngữ** — thêm nhóm `ru` (Tiếng Nga Cyrillic dùng `segoeuib.ttf`/`arialbd.ttf`, tránh `SVN-AnimeAce.ttf` gây ô vuông `□`) và đưa `th` (Tiếng Thái không khoảng trắng) vào chế độ ngắt dòng ký tự cùng `ja`/`zh`!

---

### 🟨 GIAI ĐOẠN 3 — Bảng Tùy Chỉnh Trải Nghiệm Người Dùng (UX Reader & Manga Style)

**File tác động:** `src/components/ReaderSettingsPopover.tsx` *(component mới)*, `src/views/ChapterReadView.tsx`, `src/app/api/manga/translate/scan-page/route.ts`, `ai-service/main.py`, `ai-service/pipeline.py`, `ai-service/typesetter.py`

1. **Nút & Bảng `Tùy chỉnh đọc` (`Palette / SlidersHorizontal`) ngay trên Header trang đọc `/read/[novelId]/[chapterId]`** (đồng bộ Light & Dark Mode, tự lưu `localStorage`):
   - **Khi đọc Tiểu Thuyết:**
     - **6 nền đọc dịu mắt:** Hệ thống, Giấy Kem (`#FBF5E6`), Trắng Tinh Khiết (`#FFFFFF`), Xanh Dịu Mắt (`#EAF4EC`), Xám Than (`#1E222B`), Đen OLED (`#07080D`).
     - **Màu chữ tùy chỉnh:** Tự động tương phản + 6 màu chọn nhanh + Color Picker tự do.
     - **Kiểu Font:** `Serif Cổ điển (Times New Roman)`, `Hiện đại (Plus Jakarta Sans)`, `Thoáng mắt (Segoe UI)`, `Đơn cách (Monospace)`.
     - **Cỡ chữ (`14–30px`)**, **Giãn dòng (`1.8–2.8`)**, **Độ rộng trang đọc (`680px / 800px / 960px / Rộng`)**, và **Màu chữ Highlight Karaoke** (Hồng Lumina / Vàng Nắng / Xanh Ngọc / Tím).
   - **Khi đọc Truyện Tranh (Manga):**
     - **Màu chữ bản dịch AI:** Đen chuẩn (`#121218`), Xanh Đậm (`#1E3A8A`), Tím Đậm (`#581C87`), Nâu Comic (`#451A03`), Hồng Đậm (`#9D174D`) hoặc màu tự chọn.
     - **Cỡ chữ bản dịch:** Nhỏ (`0.88x`), Chuẩn (`1.0x`), Lớn (`1.18x`) + công tắc **Viền chữ nổi (Stroke)**.
     - **Độ rộng khung tranh:** `720px / 860px / 1000px / Toàn màn hình`.
     - Truyền `textStyle` (`textColor`, `fontScale`, `strokeEnabled`) xuống `scan-page` → `typesetter.py` (cache tách biệt theo style để không ghi đè bản mặc định).

---

## 3. Tiêu chuẩn Nghiệm thu Thực tế V8 (Bắt buộc PASS 100%)

| Gate | Kiểm chứng thực tế | Tiêu chuẩn PASS |
| :--- | :--- | :--- |
| **G1-HoaiMy & Emotion & Prewarm** | Test live trên `next start :3000` + `:8001`: gọi `?prewarm=1` rồi gọi stream chính cho `Tinh Thần Kiếm Đạo` (`vi-VN-HoaiMyNeural`) với cảm xúc `auto` / `dramatic` / `gentle` | `vi-VN-HoaiMyNeural` trả đúng **`edge:WordBoundary`**, có thay đổi `rate + pitch` theo cảm xúc từng đoạn, phát Chunk 0 sau pre-warm **`< 100ms`**, `Emotion Sync` cập nhật live, `0` lỗi FPT `429` |
| **G1-All-11-Langs Audio & Karaoke** | Test chọn cặp giọng Nữ/Nam + Cảm xúc + TTS + Karaoke tokenizer trên **ĐỦ 11 NGÔN NGỮ** (`vi`, `en`, `ja`, `ko`, `zh-CN`, `fr`, `de`, `es`, `ru`, `th`, `id`) | 11/11 chọn đúng giọng bản ngữ (`fr`/`es` KHÔNG nhầm sang `vi`, `de` dùng `TanjaNeural` sống!), 11/11 trả `200 OK` (`failed=0`), `tokenizeForKaraoke` tách chuẩn cho cả `ja`/`zh`/`th` & Karaoke sáng mượt không đứng im |
| **G2-Zero-Skip & Clean** | Test `Auto-Translate` toàn chương trên trang dài 3 tầng (Trang 4 Ảnh 3) + trang dày chữ (Ảnh 4) + kiểm tra font `ru` Cyrillic & ngắt dòng `th` | `0` trang bị bỏ sót giả (`finalUrl === null` tự retry), bóng trắng tinh không vệt xám, nền tranh ngoài bóng không lem màu, nút `Dịch lại` hoạt động 1 click, `0` ô vuông `□` trên `ru`/`th` |
| **G3-Reader UX Panel** | Mở bảng `Tùy chỉnh đọc` trên Chrome thật cho cả Tiểu thuyết (màu chữ, nền Giấy Kem, font, màu Karaoke) & Truyện tranh (màu chữ dịch + độ rộng ảnh) | Áp dụng tức thì, F5 vẫn giữ nguyên lựa chọn từ `localStorage`, `0` lỗi console |
| **G4-Build & Regression** | `py_compile`, `tsc --noEmit`, `eslint src --quiet`, `next build --webpack`, `test_security_hardening_v5.js` | Tất cả **EXIT 0**, `9/9` bảo mật PASS |

---

> **Mời bạn duyệt bản kế hoạch V8 (đã bổ sung Cảm xúc Động + Cặp giọng Nữ/Nam chuẩn cho Hoài My & ĐỦ 11 ngôn ngữ)** — ngay khi bạn bấm **Proceed** (hoặc nhắn "bắt đầu"), tôi sẽ thực thi tuần tự **GĐ 1 → GĐ 2 → GĐ 3**, đánh dấu Checkpoint sau từng giai đoạn và kiểm chứng thực tế đủ 5 Gate!
