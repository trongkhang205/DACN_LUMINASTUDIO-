# 🔬 PHÂN TÍCH CHUYÊN SÂU 8 LỖI THỰC TẾ & KẾ HOẠCH VÁ TRIỆT ĐỂ (V6)

> **Phương pháp làm việc:** Toàn bộ 8 vấn đề bạn phát hiện khi tự test bản Production local đã được **kiểm chứng bằng bằng chứng sống** (truy vấn SQL Server thật, đọc tận mắt ảnh `inpainted.jpg` & `final_ko.jpg`, chạy đo sống `edge-tts`, test tải 37 ảnh thật của `Demon Slave` qua `/api/proxy`, kiểm tra hành vi phục vụ file động của `next start`).
> **Cam kết:** **CHƯA SỬA BẤT KỲ DÒNG CODE NÀO** cho tới khi bạn xem kỹ nguyên nhân gốc rễ và bấm **Duyệt (Proceed)** kế hoạch 5 đợt bên dưới.

---

## PHẦN A — PHÂN TÍCH NGUYÊN NHÂN GỐC RỄ TỪNG ẢNH (CÓ BẰNG CHỨNG ĐO THỰC TẾ)

### 🔊 ẢNH 1 — Audio khi dịch sang ngôn ngữ khác (Anh/Nhật/Hàn): delay 10s+, đọc mỗi con số hoặc báo `timeout 45000ms` / `status code 500`
- **Bằng chứng đo trực tiếp bằng `probe_edge_tts.py`:**
  - Chữ Anh + giọng Anh (`en-US-AriaNeural`): **`1.59s`**, `84 KB`, `34 WordBoundary` ✅
  - Chữ Nhật + giọng Nhật (`ja-JP-NanamiNeural`): **`2.24s`**, `120 KB`, `46 WordBoundary` ✅
  - Chữ Hàn + giọng Hàn (`ko-KR-SunHiNeural`): **`3.80s`**, `72 KB`, `16 WordBoundary` ✅
  - Chữ Nhật + giọng Việt (`vi-VN-HoaiMyNeural` — *đúng lỗi bạn gặp!*): **`12.07s` → `ERR ConnectionClosedBeforeAudio (1006)`** ❌
  - Chữ Anh + giọng Việt (`vi-VN-HoaiMyNeural`): **`10.83s` → `ERR ConnectionClosedBeforeAudio (1006)`** ❌
  - Chữ Việt + giọng Việt với `WordBoundary`: thỉnh thoảng bị Microsoft ngắt `1006` (`11.69s`), trong khi `SentenceBoundary` trả về `76 KB` bình thường ✅
- **3 nguyên nhân gốc rễ:**
  1. **Khóa cứng giọng Tiếng Việt cho mọi ngôn ngữ:** [AudioPlayer.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/components/AudioPlayer.tsx#L55,L266) và [audio/[chapterId]/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/translation/audio/%5BchapterId%5D/route.ts#L113-L118) luôn gửi `voice = "vi-VN-HoaiMyNeural"` dù nội dung đã dịch sang Nhật/Hàn/Anh → giọng Việt không phát âm được chữ Kanji/Kana/Hangul nên chỉ đọc lẹt đẹt vài con số rồi bị Microsoft đóng kết nối `1006` → retry 2 lần × timeout 45s.
  2. **Thiếu fallback nhanh khi `WordBoundary` bị `1006`:** [ai-service/main.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/main.py#L240-L250) chỉ thử đúng `WordBoundary`; khi gặp `1006` liền ném `500` thay vì chuyển ngay sang `SentenceBoundary` + ước lượng mốc từ để phát tiếng ngay.
  3. **Log thừa ở dịch NMT:** [nmt-translator.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/lib/manga-translator/nmt-translator.ts#L385-L397) luôn gọi `Edge Translate Auth` (đã bị Microsoft khóa `404`) rồi mới chuyển sang Google Free Translator → mất thêm độ trễ mỗi lần đổi ngôn ngữ.

---

### 🎨 ẢNH 2 — Chèn chữ vào bong bóng Manga bị CHỒNG CHỮ CŨ + CHỮ MỚI, lỗi ô vuông `□` và lọt chữ Tiếng Việt vào bản Tiếng Hàn
Mở trực tiếp 2 ảnh hệ thống vừa tạo (`public/uploads/manga/cache/bfdbc3cb63fca10d6559/inpainted.jpg` & `final_ko.jpg`) + test `probe_runtime_public.js` đã lộ rõ **3 lỗi chồng lên nhau**:
1. **Lỗi #1 — Next.js Production (`next start`) TRẢ `404` CHO MỌI FILE TẠO MỚI TRONG `public/` SAU KHI BUILD!**
   - Bằng chứng đo sống:
     - `/uploads/demo/cover_novel_1.png` (có sẵn trước khi start): **`200 OK`**
     - `/uploads/manga/cache/.../final_ko.jpg` & file tạo lúc chạy: **`404 Not Found`**!
   - Hệ quả: `final_ko.jpg` bị `404`, thẻ `<img onError>` trong [MangaStudioView.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/views/MangaStudioView.tsx#L1108-L1113) tự rơi về **`originalUrl` (ảnh gốc còn nguyên chữ tiếng Anh)**, nên lớp chữ dịch bị vẽ đè thẳng lên chữ gốc!
2. **Lỗi #2 — Inpainter cắt cụt hình elip nhỏ hơn vùng chữ nên TẨY SÓT CHỮ Ở 2 ĐẦU:**
   - Trong `analysis.json`, Gemini Vision trả về **khung chữ ôm sát dòng chữ** (`236×28px`), KHÔNG phải cả bong bóng oval lớn.
   - Nhưng [inpainter.py](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/ai-service/inpainter.py#L24-L29) lại vẽ 1 hình elip thu nhỏ `0.45 × bw` vào giữa khung `236×28` đó → **chỉ tẩy khúc giữa, để sót nguyên `"Li..."`, `"...ut!"`, `"The..."`, `"...g!"`, `"I will..."`, `"...hat!"` ở 2 đầu!**
3. **Lỗi #3 — Ép Glossary Tiếng Việt khi đang dịch sang Tiếng Hàn (`ko`):**
   - [scan-page/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/manga/translate/scan-page/route.ts#L137,L184) nạp nguyên `StoryGlossary` có `targetTerm: "Lâm Phong"`, `"Tinh Thần Kiếm"` (Tiếng Việt) khi người dùng đang dịch sang Tiếng Hàn → AI nhét `"Tinh Thần Kiếm이 각성하고 있어!"` → font tiếng Hàn không có dấu tiếng Việt `ầ`, `ế` nên in ra ô vuông **`Tinh Th□n Ki□m이`**!

---

### 🔍 ẢNH 3 — Bấm nút "So sánh" hiện dải trắng bị cắt cụt, không thấy ảnh
- **Nguyên nhân gốc rễ:** Chính là hệ quả trực tiếp của **Lỗi #1 ở Ảnh 2**:
  - [MangaCompareSlider.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/components/MangaCompareSlider.tsx#L44-L62) lấy chiều cao của ảnh `translatedUrl` (`/uploads/manga/cache/.../final_ko.jpg`) để bung khung hiển thị, còn ảnh gốc nằm `position: absolute; inset: 0`.
  - Vì `final_ko.jpg` bị Next.js Production trả **`404`**, ảnh có `height = 0px` → toàn bộ hộp so sánh bị sụp xuống còn đúng 1 dải ~40px chỉ lòi 2 nhãn `"Bản gốc"` / `"Bản dịch AI"` và nút kéo hồng!

---

### ⚡ ẢNH 4 — Scanner AI: cào 215 chap quá lâu, thoát trang là dừng, phải đợi xong mới cào bộ khác được
- **Nguyên nhân gốc rễ trong [scanner/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/admin/scanner/route.ts#L747-L753) và [AdminScannerView.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/views/AdminScannerView.tsx#L39-L91):**
  1. **Cào tuần tự 1 chương/lần + ép ngủ `1.5s–3.5s` mỗi chương:** 215 chương × ~3.5s = **12–15 phút/bộ**!
  2. **Gắn chặt vòng lặp vào 1 HTTP Stream của tab hiện tại:** Khi rời khỏi `/admin/scanner`, React unmount làm ngắt kết nối stream, không còn chỗ xem lại tiến độ; và nút quét khóa cứng `isScanning = true` nên không thể xếp thêm bộ truyện thứ 2, thứ 3 vào hàng đợi chạy nền.

---

### 📥 ẢNH 5 — Trang "Nhập truyện" (`/admin/importer`): giao diện trắng xóa khó hiểu + xoay xong chỉ lấy được ảnh bìa (và 6 chương rác!)
- **2 nguyên nhân gốc rễ:**
  1. **Lỗi màu Dark-only trên nền Light Admin:** [app/admin/importer/page.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/admin/importer/page.tsx#L62-L125) dùng `text-white`, `bg-white/5`, `bg-white text-slate-950` từ giao diện tối cũ → trên nền trắng-hồng Admin hiện tại, tiêu đề & nhãn bị **chữ trắng trên nền trắng (tàng hình)**!
  2. **Không hỗ trợ link `truyenqq.com.vn`:** Trong DB thật, bộ `Ta Trời Sinh Đã Là Nhân Vật Phản Diện` bạn nhập qua trang này bị lưu sai thành `type: 0` (Tiểu thuyết) với 6 chương text rác (`715` ký tự/chương) vì [api/admin/importer/route.ts](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/admin/importer/route.ts#L156,L218) chỉ kiểm tra `url.includes('nettruyen') || url.includes('truyen-tranh')`, không có `Referer`, không phát hiện được ảnh manga trên `truyenqq.com.vn`.

---

### ✅ ẢNH 6 — Trang "Duyệt truyện" (`/admin/discovery`): nút bấm trắng trơn tàng hình + cào xong bộ truyện nhưng danh sách chờ duyệt hiện `[0]`
- **2 nguyên nhân gốc rễ:**
  1. **Mâu thuẫn luồng duyệt:** Cả [scanner/route.ts:398](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/admin/scanner/route.ts#L398) lẫn [importer/route.ts:183](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/api/admin/importer/route.ts#L183) đều lưu thẳng **`isApproved: true`** (tự công khai luôn), nhưng thông báo toast lại ghi *"Vui lòng phê duyệt để công khai"* → Admin vào `/admin/discovery` (chỉ lọc `isApproved: false`) thấy **`[0]`**!
  2. **Lỗi màu Dark-only giống Ảnh 5:** [AdminDiscoveryView.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/views/AdminDiscoveryView.tsx#L105-L129) dùng `text-white` (tiêu đề tàng hình) và nút `bg-nebula text-white` (không có màu nền hồng đậm nên ra **nút trắng chữ trắng**).

---

### 📚 ẢNH 7 — Trang "Quản lý truyện" (`/admin/novels`): Bộ `Demon Slave` có 215 chương thật trong DB nhưng hiển thị `CHAPTERS: 0`
- **Nguyên nhân gốc rễ (100% chính xác):**
  - Trong DB thật, `Demon Slave` có đủ **`215` chương** (`4,759` ảnh), `Ta Trời Sinh...` có `6` chương, `Tinh Thần Kiếm Đạo` có `2` chương.
  - Nhưng [src/app/admin/novels/page.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/admin/novels/page.tsx#L10-L14) gọi `prisma.story.findMany()` mà **quên `include: { _count: { select: { chapters: true } } }`** → `n.chapterCount` luôn là `undefined` → [AdminNovelListView.tsx:190](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/views/AdminNovelListView.tsx#L190) in ra **`0`** cho tất cả mọi truyện!

---

### 🖼️ ẢNH 8 — Không load được hình ảnh của truyện tranh vừa cào (`Demon Slave`)
*(Lưu ý: tin nhắn trước đính kèm 7 ảnh nên chưa có file ảnh 8, nhưng mình đã tái hiện trực tiếp lỗi load ảnh của `Demon Slave` trên SQL Server thật và tìm ra **đủ 3 nguyên nhân gốc**):*
- **Bằng chứng đo trực tiếp (`probe_manga_images.js` + `probe_manga_hosts.js`):**
  - Chương 1 `Demon Slave` có `37` ảnh: **3 ảnh đầu** là `truyenqq.com.vn/media/images/*.webp` (**chính là 3 banner quảng cáo Shopee Mall × Neutrogena** bị cào nhầm vào đầu mọi chương!), **34 ảnh còn lại** là trang truyện thật ở `https://s53.cc3t.net/chapters/b562/chapter-1/demon-slave-0.jpg ... 33.jpg`.
  - Kết quả tải qua `/api/proxy` hiện tại: **`{"200": 3, "502": 34}`** — **34/34 trang truyện thật chết sạch `502`!**
- **3 nguyên nhân gốc rễ:**
  1. **Thiếu `Referer` gốc của truyện (`https://truyenqq.com.vn/`):** CDN `s53.cc3t.net` trả **`200 image/jpeg`** khi có `Referer: https://truyenqq.com.vn/`, và trả **`403`** với mọi Referer khác (kể cả `truyenqqviet.com` hay `google.com`). Nhưng [ChapterReadView.tsx:1109](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/views/ChapterReadView.tsx#L1109) chưa truyền `&ref=` từ `novel.sourceUrl` sang `/api/proxy`, và `/api/proxy` không có `truyenqq.com.vn` trong danh sách fallback!
  2. **Bộ lọc ảnh của Scanner cào nhầm 3 banner quảng cáo Shopee vào mọi chương** (do rơi vào selector rộng / không lọc ảnh trùng lặp xuyên chương).
  3. **Rate Limit `80 req/phút` trên `/api/proxy` quá chặt cho độc giả Manga đọc lướt** (2 chương = 74 ảnh đã gần chạm ngưỡng `429`).

---

## PHẦN B — KẾ HOẠCH VÁ TRIỆT ĐỂ 5 ĐỢT (CHỈNH CHU, KHÔNG PHÁT SINH LỖI MỚI)

```mermaid
flowchart LR
    W1["Đợt 1: Runtime Uploads API\n+ So sánh Slider\n+ Proxy Referer Manga\n(Ảnh 2*, 3, 8)"]
    W2["Đợt 2: Tẩy chữ sạch 100%\n+ Font/Glossary đa ngôn ngữ\n(Ảnh 2)"]
    W3["Đợt 3: Audio tự chọn giọng\n+ Fallback chống 1006/500\n(Ảnh 1)"]
    W4["Đợt 4: Scanner chạy nền\nĐa luồng 4x + Lọc quảng cáo\n(Ảnh 4, 8)"]
    W5["Đợt 5: Sửa UI & Luồng\nQuản lý / Nhập / Duyệt\n(Ảnh 5, 6, 7)"]
    W1 --> W2 --> W3 --> W4 --> W5
```

### Đợt 1 — Vá hệ thống phục vụ file Runtime, Modal So sánh & Proxy ảnh Manga (`FIX-01`, `FIX-02`)
1. **Tạo route `GET /api/uploads/[...path]`** phục vụ mọi tệp sinh lúc chạy trong `public/uploads/**` (bảo vệ bằng `resolveSafePublicUploadPath`, trả đúng `Content-Type` + `Cache-Control`).
   - Cập nhật đường dẫn trả về ở `scan-page/route.ts`, `upload/route.ts`, `upload-avatar/route.ts`, `publish/route.ts`, `MangaTranslationService.ts` sang `/api/uploads/...` → **khắc phục triệt để lỗi `404` trên `next start` cho cả Ảnh 2, Ảnh 3, Avatar và Manga Publish!**
2. **Sửa `MangaCompareSlider.tsx`:** Thêm `min-h-[360px]`, khung căn giữa đẹp, xử lý `onError` rõ ràng → Modal **So sánh Trước/Sau** hiện trọn trang ảnh sắc nét.
3. **Sửa `/api/proxy/route.ts` & `ChapterReadView.tsx`:**
   - `ChapterReadView` truyền thêm `&ref=${encodeURIComponent(novel.sourceUrl)}` khi tải ảnh truyện tranh (và ảnh bìa).
   - `/api/proxy` xác thực `ref` (chỉ lấy `origin + "/"` nếu hợp lệ `http/https`), ưu tiên thử `ref` trước tiên, bổ sung `https://truyenqq.com.vn/` vào fallback; nâng Rate Limit proxy lên **`300 req/phút/IP`** để độc giả đọc lướt nhiều chương mượt mà không dính `429`.

### Đợt 2 — Tẩy chữ sạch 100%, không chồng chữ & chuẩn hóa Đa ngôn ngữ Studio (`FIX-03`)
1. **Sửa `ai-service/inpainter.py`:**
   - Khi nhận text-bbox ôm sát chữ từ Gemini Vision, dùng **mặt nạ chữ toàn vùng bbox có nới biên an toàn `+4px`** (không cắt elip thu nhỏ `0.45` vào chữ nữa!), chỉ bảo vệ đường viền bong bóng bằng phép loại thành phần liên thông chạm biên tối bên ngoài → **xóa sạch 100% chữ gốc cả 2 đầu trái/phải**, không bao giờ còn vụn chữ cũ ló ra!
2. **Sửa `ai-service/typesetter.py`:**
   - Giảm margin thừa trên text-bbox xuống `4%` để chữ dịch thoáng, to, cân giữa tự nhiên; kiểm tra hỗ trợ glyph trước khi vẽ để tránh ô vuông `□`.
3. **Sửa `scan-page/route.ts` & `ai-service/translator.py`:**
   - Khi `targetLang !== "vi"`, không ép AI chép nguyên `targetTerm` tiếng Việt có dấu; hướng dẫn AI **phiên âm/chuyển ngữ tên riêng trong Glossary tự nhiên theo ngôn ngữ đích** (ví dụ `Lin Feng` → `林風` ở Nhật, `임봉` ở Hàn, `Lâm Phong` ở Việt).
   - Xóa các thư mục cache cũ sinh từ bản lỗi trong `public/uploads/manga/cache/` để trang dịch lại sạch tinh.

### Đợt 3 — Audio Đa ngôn ngữ tự chọn giọng + chống `1006`/`500` & tăng tốc dịch NMT (`FIX-04`)
1. **Tự động chọn giọng bản địa theo ngôn ngữ đang đọc (`ChapterReadView.tsx` → `AudioPlayer.tsx` → `audio/[chapterId]/route.ts`):**
   - Nhận diện tự động ngôn ngữ từ `selectedLang` + ký tự Unicode thực tế của văn bản (`ja` → `ja-JP-NanamiNeural`, `ko` → `ko-KR-SunHiNeural`, `en` → `en-US-AriaNeural`, `zh` → `zh-CN-XiaoxiaoNeural`, `fr` → `fr-FR-DeniseNeural`, `de` → `de-DE-KatjaNeural`, `es` → `es-ES-ElviraNeural`, `th` → `th-TH-PremwadeeNeural`, `vi` → giọng Việt người dùng chọn).
   - Khi dịch chương sang ngôn ngữ khác, AudioPlayer **tự chuyển đúng giọng bản địa** (tốc độ thực đo chỉ `1.5–3.8s/chunk`, không còn đọc mỗi con số!).
2. **Chống `1006`/`500` tuyệt đối trên `ai-service/main.py` (`/api/v1/tts/edge`):**
   - Bọc `WordBoundary` với timeout ngắn `18s`; nếu Microsoft trả `1006` hoặc timeout, **tự động chuyển ngay trong <1s sang `SentenceBoundary`** và tự sinh mốc từ nội suy theo độ dài từ → luôn có âm thanh + Karaoke mượt, không bao giờ chờ 45s × 2 rồi báo `500`!
   - Giảm chunk đầu tiên xuống ~`450 ký tự` để âm thanh cất tiếng trong **2–4 giây đầu** thay vì đợi >10 giây.
3. **Tối ưu `nmt-translator.ts`:** Ghi nhớ trạng thái lỗi `404` của `Edge Translate Auth` (cooldown 15 phút) để gọi thẳng Google Free Translator, bỏ độ trễ thừa.

### Đợt 4 — Nâng cấp Scanner chạy nền đa luồng, xếp hàng nhiều bộ & lọc sạch ảnh quảng cáo (`FIX-05`)
1. **Tạo `src/services/CrawlJobManager.ts` + API `GET/DELETE /api/admin/scanner/jobs`:**
   - Tách vòng lặp cào khỏi kết nối HTTP của tab trình duyệt → chạy nền độc lập ở server!
   - **Cho phép xếp hàng & chạy song song tối đa 2 bộ truyện cùng lúc**, mỗi bộ dùng **Worker Pool 4 chương song song** (delay thích ứng `250–600ms`, tự giãn nếu gặp `429`) → cào 215 chương nhanh gấp **5x–7x** (~2 phút thay vì 15 phút)!
   - **Rời trang / đóng tab / F5 quay lại `/admin/scanner`** vẫn thấy danh sách đầy đủ các Job đang chạy nền, thanh tiến độ `%`, số chương thành công/bỏ qua, log realtime và nút **Hủy Job**!
2. **Lọc sạch quảng cáo Manga (như 3 ảnh Shopee ở `Demon Slave`):**
   - Trong bộ lọc ảnh Manga, chặn ảnh ngoài vùng đọc chính nếu đã tìm thấy container chuẩn; thêm bộ lọc **Cross-chapter duplicate ad filter** (tự động loại bỏ các URL ảnh xuất hiện lặp lại y hệt ở nhiều chương khác nhau của cùng 1 bộ truyện — đặc trưng của banner quảng cáo!).
   - Dọn sạch 3 ảnh quảng cáo Shopee đang nằm trong DB của `Demon Slave` (chỉ giữ 100% trang truyện thật).

### Đợt 5 — Chuẩn hóa UI Hồng-Trắng & Luồng nghiệp vụ cho Quản lý truyện, Duyệt truyện, Nhập truyện (`FIX-06`, `FIX-07`, `FIX-08`)
1. **Sửa `CHAPTERS: 0` tại `/admin/novels` ([src/app/admin/novels/page.tsx](file:///d:/ĐỒ%20ÁN%20CHUYÊN%20NGÀNH/Sản%20Phẩm/LuminaNovel1_src/src/app/admin/novels/page.tsx)):**
   - Bổ sung `include: { _count: { select: { chapters: true } } }` và map `chapterCount: n._count.chapters` → hiện đúng ngay `215`, `6`, `2`, `1` chương!
2. **Sửa giao diện & luồng `/admin/discovery` (`AdminDiscoveryView.tsx` + `scanner/route.ts`):**
   - Đồng bộ 100% màu sắc theo bảng màu **Hồng-Trắng (`#E91E8C`, `#1A0A14`, `#FDF2F8`)** chuẩn Admin (hết sạch chữ trắng / nút trắng tàng hình, vẫn tương thích Dark Mode).
   - Thêm checkbox **"Đưa vào hàng chờ Duyệt trước khi công khai"** trên Scanner (nếu bật → tạo `isApproved: false` hiện ngay ở `/admin/discovery`; nếu tắt → tự công khai luôn và hiện toast chính xác *"Đã công khai truyện"*).
3. **Sửa giao diện & logic `/admin/importer` (`app/admin/importer/page.tsx` + `api/admin/importer/route.ts`):**
   - Đồng bộ 100% màu sắc theo bảng màu **Hồng-Trắng** chuẩn Admin, đổi copy rõ ràng dễ hiểu (*"Nhập nhanh truyện & tóm tắt AI — tối đa 20 chương đầu; muốn cào trọn bộ hàng trăm chương hãy dùng Scanner AI"* + gắn nút chuyển nhanh sang Scanner AI).
   - Sửa `api/admin/importer/route.ts` nhận diện đúng `truyenqq` & các trang Manga khác (đính kèm `Referer`, tự phát hiện `type = 1` nếu thấy ảnh chương > 3 tấm) để không bao giờ lưu sai truyện tranh thành chữ rác!

---

## 🧪 VÒNG KIỂM CHỨNG BẮT BUỘC SAU KHI VÁ (0 SAI SÓT)
1. **Static & Build:** `py_compile`, `tsc --noEmit = 0`, `eslint src = 0`, `next build --webpack = EXIT 0`.
2. **Test thực tế Ảnh 1 (Audio đa ngôn ngữ):** Chạy live `/api/translation/audio/:id` với 4 ngôn ngữ `vi`, `en`, `ja`, `ko` → xác nhận tự chọn đúng giọng bản địa, `0` lỗi `500`, tốc độ chunk đầu `< 5s`.
3. **Test thực tế Ảnh 2 & 3 (Manga Studio + Runtime Uploads + So sánh):** Quét lại `manga_page_1.png` sang `vi` và `ko` → kiểm tra `GET /api/uploads/manga/cache/.../final_ko.jpg` trả **`200 OK`**, mở tận mắt ảnh kết quả xác nhận **tẩy sạch 100% chữ cũ, không còn vụn chữ 2 đầu, không còn ô vuông `□`**, và mở Modal **So sánh** trên Chrome thật xác nhận chiều cao ảnh `> 400px`.
4. **Test thực tế Ảnh 8 (Đọc `Demon Slave`):** Gọi `/api/proxy?url=...&ref=https://truyenqq.com.vn/` cho toàn bộ 34 trang thật của Chap 1 → xác nhận **34/34 `200 OK`**, **0 ảnh Shopee**!
5. **Test thực tế Ảnh 4, 5, 6, 7 trên Chrome thật:** Xác nhận `/admin/novels` hiện `215` chương, `/admin/importer` & `/admin/discovery` rõ nét không còn chữ trắng trên nền trắng, `/admin/scanner` tạo background job & rời trang quay lại vẫn giữ tiến độ.
6. **Chốt Checkpoint #12** đầy đủ vào `progress_tracker.md` & `PROJECT_CHECKPOINT_HANDOFF.md`.

---

## ✅ KẾT QUẢ THỰC THI & XÁC MINH THỰC TẾ (HOÀN TẤT 2026-12-01 19:40)

- **Kiểm tra tĩnh & Build:** `py_compile` = **EXIT 0**, `tsc --noEmit` = **0 lỗi**, `eslint src --quiet` = **0 lỗi**, `next build --webpack` = **EXIT 0 (34/34 routes)**.
- **Dọn dữ liệu quảng cáo trong SQL Server:** `clean_manga_ads.js` đã phát hiện và xóa **645 ảnh banner quảng cáo Shopee** (6 mẫu URL lặp ở toàn bộ 215 chương `Demon Slave`, `4,761 → 4,116` bản ghi `ChapterImage`).
- **Xác minh thực tế đủ 8 lỗi trên Production (`next start :3000` + `uvicorn :8001`):**
  1. **Audio 4 ngôn ngữ (`vi`, `en`, `ja`, `ko`):** 4/4 trả `200 OK`, `failed=false`, có MP3 thật (`33–44 KB`) và `WordBoundary` (`9–18` từ).
  2. **Manga Studio Inpaint/Typeset + `/api/uploads/[...path]`:** `scan-page` (`en→ko`) trả `200 OK`, 3/3 bóng thoại dịch thuần Hàn không lọt chữ Việt hay ô vuông `□`; cả `inpainted.jpg` & `final_ko.jpg` tải qua `/api/uploads/...` đạt `200 OK`; ảnh kiểm tra trực quan **0 nét tiếng Anh sót** nhờ thuật toán **Closed Speech-Bubble Interior Flood-Fill**.
  3. **Nút So sánh (`MangaCompareSlider`):** Mở modal trên Chrome thật cao **`810px`**, cả 2 ảnh `800×1100` tải đủ 100%, kéo so sánh trước/sau rõ nét.
  4. **Scanner AI chạy nền đa luồng:** `GET /api/admin/scanner/jobs` = `200`, SSRF `127.0.0.1` bị chặn `403`, `Enqueue` trả ngay `200` trong `31ms`, `Cancel` = `200`.
  5. **Nhập truyện (`/admin/importer`) & Duyệt truyện (`/admin/discovery`):** Giao diện hồng-trắng tương phản cao (`rgb(26, 10, 20)` trên nền trắng), `0` lỗi console/HTTP, nút bấm & hướng dẫn rõ ràng.
  6. **Quản lý truyện (`/admin/novels`):** Hiển thị đúng số chương thực tế từ SQL Server (`Demon Slave`: **`215`**, `Ta Trời Sinh...`: `6`, `Tinh Thần Kiếm Đạo`: `2`, `Starblade`: `1`).
  7. **Đọc `Demon Slave` Chương 1:** `34/34` trang thật qua `/api/proxy?url=...&ref=...` đạt `200 OK`, `0` quảng cáo, Chrome `/read/...` tải đủ **`35/35` thẻ `<img>`** (`broken=0`, `http4xx5xx=0`).
- **Kiểm tra hồi quy bảo mật (`test_security_hardening_v5.js`):** **9/9 PASS (`0 FAILURES`)**.
