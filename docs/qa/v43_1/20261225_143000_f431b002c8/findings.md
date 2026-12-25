# Findings — LuminaNovel V43.1 (20261225_143000_f431b002c8)

- Open P0: 0
- Open P1: 0
- Open P2: 5
- Unverified closed P0/P1: 0

- **V43_1-P1-001 (P1, CLOSED):** Stale renderer.warm file in ai-service/gpu_gate.py caused HTTP 500 on Manga OCR whenever :8002 was stopped.
- **V43_1-P1-002 (P1, CLOSED):** v43_1-r18-finalize.mjs previously fabricated GPU intervals, hardcoded openP0/openP1=0, and copied demoAfter to demoBefore.
- **V43_1-P1-003 (P1, CLOSED):** NovelToComicPanel.tsx, chapter-production.ts, and AudioPlayer.tsx did not transmit projectId/character/timeline/speakerVoiceMap/resumeSegmentId; audio route used idx % 2.
- **V43_1-P2-001 (P2, OPEN):** Single-pass SDXL 3-person wide shots (seeds 4333..4336) reached 2/4 exact 3-person headcount (up from 1/4) with color bleed on s4333 and strip split on s4336; probe_clean_04 showed heterochromia eye-bleed across 46-54% regional feathering.
- **V43_1-P2-002 (P2, OPEN):** After strictly filtering out web screenshot, car photo, and 2 blank demo PNGs, valid local licensed manga corpus is 1/30 (1/10 JA CC-BY-SA Wikipe-tan, 0/10 ZH, 0/10 KO); detect-ocr returned empty originalText and LaMa left 3 edge chars + solid black title fill.
- **V43_1-P2-003 (P2, OPEN):** ko_vi sample B leaked 2 Hangul chars (Số야국) due to missing Korean glossary alias 수야국; blind human grading sheet awaits human reviewer (PENDING_HUMAN_REVIEW).
- **V43_1-P2-004 (P2, OPEN):** Real Kokoro-VI + Chromium playback verified on 8 clips (28.98s, RTF=0.208, 2 chapter switches); continuous 60-minute wall-clock browser playback soak and human listening review remain pending.
- **V43_1-P2-005 (P2, OPEN):** Real authenticated Studio API comic created 3 chapters, 6 pages, 12 unique GPU frames, 5 locked characters, edit+server undo+offline viewer; full 45-page / 90-unique-panel scale run (~18 min GPU) remains pending.
