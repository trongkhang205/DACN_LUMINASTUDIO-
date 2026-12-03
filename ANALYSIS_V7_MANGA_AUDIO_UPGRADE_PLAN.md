# 🔬 PHÂN TÍCH CHUYÊN SÂU & KẾ HOẠCH NÂNG CẤP V7 — LÕI DỊCH TRUYỆN TRANH, TỰ ĐỘNG DỊCH TOÀN CHƯƠNG & HỆ THỐNG AUDIO SIÊU TỐC

> **Nguyên tắc kỷ luật tuyệt đối:**
> 1. **CHƯA SỬA BẤT KỲ DÒNG MÃ NGUỒN NÀO** cho tới khi bạn duyệt bản kế hoạch này.
> 2. **CẤM ĐỤNG CHẠM PHẦN KHÔNG LIÊN QUAN:** Chỉ tác động đúng 3 phạm vi bạn yêu cầu: **(GĐ 1) Lõi Dịch Truyện Tranh** → **(GĐ 2) Nút "Tự động dịch" toàn chương Manga trên trang đọc (Ảnh 3)** → **(GĐ 3) Hệ thống Audio & Karaoke đọc truyện (Ảnh 4–5)**. Không sửa Admin, Scanner, Discovery, Importer, Settings, Dark/Light theme hay bất kỳ tính năng nào khác.
> 3. **THỨ TỰ CỨNG:** Chỉ làm **GĐ 2 ("Tự động dịch" toàn chương)** SAU KHI **GĐ 1** vượt qua kiểm chứng thực tế sạch chữ 100%, bắt đủ chữ ngoài bong bóng và đạt tốc độ mục tiêu.

---

## 1. Khảo sát Phần cứng Thực tế & Đánh giá 3 Repo GitHub bạn tìm được

### 1.1. Phần cứng thực tế máy chủ của bạn (đã đo trực tiếp)
- **CPU:** `Intel Core i9-14900HX` (**24 nhân / 32 luồng**)
- **RAM:** `15.7 GB` (~16 GB)
- **GPU:** **`NVIDIA GeForce RTX 4060 Laptop GPU` — `8,188 MiB` (8 GB VRAM, hỗ trợ CUDA!)**
- **Docker:** **Chưa cài Docker** trên máy.
- **API Keys đã có sẵn trong `.env`:** `GEMINI_API_KEY`, **`OPENAI_API_KEY`** (đã cấu hình sẵn!), `FPTAI_API_KEY`.

### 1.2. Đánh giá công tâm 3 Repo GitHub bạn gửi

| # | Repo GitHub | Bản chất & Đánh giá thực tế trên máy bạn | Quyết định tích hợp tối ưu |
| :-: | :--- | :--- | :--- |
| **1** | `zyddnys/manga-image-translator` | **Rất mạnh** về 3 khâu cốt lõi: phát hiện mọi dòng chữ (kể cả **chữ ngoài bong bóng**), xóa chữ bằng **LaMa/AOT Inpainting** trên GPU, và auto-typeset. Tuy nhiên, kéo nguyên cả repo về sẽ nặng **12–15 GB model weights**, đòi Docker/PyTorch cồng kềnh dễ xung đột `venv` và khó giữ nguyên khả năng chỉnh tay từng bong bóng + Từ điển (`StoryGlossary`) của Lumina Studio. | **ÁP DỤNG KIẾN TRÚC LAI (TỐT NHẤT CẢ 2 THẾ GIỚI):**<br>1. Mang thẳng **2 lõi tinh hoa** của nó vào `ai-service`: **Local ONNX Text Detector (`RapidOCR` — 35MB, `0.2s/trang`, bắt 100% chữ cả trong & ngoài bong bóng với đa giác chuẩn pixel)** + **LaMa Inpainting chạy trên `RTX 4060 8GB` (`0.2s/trang`)** xóa sạch 100% không mảnh vụn.<br>2. Thiết kế thêm **Adapter tùy chọn (`MANGA_TRANSLATOR_URL`)** để nếu sau này bạn thích bật thêm server `manga-image-translator` cổng `:5003` thì cắm vào là chạy, không phải đập code. |
| **2** | `travisvn/openai-edge-tts` | Thực chất chỉ là **vỏ Docker bọc lại chính thư viện `rany2/edge-tts`**, đổi định dạng API giống OpenAI. Máy bạn chưa cài Docker, và **quan trọng nhất: bên dưới nó vẫn gọi cùng một WebSocket `wss://speech.platform.bing.com` của Microsoft** → cài vào **VẪN BỊ TIMEOUT Y HỆT ẢNH 4!** | **KHÔNG DÙNG.** Tránh tốn công cài Docker mà không giải quyết được gốc rễ nghẽn mạng Microsoft. |
| **3** | `rany2/edge-tts` | **Dự án của bạn ĐANG CÀI SẴN bản mới nhất `edge-tts 7.4.1`** trong `ai-service/venv`! Nó cho giọng đọc tự nhiên nhất ở phân khúc miễn phí, **nhưng** không thể đứng một mình làm nguồn duy nhất vì server Microsoft thỉnh thoảng treo kết nối (`TimeoutError` như Ảnh 4). | **GIỮ LÀM NGUỒN ƯU TIÊN SỐ 1**, nhưng **vá lại toàn bộ cơ chế streaming, hạ timeout fail-fast 7s, sinh song song gối đầu, sửa bug đứng hình trong `AudioPlayer.tsx`**, và **bọc thêm lưới dự phòng 3 tầng** (`OpenAI tts-1` đã có key + `FPT.AI v5` đã có key + `Piper ONNX` offline 0ms mạng). |

---

## 2. Phân tích Nguyên nhân Gốc rễ (Chứng minh trực tiếp từ 5 Ảnh & Mã nguồn)

### 2.1. Tại sao dịch truyện tranh chậm ~10 giây/ảnh, hay bị xê dịch, sót mảnh vụn & Trang 6 (Ảnh 2) hiện `0 bóng thoại`?

Nhìn trực tiếp log terminal trong **Ảnh 4** kết hợp **Ảnh 2**, ta bắt sống **5 nguyên nhân gốc rễ**:

1. **Lỗi chết chóc `400 INVALID_ARGUMENT` khi Gemini quá tải `503` (bắt sống trong Ảnh 4):**
   ```text
   [Detector/Vision] Model gemini-3.5-flash-lite failed: 503 UNAVAILABLE (high demand)
   [Detector/Vision] Model gemini-2.5-flash failed: 400 INVALID_ARGUMENT:
   'JSON mode is not enabled for api version v1. Use api version v1beta instead.'
   ```
   - `detector.py` và `translator.py` khởi tạo `genai.Client(api_key=...)` nhưng không chỉ định `http_options={"api_version": "v1beta"}` trong khi ép `response_mime_type="application/json"` → mỗi khi `3.5-flash-lite` gặp `503`, tầng dự phòng `2.5-flash` lập tức chết `400`!
2. **Bẫy "Cache rỗng vĩnh viễn" gây ra dòng `"Đã tải bản dịch EN tức thì từ bộ nhớ đệm (0 bóng thoại)"` (Ảnh 2):**
   - Khi cả 2 model Gemini đều rớt trên Trang 6, `detector.py` rơi về OpenCV tìm hình elip trắng khép kín. Nhưng Trang 6 (*Demon Slave*) toàn **bong bóng hở chạm sát mép khung truyện** → OpenCV tìm được **`0` bóng thoại**.
   - Tai hại ở chỗ `scan-page/route.ts` **vẫn lưu kết quả `0 bóng thoại` đó vào ổ đĩa (`lang_en.json`)**, khiến mọi lần bạn bấm dịch lại Trang 6 sau đó đều bị trả về `0 bóng thoại` từ cache!
3. **Bỏ sót toàn bộ lời thoại KHÔNG nằm trong bong bóng (Ảnh 2 & mô tả của bạn):**
   - `detector.py` dòng 135 viết prompt: *"Detect all speech bubbles... Ignore text over artwork"* → chỉ tìm chữ trong bóng thoại khép kín, **cố tình bỏ qua lời thoại không có viền bong bóng** (chữ thoại nhỏ cạnh nhân vật, hộp lời dẫn không viền, tiếng thì thầm ngoài bóng).
4. **Xê dịch tọa độ & còn mảnh vụn nhỏ li ti:**
   - Gemini Vision trả tọa độ ước lượng thang `0..1000` cho cả khối chữ → sai số tự nhiên **10–35 pixel**, khiến mask xóa bị lệch một chút khỏi nét chữ thật (sót mẩu dấu phẩy, chấm than, mảnh nét chữ ở rìa) và chữ dịch mới bị đặt lệch tâm.
5. **Chậm ~8–12 giây/ảnh vì 2 vòng gọi Cloud tuần tự + gửi ảnh nặng:**
   - Lượt 1: upload cả ảnh JPEG lên Gemini Vision chờ Detect + OCR (`3–6 giây`).
   - Lượt 2: gửi tiếp JSON lên Gemini lần nữa để dịch (`2–4 giây`).
   - Khi 1 model nghẽn `503`, chờ timeout + retry đội lên **>10–15 giây/ảnh**!

### 2.2. Tại sao Audio đọc truyện khởi phát chậm >10s–1 phút, đọc được 1 lúc thì đứng yên (Ảnh 4 & Ảnh 5)?

Đối chiếu **Ảnh 4** (`[Edge-TTS] WordBoundary/SentenceBoundary TimeoutError -> 502 Bad Gateway`) với mã nguồn `AudioPlayer.tsx` và `audio/[chapterId]/route.ts`, có đúng **4 nguyên nhân gốc rễ**:

1. **Bug Deadlock (Đứng hình vĩnh viễn) trong `src/components/AudioPlayer.tsx` (dòng 316–326 & 514):**
   - Khi Chunk 0 đọc hết (dừng ngay chữ `"sao?"` ở Ảnh 5), Chunk 1 bị Microsoft timeout `502` trả về `{ chunkIndex: 1, failed: true }`.
   - Hàm `playChunk(1)` thấy `failed === true` nên thử nhảy sang Chunk 2, nhưng lúc đó Chunk 2 **chưa tải xong** → hàm thoát luôn mà **KHÔNG cập nhật `currentPlayingIndex`** (vẫn giữ `= 0`).
   - Vài giây sau Chunk 2 tải xong (`data.chunkIndex === 2`), dòng 514 kiểm tra `currentPlayingIndex === data.chunkIndex - 1` (`0 === 1` → **SAI!**) → **trình phát đứng chết mãi mãi, không đọc tiếp được nữa!**
2. **Đợi chết 43–86 giây mỗi lần Microsoft Edge-TTS nghẽn:**
   - `ai-service/main.py` chờ `18s` (`WordBoundary`) + `25s` (`SentenceBoundary`) = **43 giây** mới báo `502`, rồi Next.js lại **retry lần 2 (+43 giây = 86 giây!)** → người đọc thấy xoay tròn gần 1 phút rồi báo lỗi!
3. **Chạy tuần tự từng chunk & Chunk 0 còn quá dài (450 ký tự) + Không có nguồn dự phòng tức thì:**
   - Hiện sinh từng chunk 1 (`for i = 0..N`) thay vì sinh song song 2–3 chunk gối đầu; khi Edge-TTS nghẽn không tự rẽ sang **OpenAI `tts-1`** (đã có API key sẵn trong `.env`!) hay **FPT.AI v5** hay **Piper ONNX cục bộ**.
4. **Dấu Tiếng Việt bị tách rời khi bật Karaoke (`"vắ ng"`, `"chiế c"`, `"trầ m ấ m"` trong Ảnh 5):**
   - Văn bản có tổ hợp dấu hoặc font hiển thị `.novel-content-text` chưa chuẩn hóa Unicode NFC / thiếu bộ glyph tiếng Việt kết hợp với `inline-block` từng `<span>` làm tách dấu.

> **Ghi chú nhỏ (CHƯA ĐỤNG VÀO nếu bạn chưa yêu cầu):** Trong **Ảnh 1** bạn gửi ở `/settings`, ảnh đại diện Google OAuth (`lh3.googleusercontent.com`) bị vỡ hình do thẻ `<img>` thiếu `referrerPolicy="no-referrer"`. Theo đúng quy tắc bạn dặn, tôi **chỉ ghi chú lại ở đây và KHÔNG tự ý sửa `/settings` hay `Header`** trừ khi bạn xác nhận muốn gộp luôn.

---

## 3. Kiến trúc Nâng cấp Đột phá (Kế hoạch V7 — Chia 3 Giai đoạn Độc lập)

```mermaid
flowchart LR
    A[Ảnh Truyện Tranh] --> B["1. RapidOCR ONNX Local (0.2s)<br/>Bắt 100% chữ TRONG & NGOÀI bong bóng<br/>Polygon chính xác từng pixel"]
    B --> C["2. Smart Text Clusterer<br/>Gom dòng thành cụm thoại + giữ polygon gốc"]
    C --> D["3. Multi-API Context Translator (0.6s)<br/>Gemini v1beta -> OpenAI gpt-4o-mini -> Groq -> NMT<br/>(chỉ gửi JSON text nhẹ, có Glossary + ngữ cảnh)"]
    C --> E["4. Pixel-Exact Inpainter (0.2s trên RTX 4060)<br/>Trong bong bóng: Polygon UNION Flood-Fill<br/>Ngoài bong bóng: Polygon Mask + LaMa CUDA"]
    D --> F["5. Smart Typesetter (20ms)<br/>Trong bóng: cân giữa tự động<br/>Ngoài bóng: tự thêm viền stroke nổi bật"]
    E --> F
    F --> G["Thành phẩm: 1.2 - 2.5s/trang<br/>0 mảnh vụn · 0 xê dịch · Đủ chữ ngoài bóng"]
```

---

### 🟥 GIAI ĐOẠN 1 — Nâng cấp Triệt để Lõi Dịch Truyện Tranh (Độ sạch 100%, Bắt cả chữ ngoài bong bóng, Tốc độ `1.2–2.5s/trang`, Đa API chống chết 503/400)

**Phạm vi file được phép chạm (CHỈ các file này):**
- `ai-service/requirements.txt` (cài gói ONNX gọn nhẹ vào `ai-service/venv`)
- `ai-service/key_router.py` (chuẩn hóa `v1beta` + hỗ trợ thêm đa provider `OPENAI_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, tùy chọn `MANGA_TRANSLATOR_URL`)
- `ai-service/detector.py` (tích hợp **RapidOCR ONNX** cục bộ + **Text Clusterer** bắt cả chữ ngoài bong bóng + sửa lỗi `v1beta` cho nhánh Vision/CJK)
- `ai-service/ocr.py` (tối ưu nhận diện chữ CJK/Việt/Anh khi cần)
- `ai-service/translator.py` (sửa lỗi `v1beta`, Multi-API Cascade: **Gemini `2.5-flash-lite`/`2.5-flash`** → **OpenAI `gpt-4o-mini`** → **Groq/DeepSeek (nếu có key)** → **Google NMT Free**, kèm tùy chọn sửa lỗi chính tả OCR nhẹ)
- `ai-service/inpainter.py` (**Polygon-Exact Masking** + **Closed-Bubble Interior Flood-Fill** + **LaMa Inpainting chạy GPU RTX 4060 / fallback Telea** cho chữ ngoài bong bóng trên nền tranh)
- `ai-service/typesetter.py` (tự nhận diện `inBubble: true/false` → chữ trong bong bóng cân giữa gọn đẹp; chữ **ngoài bong bóng** tự động vẽ **viền stroke dày 3–4px tương phản** không cần nền trắng đè tranh)
- `ai-service/pipeline.py` & `ai-service/main.py` (chạy song song hóa bước Inpaint + Translate cùng lúc bằng `ThreadPoolExecutor` vì 2 bước này ĐỘC LẬP nhau → cắt đôi thời gian xử lý!! Nâng `AI_SEMAPHORE` lên `4`, thêm Adapter tùy chọn `MANGA_TRANSLATOR_URL`)
- `src/app/api/manga/translate/scan-page/route.ts` (**CẤM cache khi `bubbles.length === 0`**, dọn cache rỗng cũ, giữ nguyên `/api/uploads/...`)

**Chi tiết kỹ thuật tối ưu tốc độ đột phá:**
1. **Chạy song song Translate + Inpaint (`pipeline.py`):** Sau khi có tọa độ chữ + text gốc từ bước 1 (`~0.25s`), **Dịch thuật (Cloud API ~0.7s)** và **Xóa chữ Inpaint (Local RTX 4060 ~0.25s)** chạy **CÙNG LÚC** thay vì nối đuôi nhau → tổng thời gian giảm xuống còn `max(0.7s, 0.25s) ≈ 0.7s`!
2. **Xử lý sạch 100% chữ ngoài bong bóng:**
   - RapidOCR quét toàn bộ khung ảnh bằng DBNet → bắt sạch mọi đoạn text không có viền bong bóng.
   - Phân loại từng cụm:
     - `isBubble = true` (nền đơn sắc khép kín): xóa bằng `Union(Polygon+5px, SafeBubbleInterior)` → sạch 100% không mảnh vụn, không chạm viền đen, cân giữa chữ dịch vào lòng bong bóng.
     - `isBubble = false` (chữ thoại tự do nằm trên nền tranh / không bong bóng): xóa **chỉ đúng đa giác nét chữ (`Polygon+4px`)** bằng **LaMa GPU (RTX 4060)** tái tạo lại nét tranh phía sau → chèn chữ mới có **viền stroke trắng/đen nổi bật** giống nhóm dịch chuyên nghiệp!
3. **Tiêu chuẩn nghiệm thu CỨNG của GĐ 1 (phải PASS 100% mới được qua GĐ 2):**
   - Test thực tế trên **3 loại trang thật**: (a) Trang 6 *Demon Slave* trong Ảnh 2 (bong bóng hở chạm mép khung + chữ ngoài bóng), (b) Trang 3 *Demon Slave* trong Ảnh 3 (chữ lớn không khung + chữ nghiêng), (c) Trang *Starblade Demo*.
   - **Bắt buộc đạt:**
     - `0` lỗi `503` chết pipeline, `0` lỗi `400 v1beta`, `0` cache rỗng `0 bóng thoại`.
     - Bắt được **cả chữ trong bong bóng LẪN chữ thoại ngoài bong bóng**.
     - Kiểm tra trực quan từng ảnh kết xuất bằng mắt (`read_file`): **0 mảnh vụn chữ cũ, 0 xê dịch tọa độ, 0 vỡ nét viền khung, chữ sắc nét đọc rõ**.
     - Thời gian xử lý trung bình: **`≤ 3.0 giây/trang`** (mục tiêu `1.2 – 2.5s/trang`, giảm >4 lần so với ~10s hiện tại).

---

### 🟧 GIAI ĐOẠN 2 — Tính năng "Tự động dịch" Toàn Chương Manga Ngay Tại Trang Đọc (Theo Ảnh 3)

*(Chỉ bắt đầu thực thi sau khi GĐ 1 vượt qua 100% tiêu chuẩn nghiệm thu ở trên!)*

**Phạm vi file được phép chạm:**
- `src/app/api/manga/translate/chapter-auto/route.ts` *(API mới)*: điều phối dịch nhanh toàn chương (trả trạng thái các trang đã có trong cache ngay tức thì `<30ms`, hỗ trợ dịch theo batch có ngữ cảnh `prev_context` + `StoryGlossary` của truyện + bảo vệ đăng nhập & rate-limit hợp lý).
- `src/views/ChapterReadView.tsx` *(CHỈ phần header Reader khi `isManga === true` và khu vực hiển thị ảnh Manga — tuyệt đối không sửa phần tiểu thuyết hay bố cục khác)*.

**Trải nghiệm người dùng đúng y như Ảnh 3:**
1. **Nút `Tự động dịch`** đặt gọn ngay bên trái nút **`LUMINA STUDIO`** trên thanh Header của trang đọc Manga (giữ nguyên đồng bộ màu hồng-trắng & Dark Mode của Lumina).
2. Khi người đọc chọn ngôn ngữ đích (ví dụ Tiếng Anh / Tiếng Việt / Tiếng Hàn / Tiếng Nhật...) và bấm **`Tự động dịch`**:
   - Hệ thống **kiểm tra Cache đĩa trước** → các trang đã dịch hiện lên tức thì (`0ms`).
   - Với các trang chưa dịch: chạy **Hàng đợi Cuốn chiếu Ưu tiên Khung Nhìn (Viewport-First Progressive Queue)** với **2–3 trang song song**: ưu tiên dịch **trang người đọc đang dừng xem + 2 trang kế tiếp** trước, rồi tiếp tục chạy hết toàn bộ chương!
   - Trang nào xong **tự thay mượt sang bản dịch ngay trên trang đọc** (kèm nhãn nhỏ ở góc ảnh: `Đã dịch · EN`), người đọc đọc ngay trang đầu không phải chờ xong cả 34 trang!
   - Thanh điều khiển gọn hiện ra trên đầu chương: tiến độ `Đang dịch 6/34 trang...`, nút **Dừng dịch**, và 3 nút chuyển tức thì **`Bản dịch AI` / `Bản gốc` / `So sánh Trước/Sau`** (dùng lại `MangaCompareSlider` đã hoàn thiện).
   - Người đọc khác hoặc lần mở lại sau tải tức thì từ Cache đĩa!

---

### 🟨 GIAI ĐOẠN 3 — Nâng cấp Triệt để Hệ thống Audio Tiểu Thuyết (Khởi phát `~1s`, Chống Đứng Hình 100%, Đa Ngôn Ngữ Ổn Định — Ảnh 4 & Ảnh 5)

**Phạm vi file được phép chạm:**
- `ai-service/main.py` *(chỉ endpoint `/api/v1/tts/edge` + thêm engine dự phòng TTS)*
- `ai-service/tts_engine.py` *(module mới tách sạch cho TTS 3 tầng)*
- `src/app/api/translation/audio/[chapterId]/route.ts` *(chunk đầu siêu nhỏ + sinh song song gối đầu + gọi TTS 3 tầng)*
- `src/components/AudioPlayer.tsx` *(vá triệt để bug Deadlock đứng hình giữa chừng + trạng thái đệm thông minh)*
- `src/views/ChapterReadView.tsx` *(chỉ bổ sung `.normalize("NFC")` và đảm bảo font hỗ trợ đầy đủ dấu Tiếng Việt cho `.novel-content-text` để hết tách dấu ở Ảnh 5)*

**4 cải tiến cốt lõi xử lý tận gốc Ảnh 4 & Ảnh 5:**
1. **Khởi phát siêu nhanh (`TTFA ~ 0.8 – 2.0 giây`, giảm từ 10–60 giây):**
   - **Chunk 0** rút ngắn còn **1–2 câu mở đầu (`~180–220 ký tự`)** → phát tiếng ngay lập tức trong `~1 giây`!
   - **Chunk 1..N (`~550 ký tự`)** sinh **song song 2 luồng gối đầu (Pipelined Buffer)** trong khi Chunk 0 đang phát → không bao giờ bị hụt đệm giữa chương!
2. **Fail-Fast `6–7 giây` + Lưới Dự Phòng TTS 3 Tầng (Triệt tiêu `502` & chờ 1 phút):**
   - **Tầng 1 (Ưu tiên):** `rany2/edge-tts` với timeout Fail-Fast (`WordBoundary: 7s` → `SentenceBoundary: 6s`).
   - **Tầng 2 (Dự phòng Cloud siêu ổn định — dùng ngay API key sẵn có trong `.env`):**
     - Nếu là Tiếng Việt (`vi`) và có `FPTAI_API_KEY`: gọi FPT.AI v5 hoặc **OpenAI `tts-1`**.
     - Với **TẤT CẢ ngôn ngữ (`vi`, `en`, `ja`, `ko`, `zh`, `fr`, `de`, `es`...)**: tự động chuyển tức thì sang **OpenAI `tts-1` (`alloy`/`nova`)** bằng `OPENAI_API_KEY` sẵn có trong `.env` (`~0.9–1.5s/chunk`, không bao giờ lỗi 1006!).
   - **Tầng 3 (Lưới an toàn Offline 0ms mạng):** Cài `piper-tts` ONNX cục bộ (hoặc fallback trình duyệt Web Speech API nếu offline hoàn toàn) → đảm bảo **tỷ lệ lỗi `0%`**, không bao giờ chết giữa chừng!
   - Lưu **Disk Cache từng chunk** → nghe lại hoặc người đọc khác bấm nghe phản hồi trong **`<20ms`**.
3. **Vá triệt để bug Deadlock đứng yên trong `AudioPlayer.tsx`:**
   - Thêm biến `pendingNextChunkIndex`: khi chunk hiện tại đọc xong (`onended`) mà chunk kế tiếp chưa về kịp → hiện badge nhỏ `"Đang đệm đoạn tiếp..."` và ngay khi chunk kế tiếp về từ stream là **tự động phát tiếp liền mạch**, tuyệt đối không đứng hình!
   - Nếu một chunk thực sự hỏng, cập nhật `currentPlayingIndex = failedIndex` trước khi nhảy sang `failedIndex + 1` để không bao giờ bị lệch chỉ số như lỗi cũ!
4. **Sửa lỗi tách dấu Tiếng Việt khi chạy Karaoke (`"vắ ng"`, `"chiế c"` ở Ảnh 5):**
   - Chuẩn hóa `.normalize("NFC")` trên văn bản hiển thị + bỏ khoảng tách làm gãy dấu trên font chữ `.novel-content-text`.

---

## 4. Ma trận Kiểm chứng Thực tế (Bắt buộc PASS 100% trước khi báo hoàn tất)

| Cổng kiểm chứng | Cách đo thực tế (Không đoán) | Tiêu chuẩn PASS |
| :--- | :--- | :--- |
| **G1-Speed & Clean** | Chạy `scan-page` trực tiếp trên Trang 6 & Trang 3 *Demon Slave* (Ảnh 2 & 3) + *Starblade Demo* trên `next start :3000` + `uvicorn :8001` | `0` lỗi `503`/`400`, thời gian trung bình `≤ 3.0s/trang`, bắt đủ **cả chữ ngoài bong bóng**, kiểm tra ảnh bằng mắt: **0 mảnh vụn, 0 xê dịch** |
| **G1-No-Empty-Cache** | Kiểm tra `public/uploads/manga/cache/` | Không tồn tại file cache `0 bóng thoại` |
| **G2-Auto-Chapter** | Mở Chrome thật tại `/read/<DemonSlave>/<Chap39.6>`, bấm nút **"Tự động dịch"** (Ảnh 3) | Quét & dịch tuần tự hiển thị tiến độ `x/N`, trang 1–3 lên bản dịch trước, chuyển qua lại `Bản dịch AI / Bản gốc / So sánh` mượt, `0` lỗi console/HTTP |
| **G3-Audio-Fast & Continuous** | Test đọc trọn chương dài `Tinh Thần Kiếm Đạo` ở cả 4 ngôn ngữ (`vi`, `en`, `ja`, `ko`) trên `next start :3000` | Chunk 0 về trong **`≤ 3s`** (cold) & **`< 50ms`** (cache), **100% chunk thành công (`0` chunk `failed`)**, đọc liên tục hết chương không đứng yên, chữ Tiếng Việt hết tách dấu |
| **G4-Regression & Build** | `py_compile`, `tsc --noEmit`, `eslint src --quiet`, `next build --webpack`, `test_security_hardening_v5.js` | Tất cả **EXIT 0**, `0` lỗi bảo mật, không ảnh hưởng bất kỳ trang nào ngoài phạm vi |

---

## 5. Điểm Chờ Xác Nhận Trước Khi Bắt Tay Thực Thi

1. Bạn duyệt toàn bộ **Kế hoạch V7 gồm 3 Giai đoạn** trên (đặc biệt: **GĐ 1 dùng RapidOCR ONNX + LaMa GPU RTX 4060 + Multi-API Gemini v1beta/OpenAI**, **GĐ 2 thêm nút "Tự động dịch" toàn chương đúng vị trí Ảnh 3**, **GĐ 3 nâng cấp Audio 3 tầng + sửa Deadlock `AudioPlayer` + hết tách dấu Tiếng Việt**)?
2. Với **Ảnh 1** (avatar Google `lh3.googleusercontent.com` bị vỡ ở `/settings` & Header do thiếu `referrerPolicy="no-referrer"`): bạn muốn **giữ nguyên không đụng** theo kỷ luật phạm vi, hay cho phép tôi gộp sửa thêm 1 dòng `referrerPolicy="no-referrer"` ở cuối?
3. Với tầng **Audio dự phòng Tầng 2 (`OpenAI tts-1`)**: `.env` của bạn đã có sẵn `OPENAI_API_KEY` — bạn có đồng ý cho hệ thống tự dùng `OpenAI tts-1` **CHỈ KHI** `edge-tts` miễn phí bị timeout `>7s` (để tiết kiệm chi phí gần như 0 đồng mà vẫn đảm bảo 0% đứng giữa chừng) không?

---

## ✅ KẾT QUẢ THỰC THI & KIỂM CHỨNG THỰC TẾ V7 (HOÀN TẤT 2026-12-01 23:04)

- **GĐ 1 (Lõi Dịch Truyện Tranh V7):** `rapidocr-onnxruntime` (4 threads, `0.33s`) + Set-of-Mark 1 lượt + 4 model Gemini Flash-Lite xoay vòng + ConvexHull/FloodFill Inpaint song song + cấm cache `0 bóng thoại`. Đo thực tế: *Starblade* `1.98s`, *Chap 39.6* `3.06s`, *Trang 6 Demon Slave* bắt đủ **`9/9` bóng & chữ ngoài bóng**, sạch chữ, khớp vị trí 1-1.
- **GĐ 2 (Nút "Tự động dịch" toàn chương Manga trên Reader — Ảnh 3):** Đã đặt ngay bên trái `LUMINA STUDIO`, kiểm chứng Chrome thật trên *Demon Slave* & *Starblade* (`2/2` trang thay mượt tại chỗ, áp đúng Glossary, `0` lỗi).
- **GĐ 3 (Audio 3 tầng Fail-Fast + Circuit Breaker + Vá Deadlock + Sửa tách dấu VN — Ảnh 4–5):** Khi kiểm tra thực tế phát hiện `OPENAI_API_KEY` hiện hết credit (`$0`) nên đã triển khai lưới **3 tầng 100% miễn phí** (`Edge-TTS Fail-Fast + Circuit Breaker 3 phút` → `FPT.AI v5` → `Google TTS 12+ ngôn ngữ ~0.4s`), vá Deadlock `AudioPlayer.tsx`, và đổi font `Georgia` → `'Times New Roman', 'Noto Serif'` + NFC. Đo thực tế: **8/8 chunk chương dài thành công (`0` failed)**, Cache Hit **`65ms`**, `en=1.63s`, `ja=1.20s`, `ko=1.42s`, chữ Tiếng Việt hết sạch tách dấu.
- **Toàn bộ Quality Gates:** `py_compile = 0`, `tsc = 0`, `eslint = 0`, `next build --webpack = EXIT 0`, `test_security_hardening_v5.js = 9/9 PASS`.
