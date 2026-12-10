# Kiến trúc Hệ thống & Sơ đồ CSDL (ERD) — Lumina Studio V19

> **Định vị sản phẩm thống nhất:** **Lumina Studio** là hệ sinh thái **Đọc – Dịch đa ngôn ngữ – Học ngoại ngữ qua truyện (Tiểu thuyết & Truyện tranh)** tích hợp AI cục bộ trên GPU (TTS Kokoro-VI, Vision/Inpainting) và dịch thuật ngữ cảnh Gemini, tối ưu cho cả Desktop lẫn Mobile (PWA).

---

## 1. Kiến trúc Tổng thể (Hybrid Microservices)

```mermaid
flowchart LR
    U[Trình duyệt Desktop / Mobile PWA] -->|HTTPS / TLS| CF[Cloudflare Tunnel<br/>luminatruyen.click]
    CF --> WEB[Next.js 16 App Router :3000<br/>SSR/ISR + API Gateway + Auth]
    WEB -->|Prisma ORM + Parameterized SQL| DB[(SQL Server 2025<br/>LuminaNovel DB)]
    WEB -->|X-Internal-API-Key| AI[Python FastAPI AI Service :8001]
    WEB -->|3-Tier Circuit-Breaker| NMT[Google GTX / clients5 / Gemini]

    subgraph AI_BULKHEAD["Python AI Service — Bulkhead Isolation (v2.2)"]
        B1[GPU Manga Bulkhead · limit=5<br/>CTD + RT-DETR + LaMa + Gemini Vision]
        B2[TTS CPU Bulkhead · limit=6<br/>Kokoro-VI 24kHz + Edge-TTS]
        B3[Crawler I/O Bulkhead · limit=6<br/>MangaDex API v5 + lncrawl + curl_cffi]
    end
    AI --> B1
    AI --> B2
    AI --> B3
```

### Luồng tách biệt trách nhiệm (Separation of Concerns)
1. **Next.js 16 (`:3000`):** Xử lý SSR/ISR, xác thực NextAuth (Credentials + Google OAuth), RBAC middleware, chống SSRF (`/api/proxy`), quản lý cache đa ngôn ngữ (`ChapterTranslation`), đồng bộ cài đặt người dùng (`UserSettings`), và tách logic lõi đọc/audio thành các pure modules & hooks (`karaoke-matcher.ts`, `audio-emotion.ts`, `useMediaSession.ts`, `useWakeLock.ts`, `useReaderSettings.ts`).
2. **Python FastAPI AI (`:8001`):** Cô lập 3 hàng đợi Bulkhead độc lập theo tài nguyên phần cứng (GPU VRAM 8GB / CPU TTS / Mạng Crawler) — đảm bảo lưu lượng cào truyện hoặc dịch Manga nặng không bao giờ làm giật/treo giọng đọc Audio thời gian thực.
3. **SQL Server 2025:** Lưu trữ toàn bộ dữ liệu nghiệp vụ cốt lõi, bản dịch đa ngôn ngữ, cài đặt người dùng và chỉ mục tìm kiếm song ngữ (`title` + `originalTitle`).

---

## 2. Đối chiếu Bảng CSDL (ERD Thực tế 1-1 với Mã nguồn)

### A. Nhóm Bảng Nghiệp vụ Lõi (Core Live Tables — Đang hoạt động 100%)
| Bảng | Vai trò thực tế | Chỉ mục / Ràng buộc nổi bật |
|---|---|---|
| `User` | Tài khoản độc giả, quản trị viên (Local + Google OAuth) | `UNIQUE(username)`, `UNIQUE(email)` |
| `UserSettings` | Đồng bộ cỡ chữ, giãn dòng, font, theme đọc, chế độ tên song ngữ (`titleDisplayMode`), karaoke xuyên thiết bị | `UNIQUE(userId)`, `ON DELETE CASCADE` |
| `Story` | Siêu dữ liệu truyện (Tiểu thuyết `type=0` / Truyện tranh `type=1`), tên Việt + tên gốc (`originalTitle`) | Composite indexes `(isApproved, views/createdAt/rating)` + `IX_Story_originalTitle` |
| `Chapter` | Nội dung gốc, bản dịch tiếng Việt tương thích ngược, thứ tự chương | `UNIQUE(storyId, chapterNumber)`, `ON DELETE CASCADE` |
| `ChapterTranslation` | **[V19]** Cache bản dịch chương vĩnh viễn cho **mọi ngôn ngữ** (`en`, `ja`, `ko`, `zh-CN`, `fr`...) → tải lại `< 50ms` | `UNIQUE(chapterId, lang)`, `ON DELETE CASCADE` |
| `ChapterImage` | Danh sách ảnh trang truyện tranh theo thứ tự | `INDEX(chapterId, order)` |
| `MangaTranslationJob` & `MangaPageResult` | Trạng thái lô dịch Manga, tọa độ bong bóng thoại & ảnh kết quả | `INDEX(chapterId, status, updatedAt)` |
| `StoryGlossary` | Từ điển nhân vật & quy tắc xưng hô cho dịch AI ngữ cảnh | `INDEX(storyId)` |
| `Bookmark`, `Like`, `StoryRating`, `ReadingHistory`, `Comment`, `Notification` | Tương tác độc giả, lịch sử đọc, đánh giá sao bền vững trên DB | `UNIQUE(userId, storyId)` chống trùng lặp |

### B. Nhóm Bảng Thiết kế Mở rộng Giai đoạn 2 (Phase 2 Extension — Dự phòng thương mại hóa)
| Bảng | Mục đích thiết kế | Trạng thái ở phạm vi Đồ án V19 |
|---|---|---|
| `Wallet`, `Transaction` | Nạp xu & mở khóa chương VIP | Giữ sẵn cấu trúc quan hệ & khóa ngoại trong schema cho lộ trình thương mại hóa (chưa bật thanh toán thật) |
| `RefreshToken` | Quản lý phiên Rotating Token trong DB | Dự phòng khi chuyển từ NextAuth JWT sang DB Session |
| `AITranslationLog` | Thống kê chi phí/độ trễ từng nhà cung cấp AI | Dự phòng cho bảng điều khiển tài chính/observability |

---

## 3. Cơ chế Bảo mật & Độ ổn định Đã Kiểm chứng

- **Chống SSRF (`/api/proxy` & `crawler_engine.py`):** Chặn toàn bộ IP nội bộ (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, IPv6 `::1`/`fe80::`/`fc00::`, IP mã hóa số nguyên/hex, giao thức `file://`).
- **Xác thực nội bộ:** Mọi route `/api/v1/*` của Python AI yêu cầu `X-Internal-API-Key` so sánh bằng `hmac.compare_digest` chống timing attack.
- **Phân quyền (RBAC):** `middleware.ts` bảo vệ `/admin/*`, `/library/*`, `/settings/*`; mọi API ghi/admin/settings đều kiểm tra session và quyền sở hữu (`verifyChapterAccess`).
- **Chịu lỗi API ngoài (`SmartFreeTranslator`):** Mạch ngắt 429 (5 phút) tự chuyển từ Google GTX → `clients5.google.com` → Edge → `askGemini` + khóa `succeededBatches > 0` chống đầu độc cache DB.
- **Ổn định Mobile:** Audio nền qua DOM `<audio playsInline>` + `MediaSession` + `WakeLock`; dịch truyện tranh tự động nối lại (`visibilitychange`) khi mở lại màn hình điện thoại mà không mất các trang đã dịch.

---

## 4. Lệnh Kiểm thử Tự động (Automated QA)

| Lệnh | Phạm vi kiểm thử |
|---|---|
| `npm test` | Chạy bộ **26 Unit/Contract Tests (Vitest)** trong `< 1 giây`: Karaoke Lockstep Matcher, Audio Emotion Chunker, NMT 429 Circuit-Breaker, SSRF/Rate-Limit/Path-Traversal Guards, Song ngữ & Cache keys |
| `npm run test:e2e` | Chạy bộ **E2E Smoke Suite** trên server cô lập `:3098` + `:8002`: AI Bulkhead `/health`, Kokoro-VI TTS, SSR/ISR, SSRF `403`, `/api/user/settings` `401`, `ChapterTranslation` DB cache hit, Chatbot, và trình duyệt Chrome thật (Desktop `1280px` + Mobile `390px` zero-overflow) |

---

## 5. Giới hạn Hiện tại & Hướng Mở rộng (Production Roadmap)

1. **Giới hạn hiện tại (môi trường đồ án 1 máy đơn):** 1 GPU RTX 4060 8GB VRAM, lưu file cache trên ổ đĩa cục bộ (`public/uploads`), hàng đợi cào & rate-limit trong RAM của tiến trình Node.js.
2. **Lộ trình scale lên Production đa máy chủ:**
   - Đưa hàng đợi job (`CrawlJobManager`, Manga batch) và Rate Limiter ra **Redis + BullMQ**.
   - Chuyển ảnh upload & audio cache lên **Cloudflare R2 / AWS S3** kèm CDN.
   - Tách `ai-service` thành cụm worker độc lập theo loại phần cứng (**GPU Pool** cho Manga Vision/LaMa và **CPU Pool** cho TTS/Crawler).
