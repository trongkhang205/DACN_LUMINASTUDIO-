# KẾ HOẠCH TỔNG THỂ V35 — LUMINA MANGAKA ENGINE
> Bản sao lưu bền trong kho mã nguồn (`docs/KE_HOACH_V35_LUMINA_MANGAKA_ENGINE.md`).
> Trạng thái: **HOÀN TẤT 100% & ĐÃ KIỂM CHỨNG THỰC TẾ TRÊN WEB THẬT + SQL SERVER + RTX 4060** (2026-12-21).

## Mục Tiêu Cốt Lõi
Nâng cấp toàn diện chuỗi sáng tác truyện tranh & tiểu thuyết đa chương của Lumina Studio đạt chuẩn cảm giác tác giả con người:
1. **Cốt truyện rành mạch liên chương:** Series Bible + Bảng Xưng Hô & Khẩu Khí (`PronounMatrix`) + Dàn ý 4 hồi (*Khởi–Thừa–Chuyển–Hợp*) + Sổ Trí Nhớ Sống (`LivingContinuityLedger`) tự cập nhật vị trí, đạo cụ, trạng thái thể lực và 2 câu thoại cuối sau mỗi trang/chương.
2. **Lời thoại & nhịp thở chiến đấu tự nhiên:** Tách 2 bước biên kịch (Bước 2A thuần Tiếng Việt, Hybrid Cloud-First timeout `8s` → Fallback `lumina-story:4b` -> Bước 2B biên dịch hình ảnh), **Khung Im Lặng (`isSilentPanel`)**, luật *Show Don't Tell*, hội thoại Tung–Hứng, **4 Nhịp Thở Chiến Đấu** (*Inhale → Motion → Impact Splash → Exhale*) + **Quy tắc Trục 180°**.
3. **Dàn trang Manga & Lồng tiếng đồng bộ:** Thêm 3 layout bất đối xứng Mobile-friendly (`manga_establishing`, `manga_impact_splash`, `manga_dialogue_rhythm`), bóng thoại `whisper`, đặt bóng theo thứ tự đọc + đuôi trỏ đúng nhân vật trái/phải, đồng bộ nhịp thở sang Kokoro-VI / Edge TTS, và Director Preview duyệt nhanh trước khi đốt GPU.
4. **Khóa nhân vật cố định không sai mặt (RTX 4060 8GB):** IP-Adapter Scale động theo cỡ khung (`0.52 / 0.42 / 0.34 / 0.26 / 0.0`), khóa trục Trái/Phải cho 2 nhân vật, nút tùy chọn **Khóa sâu 3 góc** lưu vào `StudioCharacter.variantsJson`, và **Safe 8GB Crop-and-Refine Face Pass** (chung trọng số `UNet/VAE`, chỉ chạy trên mặt nhỏ `area_ratio 0.004..0.06` khi `free_vram_mb >= 1600`, Hard Watchdog `<= 7.200 MB`).

## Checklist 5 Gói Triển Khai
- [x] **Gói 1 — Lõi Dữ Liệu Mangaka (`0 MB VRAM`):** `src/lib/studio/mangaka-director.ts`, `src/lib/studio/styles.ts`, `src/lib/studio/page-payload.ts`.
- [x] **Gói 2 — Bộ Não Biên Kịch 2 Bước Hybrid & Đa Chương:** `src/lib/gemini.ts`, `src/lib/studio/comic-ai.ts`, `src/lib/studio/arc-planner.ts`, `one-prompt-comic/route.ts`, `novel-to-comic/analyze/route.ts`, `arc-planner/route.ts`, `novels/write/route.ts`.
- [x] **Gói 3 — Dàn Trang Manga Bất Đối Xứng, Đuôi Bóng, Lồng Tiếng & Director Preview UI:** `mangaStudio.ts`, `page-composer.ts`, `page-payload.ts`, `bubble-placer.ts`, `dubbing.ts`, `dubbing/route.ts`, `NovelToComicPanel.tsx`, `ArcPlannerPanel.tsx`, `MangaStudioView.tsx`.
- [x] **Gói 4 — Khóa Nhân Vật & Safe 8GB Face Refine trên `:8002`:** `D:\MyLocalAIGateway\comic_renderer\server.py`, `render-panel/route.ts`, `characters/generate/route.ts`, `CharacterForgePanel.tsx`.
- [x] **Gói 5 — Tổng Kiểm Chứng `V35-T01 → V35-T18`:** `v35-mangaka-engine.test.ts` (`19/19` file · `111/111` Vitest PASS), `tsc` (0 lỗi), `eslint` (0 lỗi), `py_compile` (0 lỗi), `next build` (`65/65` routes), Live Chrome E2E + tạo & lưu bền bộ **Phá Vây Hủy Diệt (Breakout Protocol)** (3 trang · 4 nhân vật khóa · Kael khóa 3 góc) cùng **Thanh Vân Tử Lôi Kiếm (Demo V30)** (4 trang · 1 nhân vật), VRAM đỉnh `6.820 MB / 8.188 MB`, xả GPU về `187 MB` sau khi dừng daemon.

## Kết Quả Thực Đo (2026-12-21)
- **Tác phẩm bền trong SQL Server (`admin_lumina`, `isPublic: true`):**
  1. `Phá Vây Hủy Diệt (Breakout Protocol)` (`id: 348ce9d3-e705-4555-ae68-16de7b09b625`): 3 trang (`manga_establishing` · `manga_dialogue_rhythm` · `manga_impact_splash` Ultra), 4 nhân vật khóa (`Kael` + khóa sâu 3 góc, `Vex`, `Sera`, `Draven`), 7/7 tài nguyên HTTP 200.
  2. `Thanh Vân Tử Lôi Kiếm (Demo V30)` (`id: 77913623-5454-4f11-a7e6-a581d3ba68a6`): 4 trang, 1 nhân vật khóa (`Lâm Phong`), 5/5 tài nguyên HTTP 200.
- **Tốc độ & VRAM thực đo trên RTX 4060 8GB:**
  - Phân tích đề cương Đa Chương (`plan_arc`): `0.04s` (nhận diện 3 chương, 4 nhân vật, 4 quy tắc xưng hô).
  - Biên kịch 1 chương Đa Chương (`write_chapter`): Ch1 `14.94s` (`groq:openai/gpt-oss-120b`), Ch2 có Continuity Ledger `62.82s` (đủ 5 trang).
  - Biên kịch 1-Prompt Hybrid (`gemini-flash-lite-latest`): `6.68s – 7.32s`; Chế độ Offline 4B (`ollama:lumina-story:4b`): `32.17s`.
  - Chuyển thể Tiểu thuyết → Truyện tranh: `4.97s – 5.30s` (`gemini-flash-lite-latest`).
  - Tiểu thuyết AI liên chương (2 chương): `16.02s` (`762 từ` + `790 từ`).
  - Đúc nhân vật đơn: `10.94s – 20.24s`; Khóa sâu 3 góc (`three_quarter` + `full_body`): `38.47s`.
  - Vẽ + ghép 1 trang 4 khung: `53.07s` (`fast`) · `83.48s – 108.70s` (`ultra` + Safe 8GB Face Refine).
  - Lồng tiếng 4 nhịp thở (`inhale_pause`, `shout_impact`, `panting_fast`, `calm_exhale`): `3.05s`.
  - Canvas Whisper Edit + Undo (`PATCH` + `PUT restore_previous`): `7.83s` (0 lỗi console).
  - Peak VRAM: `6.820 MB / 8.188 MB` (0 OOM, xả về `336 MB` ngay sau khung cuối, `187 MB` khi tắt dịch vụ).
