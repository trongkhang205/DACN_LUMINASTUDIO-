"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  canTabAdvanceAfterConflict,
  clampProgressPosition,
  formatProgressAnchor,
  loadOfflineProgress,
  parseProgressAnchor,
  resolveRestoreTargetWithNotice,
  saveOfflineProgress,
  shouldFlushProgress,
  type ReadingProgressSnapshot,
  type RestoreNoticeReason,
} from "@/lib/reading-progress";

interface UseReadingProgressSyncOptions {
  userId?: string | null;
  novelId: string;
  chapterId: string;
  contentVersion?: number;
  layoutSignature?: string;
  getAudioMs?: () => number;
  getVoiceId?: () => string | null;
  onRestoreAudioMs?: (audioMs: number) => void;
  onRestoreNotice?: (reason: RestoreNoticeReason) => void;
}

const READING_LINE_TOP_PX = 108;

function findAnchorElement(anchorId: string): HTMLElement | null {
  if (!anchorId || typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(
    `[data-progress-anchor="${CSS.escape(anchorId)}"]`
  );
}

function scrollToAnchorWithOffset(anchorId: string, offsetRatio: number): boolean {
  const target = findAnchorElement(anchorId);
  if (!target) return false;
  const rect = target.getBoundingClientRect();
  const absTop = window.scrollY + rect.top;
  const intraPx = clampProgressPosition(offsetRatio) * Math.max(0, rect.height);
  const desiredTop = Math.max(0, Math.round(absTop + intraPx - READING_LINE_TOP_PX));
  window.scrollTo({ top: desiredTop, behavior: "auto" });
  return true;
}

export function useReadingProgressSync({
  userId,
  novelId,
  chapterId,
  contentVersion = 0,
  layoutSignature = "",
  getAudioMs,
  getVoiceId,
  onRestoreAudioMs,
  onRestoreNotice,
}: UseReadingProgressSyncOptions) {
  const localUserScope = userId && userId.trim() ? userId.trim() : "guest";
  const expectedVersionRef = useRef<number>(0);
  const lastSentAtRef = useRef<number>(0);
  const restoredChapterRef = useRef<string>("");
  const lastUserInteractionMsRef = useRef<number>(0);
  const hasUnsentInteractionRef = useRef<boolean>(false);
  const conflictLockedUntilInteractionRef = useRef<boolean>(false);
  const programmaticScrollUntilRef = useRef<number>(0);
  const activeAnchorRef = useRef<{ anchorId: string | null; offsetRatio: number; position: number }>({
    anchorId: null,
    offsetRatio: 0,
    position: 0,
  });

  const readCurrentMetrics = useCallback(() => {
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const position = clampProgressPosition(window.scrollY / maxScroll);

    const anchorEls = Array.from(
      document.querySelectorAll<HTMLElement>("[data-progress-anchor]")
    );
    let chosenEl: HTMLElement | null = null;
    for (const el of anchorEls) {
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) continue;
      if (rect.bottom >= READING_LINE_TOP_PX) {
        chosenEl = el;
        break;
      }
    }
    if (!chosenEl && anchorEls.length > 0 && position > 0.95) {
      chosenEl = anchorEls[anchorEls.length - 1];
    }

    let anchor: string | null = null;
    let anchorId: string | null = null;
    let offsetRatio = 0;
    if (chosenEl) {
      anchorId = chosenEl.getAttribute("data-progress-anchor") || null;
      if (anchorId) {
        const rect = chosenEl.getBoundingClientRect();
        const rawOffset =
          rect.top <= READING_LINE_TOP_PX
            ? (READING_LINE_TOP_PX - rect.top) / Math.max(1, rect.height)
            : 0;
        offsetRatio = clampProgressPosition(rawOffset);
        anchor = formatProgressAnchor(anchorId, offsetRatio);
      }
    }

    activeAnchorRef.current = { anchorId, offsetRatio, position };
    const audioMs = Math.max(0, Math.floor(getAudioMs?.() || 0));
    const voiceId = getVoiceId?.() || null;
    return { position, anchor, anchorId, offsetRatio, audioMs, voiceId };
  }, [getAudioMs, getVoiceId]);

  const flushProgress = useCallback(
    async (force = false) => {
      if (!novelId || !chapterId) return;
      // Do not overwrite server/local progress on passive tab hide/unmount if the user never scrolled in this tab
      if (force && !hasUnsentInteractionRef.current) return;
      if (conflictLockedUntilInteractionRef.current) return;

      const now = Date.now();
      if (!shouldFlushProgress(lastSentAtRef.current, now, 10_000, force)) return;
      lastSentAtRef.current = now;

      const { position, anchor, audioMs, voiceId } = readCurrentMetrics();
      const snapshot: ReadingProgressSnapshot = {
        novelId,
        chapterId,
        position,
        anchor,
        audioMs,
        contentVersion,
        progressVersion: expectedVersionRef.current,
        voiceId,
        updatedAt: new Date(now).toISOString(),
      };
      saveOfflineProgress(window.localStorage, localUserScope, snapshot);

      // Guests store progress locally only — never send to /api/user/history
      if (!userId) {
        hasUnsentInteractionRef.current = false;
        return;
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) return;

      const sendPatch = async (expectedVersion: number) => {
        const res = await fetch("/api/user/history", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelId,
            chapterId,
            position,
            anchor,
            audioMs,
            contentVersion,
            expectedVersion,
          }),
          keepalive: force,
        });
        const data = await res.json().catch(() => null);
        return { res, data };
      };

      try {
        let { res, data } = await sendPatch(expectedVersionRef.current);
        if (res.status === 409 && data?.latest?.progressVersion) {
          const latestVersion = Number(data.latest.progressVersion);
          const isUninitializedRow =
            Number(data.latest.scrollPosition || 0) === 0 && !data.latest.progressAnchor;
          const canAdvance =
            isUninitializedRow ||
            canTabAdvanceAfterConflict({
              lastUserInteractionMs: lastUserInteractionMsRef.current,
              serverLatestUpdatedAt: data.latest.lastReadAt,
            });
          expectedVersionRef.current = latestVersion;
          if (canAdvance) {
            ({ res, data } = await sendPatch(latestVersion));
          } else {
            conflictLockedUntilInteractionRef.current = true;
            hasUnsentInteractionRef.current = false;
            if (data.latest.chapterId === chapterId) {
              saveOfflineProgress(window.localStorage, userId, {
                novelId,
                chapterId,
                position: Number(data.latest.scrollPosition || 0),
                anchor: data.latest.progressAnchor || null,
                audioMs: Number(data.latest.audioPositionMs || 0),
                contentVersion: Number(data.latest.contentVersion || 0),
                progressVersion: latestVersion,
                updatedAt: data.latest.lastReadAt || new Date().toISOString(),
              });
            }
            return;
          }
        }

        if (res.ok && data?.progress?.progressVersion) {
          expectedVersionRef.current = data.progress.progressVersion;
          hasUnsentInteractionRef.current = false;
          saveOfflineProgress(window.localStorage, userId, {
            ...snapshot,
            progressVersion: data.progress.progressVersion,
          });
        }
      } catch {
        // Offline snapshot already persisted locally for this userId
      }
    },
    [userId, localUserScope, novelId, chapterId, contentVersion, readCurrentMetrics]
  );

  // Restore progress on mount / chapter change (strictly isolated per userId or guest)
  useEffect(() => {
    if (!novelId || !chapterId) {
      expectedVersionRef.current = 0;
      return;
    }
    const scope = `${localUserScope}:${novelId}:${chapterId}`;
    if (restoredChapterRef.current === scope) return;
    restoredChapterRef.current = scope;
    lastUserInteractionMsRef.current = 0;
    hasUnsentInteractionRef.current = false;
    conflictLockedUntilInteractionRef.current = false;
    const ac = new AbortController();

    void (async () => {
      const local = loadOfflineProgress(window.localStorage, localUserScope, novelId, chapterId);
      let server: ReadingProgressSnapshot | null = null;
      if (userId) {
        try {
          const res = await fetch(`/api/user/history?novelId=${encodeURIComponent(novelId)}`, {
            signal: ac.signal,
            cache: "no-store",
          });
          if (res.ok) {
            const data = await res.json();
            const p = data?.progress;
            if (p) {
              expectedVersionRef.current = Number(p.progressVersion || 1);
              if (p.chapterId === chapterId) {
                server = {
                  novelId,
                  chapterId,
                  position: Number(p.scrollPosition || 0),
                  anchor: p.progressAnchor || null,
                  audioMs: Number(p.audioPositionMs || 0),
                  contentVersion: Number(p.contentVersion || 0),
                  progressVersion: Number(p.progressVersion || 1),
                  updatedAt: p.lastReadAt || new Date(0).toISOString(),
                };
              }
            }
          }
        } catch {
          // fallback to offline local progress
        }
      }
      if (ac.signal.aborted) return;

      const validAnchors = new Set(
        Array.from(document.querySelectorAll<HTMLElement>("[data-progress-anchor]"))
          .map((el) => el.getAttribute("data-progress-anchor") || "")
          .filter(Boolean)
      );
      const decision = resolveRestoreTargetWithNotice({
        server,
        local,
        currentContentVersion: contentVersion,
        validAnchors: validAnchors.size ? validAnchors : undefined,
        currentVoiceId: getVoiceId?.() || null,
      });

      onRestoreNotice?.(decision.noticeReason);

      let didProgrammaticScroll = false;
      if (decision.anchorId) {
        const scrolled = scrollToAnchorWithOffset(decision.anchorId, decision.anchorOffset);
        if (scrolled) {
          didProgrammaticScroll = true;
          activeAnchorRef.current = {
            anchorId: decision.anchorId,
            offsetRatio: decision.anchorOffset,
            position: decision.position,
          };
        } else if (decision.position > 0.02) {
          didProgrammaticScroll = true;
          const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
          window.scrollTo({ top: Math.round(decision.position * maxScroll), behavior: "auto" });
        }
      } else if (decision.anchor) {
        const parsed = parseProgressAnchor(decision.anchor);
        if (parsed.anchorId && scrollToAnchorWithOffset(parsed.anchorId, parsed.offsetRatio)) {
          didProgrammaticScroll = true;
        } else if (decision.position > 0.02) {
          didProgrammaticScroll = true;
          const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
          window.scrollTo({ top: Math.round(decision.position * maxScroll), behavior: "auto" });
        }
      } else if (decision.position > 0.02) {
        didProgrammaticScroll = true;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        window.scrollTo({ top: Math.round(decision.position * maxScroll), behavior: "auto" });
      }
      if (didProgrammaticScroll) {
        programmaticScrollUntilRef.current = Date.now() + 220;
      }
      if (decision.anchorId) {
        const settleAnchorId = decision.anchorId;
        const settleOffset = decision.anchorOffset;
        const settleDeadline = Date.now() + 2200;
        const onImgLoad = (ev: Event) => {
          if (hasUnsentInteractionRef.current || Date.now() > settleDeadline) {
            document.removeEventListener("load", onImgLoad, true);
            return;
          }
          if ((ev.target as HTMLElement | null)?.tagName === "IMG") {
            programmaticScrollUntilRef.current = Date.now() + 180;
            scrollToAnchorWithOffset(settleAnchorId, settleOffset);
          }
        };
        document.addEventListener("load", onImgLoad, true);
        setTimeout(() => document.removeEventListener("load", onImgLoad, true), 2300);
      }
      if (decision.audioMs > 0) {
        onRestoreAudioMs?.(decision.audioMs);
      }
    })();

    return () => {
      ac.abort();
      void flushProgress(true);
    };
  }, [
    userId,
    localUserScope,
    novelId,
    chapterId,
    contentVersion,
    getVoiceId,
    onRestoreAudioMs,
    onRestoreNotice,
    flushProgress,
  ]);

  // Re-anchor smoothly when fontSize, translation mode, or viewport orientation/width changes
  const prevLayoutSigRef = useRef<string>(layoutSignature);
  useEffect(() => {
    if (prevLayoutSigRef.current === layoutSignature) return;
    prevLayoutSigRef.current = layoutSignature;
    const saved = activeAnchorRef.current;
    if (!saved.anchorId && saved.position <= 0.02) return;

    const raf = requestAnimationFrame(() => {
      programmaticScrollUntilRef.current = Date.now() + 350;
      if (saved.anchorId && scrollToAnchorWithOffset(saved.anchorId, saved.offsetRatio)) {
        return;
      }
      if (saved.position > 0.02) {
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        window.scrollTo({ top: Math.round(saved.position * maxScroll), behavior: "auto" });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [layoutSignature]);

  useEffect(() => {
    let lastWidth = typeof window !== "undefined" ? window.innerWidth : 0;
    let lastHeight = typeof window !== "undefined" ? window.innerHeight : 0;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    const reanchorOnViewportChange = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w === lastWidth && Math.abs(h - lastHeight) < 120) return;
      lastWidth = w;
      lastHeight = h;
      const saved = activeAnchorRef.current;
      if (!saved.anchorId && saved.position <= 0.02) return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        programmaticScrollUntilRef.current = Date.now() + 350;
        if (!saved.anchorId || !scrollToAnchorWithOffset(saved.anchorId, saved.offsetRatio)) {
          if (saved.position > 0.02) {
            const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
            window.scrollTo({ top: Math.round(saved.position * maxScroll), behavior: "auto" });
          }
        }
      }, 60);
    };

    window.addEventListener("resize", reanchorOnViewportChange, { passive: true });
    window.addEventListener("orientationchange", reanchorOnViewportChange);
    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener("resize", reanchorOnViewportChange);
      window.removeEventListener("orientationchange", reanchorOnViewportChange);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const now = Date.now();
      lastUserInteractionMsRef.current = now;
      hasUnsentInteractionRef.current = true;
      conflictLockedUntilInteractionRef.current = false;
      readCurrentMetrics();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flushProgress(false), 600);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushProgress(true);
    };
    const onOnline = () => {
      if (hasUnsentInteractionRef.current) void flushProgress(true);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("online", onOnline);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("online", onOnline);
    };
  }, [flushProgress, readCurrentMetrics]);

  return { flushProgress };
}
