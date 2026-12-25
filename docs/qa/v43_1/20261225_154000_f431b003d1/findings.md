# Findings — LuminaNovel V43.1 (20261225_154000_f431b003d1)

- Open P0: 0
- Open P1: 0
- Open P2: 5
- Unverified closed P0/P1: 0

- **V43_1-P1-001 (P1, CLOSED):** Stale renderer.warm file in ai-service/gpu_gate.py caused HTTP 500 on Manga OCR whenever :8002 was stopped.
- **V43_1-P1-002 (P1, CLOSED):** v43_1-r18-finalize.mjs previously fabricated GPU intervals, hardcoded openP0/openP1=0, and copied demoAfter to demoBefore.
- **V43_1-P1-003 (P1, CLOSED):** NovelToComicPanel.tsx, chapter-production.ts, and AudioPlayer.tsx did not transmit projectId/character/timeline/speakerVoiceMap/resumeSegmentId; audio route used idx % 2.
- **V43_1-P1-004 (P1, CLOSED):** NovelToComicPanel.tsx:996,1077 fabricates eventId='panel_<n>' and hardcodes timelineVersion=1; render-panel/route.ts:218-248 calls stateAt() without server timelineVersion or chapter-event mapping, throwing Unknown eventId -> HTTP 500 on projects with ch1_ev1 or legacy projects with empty ledger; worker drawPage() does not resolve stateAt/buildFramePlan identically.
- **V43_1-P2-001 (P2, OPEN):** C5 gate passed (6/6 Hard Probes + 4/4 Trio exact 3 people & outfits via Layout-First Harmonization at 7.86s warm/frame), but full 50-scene batch + 10 fresh unseen holdout + full-body 3-person pose variety without ControlNet remain open.
- **V43_1-P2-002 (P2, OPEN):** Valid local licensed manga corpus remains 1/30 (1/10 JA CC-BY-SA Wikipe-tan, 0/10 ZH, 0/10 KO); missing 9 JA + 10 ZH + 10 KO licensed pages (BLOCKED).
- **V43_1-P2-003 (P2, OPEN):** Korean alias 수야국=>Cục Canh Đêm fixed ko_vi (7/7, 0 leaks); on 14 samples via product API /api/translation/translate/[chapterId], 11/14 passing chapters hit 61/62 terms (98.4%, 0 leaks) while 3/14 (Ch.1, Ch.7, Ch.103 ko) tripped strict validator (62/80=77.5% overall); blind human grading sheet awaits reviewer (PENDING_HUMAN_REVIEW).
- **V43_1-P2-004 (P2, OPEN):** Real Kokoro-VI 24kHz TTS + Chromium playback verified across 2 chapter switches, non-alternating 2 male + 1 female speakers, seek, voice change, and 409 REQUIRES_RESELECT; continuous 60-minute wall-clock soak and human listening review remain pending.
- **V43_1-P2-005 (P2, OPEN):** Real end-to-end Chapter 1 completed via Studio APIs + 2-PID worker kill/resume (4 pages, 8 brand-new unique GPU panels, 3 newly forged characters, Sharp bubbles, normalized undo deepStrictEqual, offline viewer verified); D2 visual audit caught & fixed 2-char solo/portrait tag leak in frame-plan.ts/render-panel; full 3-chapter ~45-page / 90-panel scale run remains pending.
- **V43_1-P2-006 (P2, CLOSED):** Previous R04 script used Prisma directly and self-read checkpoint in same process instead of stopping and restarting real CrawlJobManager worker across two distinct QA PIDs via API + UI.
