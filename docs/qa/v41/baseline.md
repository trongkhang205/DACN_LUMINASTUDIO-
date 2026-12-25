# V41 · Mốc QA ngày 25/12/2026

Mã nền 47bc546 gồm cả thay đổi chưa commit. SHA-256 trên các đường dẫn Windows sắp xếp tăng dần rồi nối tên và byte từng tệp của src/**/*, prisma/schema.prisma, ai-service/*.py, scripts/v4/*.py, package*.json, next.config.ts và tsconfig.json là `f3e7eb9e97b218f0c298a82d22868bc97306d84cf0f4749c936cd35502392ce6`. Node 26.13.1, Next 16.5.1, React 19.2.4, Prisma 5.22, Vitest 3.2.4.

## Phạm vi

- Nguồn LuminaNovel chỉ đọc hai demo. Bản sao LuminaV39_QA_20261224_110512_7a2ef187da có 53 truyện, 4.156 chương, 8 mục từ điển. Kiểm SHA-256 và giải mã 573 ảnh QA, khớp 7 trang demo. Đối chiếu trước và sau trên cả hai DB, bỏ qua lượt xem, lượt thích và updatedAt theo script V39. Dấu từng demo trong g00/baseline.json theo thứ tự Phá Vây Hủy Diệt và Thanh Vân Tử Lôi Kiếm.
- Web riêng tại 127.0.0.1 cổng 3098, bản sao qa-uploads và .next riêng. Bộ chặn mạng V39, đầu dịch vụ AI trỏ loopback cổng 1. Không gọi dịch, TTS, OCR, SDXL hoặc trainer thật. Không đổi môi trường ứng dụng. Lúc kiểm tra đầu hai lượt RAM trống 4.105 và 1.791 trên 16.108 MiB. GPU ngoài phiên đo 267 MiB, 0%, 48°C. Brave PID 25372 và 33912 xuất hiện khi kiểm tra. Đây là mẫu tức thời.
- Đã đọc /api/tags của Ollama cục bộ. Cấu hình chung lumina-story:4b có digest 58725e7aadd1270308e183dd247ce0d5bf9809155476d647c99facb0ec011a19. Studio lumina-story:4b-v3 có digest 913d802f21e4591fd89984bd47cbcb3c35e4b0737ae54f706602fd8e54f86176. Cần ghi lại provider thực khi chạy AI.

## Bản đồ luồng cần bảo vệ

| Điểm vào | Nơi đọc hoặc thay đổi | Ca phải giữ |
|---|---|---|
| /translate và api/translate/text | TranslateView, lịch sử trình duyệt, provider dịch | Tách sổ khỏi lịch sử, hủy phản hồi cũ |
| api/translation/translate/[chapterId] | chapter-translation-cache.ts đọc V39ChapterText, đối chiếu contentRevision và glossaryRevision khi dùng ChapterTranslation | Không ghi phiên thử vào bản bền vững |
| api/manga/glossary và manga-scan-batch-core.ts | StoryGlossary và trigger V39GlossaryRevision | Tăng phiên khi thêm, sửa, xóa |
| MangaTranslationService, MangaPreTranslateManager | Tải trước và dùng lại kết quả trang | Không dùng kết quả cũ sau đổi tiếng hay sửa từ |
| api/studio/translate-bubbles và api/studio/dubbing | Văn bản bóng thoại, ID, thứ tự, giọng | Không sửa lời gốc hay đổi vai |
| api/translate/tts và api/translation/audio/[chapterId] | Chữ đã chọn, giọng, phát và cache chương | Không phát bản trước sau khi đổi chữ |

SQL QA có view 702625546, trigger 686625489 hoạt động. Giao dịch kiểm thử tạo truyện và chương tạm, đọc phiên từ view sau từng thao tác rồi rollback. Lỗi thiếu view P2010/208 được mô phỏng ở v39-translation.test.ts để kiểm tra đọc nguyên bản và bỏ cache. Chưa thử hạ schema thật. Quyền API được thử với yêu cầu ghi thiếu trường để tránh sửa dữ liệu. Kiểm tra cache xuyên phiên có dữ liệu dịch thật thuộc G04–G05.

## Quy tắc đánh giá

Giữ G06 V40 làm bộ phát triển. Thư mục cục bộ bị Git bỏ qua backups/v41-holdout có private.psv, input.json, key.json, pages.json và 32 PNG tổng hợp. Chạy node scripts/qa/v41-fixtures.mjs từ máy có tệp nguồn riêng. Dấu gói f46695ca6d0c2d82c63c9f7fa48b39456abf9216d63286718f21224fde964192. Đã kiểm tra trùng nguyên văn với fixtures.json G06 và train/valid V4 ở thư mục gốc V4 cùng dialogue-data. Không đưa tệp vào prompt, huấn luyện hay báo cáo công khai.

40 tình huống song song × 4 tiếng Anh, Trung, Nhật, Hàn, 8 tình huống mỗi nhóm. A/B có hai nhóm chương liên tiếp. Trang kiểm thử chữ dựng từ cùng bộ câu, có trang im lặng, nhiều bóng, nghiêng và thường. Khi chấm phải nhóm theo tình huống, không tính các bản song song hay bóng lặp như quan sát độc lập. Chưa duyệt ngôn ngữ, tính liên tục của chương hay độ đại diện tranh thật. Trước G09 cần người đọc từng tiếng rà bản tham chiếu, duyệt bộ chương liền mạch và kiểm tra rò rỉ theo tình huống với dữ liệu cuối.

Áp dụng [mục 6 của kế hoạch](../../superpowers/plans/2026-12-25-lumina-v41.md) từ G00. Người triển khai đo đủ mẫu, kể cả timeout. Người đọc nguồn chấm mù, người thứ hai xử lý bất đồng. Chủ dự án quyết định phát hành. Sổ yêu cầu 100% đúng phạm vi và p95 ≤50 ms với 1.000 mẫu. Thay model cần tăng ≥5 điểm phần trăm, không giảm từng tiếng, không lỗi nghiêm trọng mới và đủ bằng chứng. Chưa có kết luận chất lượng model.
