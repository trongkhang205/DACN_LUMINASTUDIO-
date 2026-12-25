# Kiểm kê V40

166 tệp, 220 dòng. Phân công ban đầu theo đường dẫn. Xác minh vai trò và hành động trong từng gói. Bằng chứng nằm trong gNN/README.md, test v40-gNN. Danh sách tự động chưa chứng minh độ bao phủ thao tác trong mỗi màn hình.

| Tệp | Hành động | Vai trò thử | Đầu vào | Kỳ vọng | Khi lỗi | Test | Bằng chứng |
|---|---|---|---|---|---|---|---|
| ai-service/crawler_engine.py | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/detector.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/gpu_gate.py | Mở / chạy | Worker | Tác vụ GPU | Một tác vụ | Nhả khóa | G08 | g08/README.md |
| ai-service/gpu_lock.py | Mở / chạy | Worker | Tác vụ GPU | Một tác vụ | Nhả khóa | G08 | g08/README.md |
| ai-service/inpainter.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/key_router.py | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/kokoro_multi_engine.py | Mở / chạy | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/kokoro_vi_engine.py | Mở / chạy | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/lama_onnx_inpainter.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/lncrawl_adapter.py | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | get /health | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/release-gpu | Worker | Tác vụ GPU | Một tác vụ | Nhả khóa | G08 | g08/README.md |
| ai-service/main.py | post /api/v1/translate | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/detect-ocr | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/inpaint | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/typeset | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/pipeline/process-page | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/translate-batch | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/pipeline/process-batch | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/main.py | post /api/v1/tts/edge | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/fetch-html | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/fetch-chapters-batch | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/fetch-paginated-toc | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | get /api/v1/crawl/mangadex/search | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/mangadex/metadata | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/mangadex/chapter-images | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/lncrawl/inspect | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/main.py | post /api/v1/crawl/lncrawl/fetch-chapters | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/manga_onnx_detector.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/mangadex_adapter.py | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/ocr.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/pipeline.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/setup_kokoro_models.py | Mở / chạy | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/setup_manga_v11_models.py | Mở / chạy | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| ai-service/sorter.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/translator.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| ai-service/tts_engine.py | Mở / chạy | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Python ngoại tuyến](g07/README.md) |
| ai-service/typesetter.py | Mở / chạy | Độc giả, tác giả | Trang và ngôn ngữ | Đúng vùng và thứ tự | Trả bản gốc | G06 | Chưa kiểm chứng |
| scripts/windows/gpu_host.py | Mở / chạy | Worker | Tác vụ GPU | Một tác vụ | Nhả khóa | G08 | g08/README.md |
| scripts/windows/lumina.ps1 | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Trạng thái dịch vụ](g07/README.md) |
| src/app/(auth)/forgot-password/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/(auth)/login/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/app/(auth)/register/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/admin/discovery/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/admin/importer/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/admin/manga-jobs/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Chromium](g07/README.md) |
| src/app/admin/novels/[id]/edit/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/admin/novels/new/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/admin/novels/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Chromium](g07/README.md) |
| src/app/admin/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/admin/scanner/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/admin/users/page.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/app/api/admin/importer/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/manga-jobs/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/manga-pretranslate/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/manga-pretranslate/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/manga-pretranslate/route.ts | DELETE | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/novels/[id]/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/novels/[id]/route.ts | PUT | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/novels/[id]/route.ts | PATCH | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Ẩn và khôi phục](g07/README.md) |
| src/app/api/admin/novels/[id]/route.ts | DELETE | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/novels/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/novels/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/scanner/jobs/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/scanner/jobs/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/scanner/jobs/route.ts | DELETE | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/scanner/mangadex-search/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/scanner/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/story/approve/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/story/pending/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [API QA](g07/README.md) |
| src/app/api/admin/story/scrape/route.ts | POST | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/users/route.ts | GET | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/admin/users/route.ts | PATCH | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/ai/status/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/assistant/chat/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/auth/[...nextauth]/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/auth/[...nextauth]/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/auth/forgot-password/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Đầu vào lỗi](g07/README.md) |
| src/app/api/auth/register/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/auth/reset-password/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Đầu vào lỗi](g07/README.md) |
| src/app/api/gemini/models/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/health/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/manga/glossary/route.ts | GET | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/glossary/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/glossary/route.ts | DELETE | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/job/[id]/publish/route.ts | POST | Tác giả | Bản nháp và phiên sửa | Bản xuất khớp bản duyệt | Giữ phiên trước | G05 | Chưa kiểm chứng |
| src/app/api/manga/translate/job/[id]/route.ts | GET | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/job/[id]/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/job/[id]/stream/route.ts | GET | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/page/[id]/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/scan-batch/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/scan-page/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/translate/start/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/manga/upload/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/proxy/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Đầu vào lỗi](g07/README.md) |
| src/app/api/reader/ai-assistant/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/search/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/studio/arc-planner/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/audio-visualize/route.ts | POST | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/api/studio/chapter-beats/route.ts | POST | Tác giả | Phong cách và số trang | Đúng số khung | Báo bố cục sai | G02 | Chưa kiểm chứng |
| src/app/api/studio/characters/[id]/route.ts | PATCH | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/characters/[id]/route.ts | DELETE | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/characters/expand-prompt/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/characters/generate/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/dubbing/route.ts | POST | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [API QA](g07/README.md) |
| src/app/api/studio/gpu-focus/route.ts | GET | Worker | Tác vụ GPU | Một tác vụ | Nhả khóa | G08 | g08/README.md |
| src/app/api/studio/gpu-focus/route.ts | POST | Worker | Tác vụ GPU | Một tác vụ | Nhả khóa | G08 | g08/README.md |
| src/app/api/studio/jobs/[id]/route.ts | GET | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | g03/README.md |
| src/app/api/studio/jobs/[id]/route.ts | PATCH | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | g03/README.md |
| src/app/api/studio/jobs/route.ts | GET | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | g03/README.md |
| src/app/api/studio/jobs/route.ts | POST | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | g03/README.md |
| src/app/api/studio/novel-to-comic/analyze/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/novel-to-comic/render-panel/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/novels/route.ts | GET | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/novels/write/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/novels/write/route.ts | DELETE | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/one-prompt-comic/route.ts | POST | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/app/api/studio/pages/route.ts | POST | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/pages/route.ts | PATCH | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/pages/route.ts | PUT | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/pages/route.ts | DELETE | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/chapters/route.ts | GET | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/chapters/route.ts | POST | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/chapters/route.ts | PATCH | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/chapters/route.ts | DELETE | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/merge/route.ts | POST | Tác giả | Bản nháp và phiên sửa | Bản xuất khớp bản duyệt | Giữ phiên trước | G05 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/publish-catalog/route.ts | POST | Tác giả | Bản nháp và phiên sửa | Bản xuất khớp bản duyệt | Giữ phiên trước | G05 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/route.ts | GET | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/route.ts | PATCH | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/[id]/route.ts | DELETE | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/route.ts | GET | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/projects/route.ts | POST | Tác giả | Đích và ID trang | Đúng Chap | Không ghi nhầm | G01 | Chưa kiểm chứng |
| src/app/api/studio/rewrite-bubble/route.ts | POST | Tác giả | Bản nháp và phiên sửa | Bản xuất khớp bản duyệt | Giữ phiên trước | G05 | Chưa kiểm chứng |
| src/app/api/studio/showcase/[id]/route.ts | GET | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/api/studio/showcase/[id]/view/route.ts | POST | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/api/studio/showcase/like/route.ts | POST | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/api/studio/showcase/remix/route.ts | POST | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/api/studio/showcase/route.ts | GET | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/api/studio/translate-bubbles/route.ts | POST | Tác giả | Bản nháp và phiên sửa | Bản xuất khớp bản duyệt | Giữ phiên trước | G05 | Chưa kiểm chứng |
| src/app/api/translate/image/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/translate/pronunciation/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/translate/text/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/translate/tts/route.ts | POST | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Đầu vào lỗi](g07/README.md) |
| src/app/api/translation/audio/[chapterId]/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/translation/prefetch-window/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/translation/translate/[chapterId]/route.ts | POST | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/app/api/uploads/[...path]/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/bookmark/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/bookmark/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/change-password/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/change-password/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/comment/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/comment/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/history/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/history/route.ts | PATCH | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/history/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/history/route.ts | DELETE | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/library/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/like/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/like/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/notifications/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/notifications/route.ts | PUT | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/profile/route.ts | PUT | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/rating/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/rating/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [API QA](g07/README.md) |
| src/app/api/user/settings/route.ts | GET | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/settings/route.ts | PATCH | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/api/user/upload-avatar/route.ts | POST | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Quyền truy cập](g07/README.md) |
| src/app/create/page.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Chromium G09](g09/README.md) |
| src/app/genre/[slug]/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/history/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/library/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/my-works/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/novel/[id]/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/ranking/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/app/read/[novelId]/[chapterId]/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/app/search/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/app/settings/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/showcase/page.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/app/studio/[chapterId]/page.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/app/studio/page.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Chromium G09](g09/README.md) |
| src/app/translate/page.tsx | Mở / chạy | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/components/studio/ArcPlannerPanel.tsx | Mở / chạy | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/components/studio/AudioSceneVisualizerModal.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/components/studio/ChapterBeatReviewPanel.tsx | Mở / chạy | Tác giả | Phong cách và số trang | Đúng số khung | Báo bố cục sai | G02 | Chưa kiểm chứng |
| src/components/studio/ChapterProductionQueueBar.tsx | Mở / chạy | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | g03/README.md |
| src/components/studio/CharacterForgePanel.tsx | Mở / chạy | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/components/studio/NovelToComicPanel.tsx | Mở / chạy | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/components/studio/NovelWriterPanel.tsx | Mở / chạy | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/components/studio/ProductionModeSelector.tsx | Mở / chạy | Tác giả | Phong cách và số trang | Đúng số khung | Báo bố cục sai | G02 | Chưa kiểm chứng |
| src/components/studio/ProjectChapterManagerModal.tsx | Mở / chạy | Tác giả | Chap đã lưu | Đúng thứ tự trang | Hiển thị phần thiếu | G01 | Chưa kiểm chứng |
| src/components/studio/StoryCommunityComics.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Hồ sơ G09](g09/README.md) |
| src/components/studio/StudioBubbleOverlay.tsx | Mở / chạy | Tác giả | Bản nháp và phiên sửa | Bản xuất khớp bản duyệt | Giữ phiên trước | G05 | Chưa kiểm chứng |
| src/components/studio/StudioChapterReaderModal.tsx | Mở / chạy | Tác giả | Chap đã lưu | Đúng thứ tự trang | Hiển thị phần thiếu | G01 | Chưa kiểm chứng |
| src/components/studio/StudioDubbingPlayer.tsx | Mở / chạy | Độc giả, tác giả | Đoạn và giọng | Đọc đúng đoạn | Giữ vị trí | G07 | [Chromium](g07/README.md) |
| src/components/studio/WorkspaceProjectCastBar.tsx | Mở / chạy | Tác giả | Nguồn và nhân vật | Khớp tình tiết | Đưa ra duyệt | G04 | Chưa kiểm chứng |
| src/lib/studio/chapter-worker.ts | Mở / chạy | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | g03/README.md |
| src/services/CrawlJobManager.ts | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Kiểm tra nhập ngoại tuyến](g07/README.md) |
| src/services/MangaPreTranslateManager.ts | Mở / chạy | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/services/MangaTranslationService.ts | Mở / chạy | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/services/PuppeteerService.ts | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Kiểm tra nhập ngoại tuyến](g07/README.md) |
| src/services/SlidingPrefetchManager.ts | Mở / chạy | Tác giả, worker | Mã đợt | Lưu đúng một lần | Tiếp tục checkpoint | G03 | Chưa kiểm chứng |
| src/views/AdminDiscoveryView.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/views/AdminNovelListView.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Chromium](g07/README.md) |
| src/views/AdminScannerView.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/views/AdminUserView.tsx | Mở / chạy | Quản trị | Tác phẩm QA | Đúng trạng thái | Giữ bản cũ | G07 | [Mở trang](g07/README.md) |
| src/views/ChapterReadView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/views/CreateHubView.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Chromium G09](g09/README.md) |
| src/views/CreativeStudioHub.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Chromium G09](g09/README.md) |
| src/views/GenreView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/views/HomeView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/views/LibraryView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/views/MangaStudioView.tsx | Mở / chạy | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
| src/views/MyWorksView.tsx | Mở / chạy | Tác giả | Chap đã lưu | Đúng thứ tự trang | Hiển thị phần thiếu | G01 | Chưa kiểm chứng |
| src/views/NovelDetailView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Mở trang](g07/README.md) |
| src/views/RankingView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/views/SearchView.tsx | Mở / chạy | Khách, độc giả | Phiên và nội dung QA | Đúng quyền và dữ liệu | Giải thích lỗi | G07 | [Chromium](g07/README.md) |
| src/views/StudioShowcaseView.tsx | Mở / chạy | Tác giả | Nháp và thiết lập | Lưu đúng dữ liệu | Khôi phục nháp | G09 | [Chromium G09](g09/README.md) |
| src/views/TranslateView.tsx | Mở / chạy | Độc giả, tác giả | Nguồn và ngôn ngữ | Đủ câu và đúng phiên | Hiện gốc, thử lại | G06 | Chưa kiểm chứng |
