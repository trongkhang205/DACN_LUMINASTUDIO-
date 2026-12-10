# LuminaNovel - Tài liệu Kỹ thuật & Cơ chế Hoạt động

Chào mừng bạn đến với tài liệu kỹ thuật của **LuminaNovel**. Đây là hệ thống đọc truyện hiện đại tích hợp AI, được thiết kế với trải nghiệm người dùng cao cấp (Premium UI/UX) và các tính năng thông minh.

---

## 1. Công nghệ Cốt lõi (Tech Stack)

Hệ thống được xây dựng trên các công nghệ hiện đại nhất hiện nay:

### Frontend
- **Framework**: [Next.js 16 (App Router)](https://nextjs.org/) - Đảm bảo tốc độ tải trang nhanh (SSR/ISR) và SEO tối ưu.
- **Ngôn ngữ**: **TypeScript** - Đảm bảo tính ổn định và dễ bảo trì mã nguồn.
- **Styling**: **Tailwind CSS v4** kết hợp với **Radix UI** cho các component headless và khả năng tùy biến cao.
- **Animations**: **Motion (Framer Motion)** - Tạo các hiệu ứng chuyển cảnh và tương tác mượt mà.
- **UI Design**: **Nebula Crystal System** - Phong cách thiết kế Glassmorphism (hiệu ứng kính mờ), Dark Mode sâu và bố cục tối giản nhưng sang trọng.

### Backend & Database
- **Runtime**: **Node.js** tích hợp sẵn trong Next.js API Routes.
- **ORM**: **Prisma** - Giúp tương tác với cơ sở dữ liệu một cách an toàn và mạnh mẽ.
- **Database**: Hỗ trợ MySQL/PostgreSQL (Cấu trúc dữ liệu quan hệ chặt chẽ).
- **Authentication**: **NextAuth.js** - Bảo mật thông tin người dùng, hỗ trợ đăng nhập qua nhiều phương thức.

### AI & Media Services
- **LLMs**: Tích hợp **OpenAI (GPT)** và **Google Generative AI (Gemini)** cho tính năng dịch thuật và phân tích nội dung.
- **TTS (Text-to-Speech)**: **Microsoft Edge TTS** - Cung cấp giọng đọc AI tự nhiên như người thật.

---

## 2. Các Tính năng & Cơ chế Hoạt động

### A. Hệ thống Audio & Karaoke Sync (Đỉnh cao trải nghiệm)
- **Cơ chế**: Hệ thống không chỉ phát âm thanh mà còn đồng bộ hóa từng từ (word-level) với văn bản đang hiển thị.
- **Kỹ thuật**: 
    - Sử dụng **Edge TTS** để lấy metadata về thời gian của từng từ.
    - **Server-side chunking**: Chia nhỏ văn bản trên server để vượt qua giới hạn dung lượng của WebSocket và giảm độ trễ.
    - **Dynamic Look-ahead Compensation**: Bù trừ độ trễ mạng để đảm bảo highlight văn bản luôn khớp với giọng đọc.
    - **Fallback Mechanism**: Tự động chuyển sang Google TTS nếu dịch vụ chính gặp sự cố.

### B. Công cụ Quét nội dung (Scanner/Crawler Engine)
- **Cơ chế**: Tự động thu thập dữ liệu từ các nguồn truyện lớn mà không làm gián đoạn hệ thống.
- **Kỹ thuật**: 
    - Sử dụng **Cheerio** và **Axios** để bóc tách dữ liệu HTML.
    - **AJAX Handling**: Xử lý các trang web sử dụng lazy loading bằng cách giả lập request hoặc quét URL động.
    - **Automated Fallback**: Nếu không tìm thấy danh sách chương, hệ thống tự động sinh các URL dự phòng dựa trên thuật toán đoán số chương để đảm bảo lấy đủ 100% nội dung.

### C. Trình đọc Nebula Crystal (Zen Mode)
- **Thiết kế**: Tập trung hoàn toàn vào nội dung với giao diện "Floating Tech Panels" (các bảng điều khiển nổi).
- **Tính năng AI**: 
    - **AI Translation**: Dịch trực tiếp các đoạn văn bản khó hoặc truyện chưa có bản dịch tiếng Việt.
    - **Summarization**: Tóm tắt nội dung chương giúp người đọc nắm bắt nhanh.

### D. Hệ thống Quản trị & User (Admin Dashboard)
- **Quản lý**: Theo dõi người dùng, lịch sử đọc truyện, và quản lý các đầu truyện được quét về.
- **Wallet Service**: Hệ thống ví (nếu có) để quản lý các giao dịch hoặc tích lũy điểm thưởng.

---

## 3. Quy trình Luồng Dữ liệu (Workflow)

1. **User Request**: Người dùng truy cập một chương truyện.
2. **Scanner Check**: Hệ thống kiểm tra xem chương đó đã có trong DB chưa. Nếu chưa, `CrawlerService` sẽ chạy ngầm để lấy dữ liệu về.
3. **AI Processing**: Nếu người dùng bật Audio, `EdgeTTSService` sẽ xử lý văn bản, tạo metadata đồng bộ và trả về stream âm thanh.
4. **Rendering**: React Server Components render giao diện ban đầu, sau đó Client Components tiếp nhận các tương tác như scroll, phát nhạc, và highlight văn bản.

---

## 4. Bảo mật & Tối ưu hóa
- **Rate Limiting**: Ngăn chặn spam request lên các API AI đắt đỏ.
- **Caching**: Sử dụng cache trên server để giảm tải cho database và tăng tốc độ phản hồi.
- **SEO**: Tối ưu hóa Meta Tags, Heading Structure tự động cho từng đầu truyện.

---
*Tài liệu này được tạo bởi Antigravity AI Assistant.*
