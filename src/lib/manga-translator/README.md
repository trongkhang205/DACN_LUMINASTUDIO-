# Thuật Toán AI Dịch Thuật Qua Hình Ảnh (Manga/Comic AI Visual Localization)

Thư mục này chứa toàn bộ module và thuật toán chuyên dụng để **nhận diện chữ, trích xuất tọa độ bóng thoại và dịch thuật truyện tranh qua hình ảnh** trong hệ sinh thái **Lumina Studio**.

---

## 1. Kiến trúc Thuật toán (Pipeline Architecture)

Thuật toán kết hợp các nghiên cứu tiên tiến nhất hiện nay trong lĩnh vực **Scanlation & Visual Translation** (tương tự như `manga-image-translator` và DeepManga):

```mermaid
flowchart TD
    A["🖼️ Ảnh trang truyện gốc (Raw Page)"] --> B["1. Preprocessing & Header Spoofing\n(Tải binary ảnh, giải phóng rào cản Hotlink/Referer)"]
    B --> C["2. Multimodal Vision Intelligence (Gemini Flash Vision)\n• Bóc tách Bounding Boxes: x, y, width, height (%)\n• Nhận diện chữ gốc đa ngữ (OCR tiếng Nhật, Hàn, Trung, Anh, Việt)\n• Sắp xếp Reading Order (RTL cho Manga, LTR cho Manhwa/Webtoon)"]
    C --> D["3. Context-Aware Translation\n• Dịch thuật theo ngữ cảnh trang tranh\n• Giữ nguyên quan hệ nhân vật, đại từ xưng hô và biểu cảm"]
    D --> E["4. Canvas Overlay & Interactive Typesetting\n• Tự động căn lề (Center/Left/Right)\n• Co giãn cỡ chữ (Auto font scaling)\n• Hiển thị danh sách dịch kế bên trang truyện (Side-by-Side Inspector)"]
```

---

## 2. Cấu trúc Thư mục

- `languages.ts`: Định nghĩa danh mục ngôn ngữ hỗ trợ và các cặp dịch thông dụng:
  - 🇯🇵 Tiếng Nhật ➔ 🇻🇳 Tiếng Việt (`ja-vi`)
  - 🇰🇷 Tiếng Hàn ➔ 🇻🇳 Tiếng Việt (`ko-vi`)
  - 🇨🇳 Tiếng Trung ➔ 🇻🇳 Tiếng Việt (`zh-vi`)
  - 🇬🇧 Tiếng Anh ➔ 🇻🇳 Tiếng Việt (`en-vi`)
  - 🌐 Tự động nhận diện ➔ 🇻🇳 Tiếng Việt (`auto-vi`)
  - 🇻🇳 Tiếng Việt ➔ 🇬🇧 Tiếng Anh (`vi-en`)
  - 🇻🇳 Tiếng Việt ➔ 🇰🇷 Tiếng Hàn (`vi-ko`)
  - 🇻🇳 Tiếng Việt ➔ 🇯🇵 Tiếng Nhật (`vi-ja`)
- `algorithm.ts`:
  - `downloadImageToBuffer`: Tải binary ảnh an toàn, xử lý Anti-hotlink qua Referer & User-Agent spoofing.
  - `scanAndTranslateMangaPage`: Thuật toán Vision AI quét và dịch ảnh một trang.
- `index.ts`: Export toàn bộ API cho ứng dụng.

---

## 3. Cách Sử Dụng qua API

```typescript
import { scanAndTranslateMangaPage } from "@/lib/manga-translator";

const result = await scanAndTranslateMangaPage({
  imageUrl: "https://example.com/manga_page_1.jpg",
  sourceLang: "ja", // hoặc "auto", "ko", "zh", "vi"
  targetLang: "vi", // hoặc "en", "ko", "ja"
});

console.log(result.bubbles);
// Output: Danh sách tọa độ [{ id, readingOrder, x, y, width, height, originalText, translatedText }]
```
