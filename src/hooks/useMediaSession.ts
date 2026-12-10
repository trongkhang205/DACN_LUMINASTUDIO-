"use client";

import { useCallback, useEffect, type MutableRefObject } from "react";

// ═══ [V19-Modular] Hook quản lý Media Session API (màn hình khóa ĐT, Windows/macOS & tai nghe Bluetooth) ═══

export interface UseMediaSessionOptions {
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  speedRef: MutableRefObject<number>;
  isPlaying: boolean;
  speed: number;
  title?: string;
  novelTitle?: string;
  coverImage?: string;
  chapterId: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPlayAction: () => void;
  onPauseAction: () => void;
  onStopAction: () => void;
  onPrevAction?: () => void;
  onNextAction?: () => void;
}

export function useMediaSession(opts: UseMediaSessionOptions) {
  const {
    audioRef,
    speedRef,
    isPlaying,
    speed,
    title,
    novelTitle,
    coverImage,
    chapterId,
    hasPrev,
    hasNext,
    onPlayAction,
    onPauseAction,
    onStopAction,
    onPrevAction,
    onNextAction,
  } = opts;

  const updateMediaSessionPosition = useCallback(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState !== "function") return;
    const el = audioRef.current;
    const chunks: any[] = Array.isArray((window as any)._allChunks) ? (window as any)._allChunks : [];
    const ci = (window as any)._currentPlayingIndex ?? -1;
    const curChunk = chunks.find((c: any) => c.chunkIndex === ci);
    if (!el || !curChunk) return;

    const totalMs = chunks.reduce((acc, c) => acc + (Number(c.durationMs) || 4000), 0);
    const totalSec = totalMs / 1000;
    const posSec =
      ((curChunk.baseOffset || 0) + (Number.isFinite(el.currentTime) ? el.currentTime * 1000 : 0)) / 1000;
    if (!Number.isFinite(totalSec) || totalSec <= 0.5 || !Number.isFinite(posSec)) return;

    try {
      ms.setPositionState({
        duration: totalSec,
        playbackRate: Math.max(0.5, Math.min(2.0, speedRef.current || 1.0)),
        position: Math.max(0, Math.min(totalSec - 0.05, posSec)),
      });
    } catch {}
  }, [audioRef, speedRef]);

  // Cập nhật tiêu đề, tên truyện & ảnh bìa trên màn hình khóa
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const absCover = coverImage
        ? coverImage.startsWith("http")
          ? coverImage
          : `${origin}${coverImage.startsWith("/") ? "" : "/"}${coverImage}`
        : `${origin}/logo.png`;
      const artwork: MediaImage[] = [
        { src: absCover, sizes: "512x512", type: "image/jpeg" },
        { src: `${origin}/logo.png`, sizes: "512x512", type: "image/png" },
      ];
      if (typeof MediaMetadata !== "undefined") {
        ms.metadata = new MediaMetadata({
          title: title || "Đang nghe chương truyện",
          artist: novelTitle || "Lumina Studio AI",
          album: "Lumina Studio Audio",
          artwork,
        });
      }
    } catch {}
  }, [title, novelTitle, coverImage, chapterId]);

  // Cập nhật trạng thái playing / paused
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying
        ? "playing"
        : audioRef.current?.src
        ? "paused"
        : "none";
      if (isPlaying) {
        updateMediaSessionPosition();
      }
    } catch {}
  }, [isPlaying, speed, audioRef, updateMediaSessionPosition]);

  // Đăng ký các nút bấm phần cứng & màn hình khóa
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;

    const seekByDeltaSec = (deltaSec: number) => {
      const el = audioRef.current;
      const chunks: any[] = Array.isArray((window as any)._allChunks) ? (window as any)._allChunks : [];
      const ci = (window as any)._currentPlayingIndex ?? -1;
      const curChunk = chunks.find((c: any) => c.chunkIndex === ci);
      if (!el || !curChunk) return;
      const currentGlobalMs = (curChunk.baseOffset || 0) + (el.currentTime || 0) * 1000;
      const targetMs = Math.max(0, currentGlobalMs + deltaSec * 1000);
      window.dispatchEvent(new CustomEvent("nebula-audio-seek", { detail: { offsetMs: targetMs } }));
    };

    const safeSetHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {}
    };

    safeSetHandler("play", onPlayAction);
    safeSetHandler("pause", onPauseAction);
    safeSetHandler("stop", onStopAction);
    safeSetHandler("seekbackward", (details) => seekByDeltaSec(-(details?.seekOffset || 10)));
    safeSetHandler("seekforward", (details) => seekByDeltaSec(details?.seekOffset || 10));
    safeSetHandler("seekto", (details) => {
      if (typeof details?.seekTime === "number" && Number.isFinite(details.seekTime)) {
        window.dispatchEvent(
          new CustomEvent("nebula-audio-seek", { detail: { offsetMs: Math.max(0, details.seekTime * 1000) } })
        );
      }
    });
    safeSetHandler("previoustrack", hasPrev && onPrevAction ? onPrevAction : null);
    safeSetHandler("nexttrack", hasNext && onNextAction ? onNextAction : null);

    return () => {
      (
        ["play", "pause", "stop", "seekbackward", "seekforward", "seekto", "previoustrack", "nexttrack"] as MediaSessionAction[]
      ).forEach((act) => safeSetHandler(act, null));
    };
  }, [audioRef, hasPrev, hasNext, onPlayAction, onPauseAction, onStopAction, onPrevAction, onNextAction]);

  return { updateMediaSessionPosition };
}
