"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  resolveActiveTrackOnChapterVisit,
  resolveGlobalAudioPresentation,
  type AudioPresentationMode,
  type GlobalAudioTrack,
} from "@/lib/global-audio-state";

// ═══ [V20-GlobalAudio] Context toàn cục giữ phiên nghe Audio xuyên suốt khi chuyển trang ═══

interface GlobalAudioContextValue {
  activeTrack: GlobalAudioTrack | null;
  viewingTrack: GlobalAudioTrack | null;
  isPlaying: boolean;
  hasStartedSession: boolean;
  presentationMode: AudioPresentationMode;
  isMiniPlayerVisible: boolean;
  syncViewingTrack: (track: GlobalAudioTrack) => void;
  clearViewingTrack: (chapterId: string) => void;
  switchToViewingTrack: (autoPlay?: boolean) => void;
  reportPlaybackState: (playing: boolean, hasSession: boolean) => void;
  dismissAudioSession: () => void;
}

const GlobalAudioContext = createContext<GlobalAudioContextValue | null>(null);

export function GlobalAudioProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const [activeTrack, setActiveTrack] = useState<GlobalAudioTrack | null>(null);
  const [viewingTrack, setViewingTrack] = useState<GlobalAudioTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStartedSession, setHasStartedSession] = useState(false);

  const isPlayingRef = useRef(false);
  const hasStartedSessionRef = useRef(false);
  const viewingTrackRef = useRef<GlobalAudioTrack | null>(null);
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (switchTimerRef.current) {
        clearTimeout(switchTimerRef.current);
        switchTimerRef.current = null;
      }
    };
  }, []);

  const syncViewingTrack = useCallback((track: GlobalAudioTrack) => {
    viewingTrackRef.current = track;
    setViewingTrack(track);
    setActiveTrack((prev) =>
      resolveActiveTrackOnChapterVisit({
        activeTrack: prev,
        incoming: track,
        isPlaying: isPlayingRef.current,
        hasStartedSession: hasStartedSessionRef.current,
      })
    );
  }, []);

  const clearViewingTrack = useCallback((chapterId: string) => {
    if (viewingTrackRef.current?.chapterId === chapterId) {
      viewingTrackRef.current = null;
      setViewingTrack(null);
    }
    // Nếu người dùng rời chương mà chưa từng bấm Play -> thu dọn sạch activeTrack để không tốn tài nguyên
    setActiveTrack((prev) => {
      if (!prev) return null;
      if (prev.chapterId === chapterId && !isPlayingRef.current && !hasStartedSessionRef.current) {
        return null;
      }
      return prev;
    });
  }, []);

  const switchToViewingTrack = useCallback((autoPlay = true) => {
    const target = viewingTrackRef.current;
    if (!target) return;
    if (switchTimerRef.current) {
      clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }
    setActiveTrack(target);
    if (autoPlay) {
      hasStartedSessionRef.current = true;
      setHasStartedSession(true);
      switchTimerRef.current = setTimeout(() => {
        switchTimerRef.current = null;
        window.dispatchEvent(new Event("nebula-force-play"));
      }, 120);
    }
  }, []);

  const reportPlaybackState = useCallback((playing: boolean, hasSession: boolean) => {
    isPlayingRef.current = playing;
    setIsPlaying(playing);
    if (playing || hasSession) {
      hasStartedSessionRef.current = true;
      setHasStartedSession(true);
    } else {
      // [V34-B30] Cho phép hạ hasStartedSession khi phiên phát kết thúc/dừng hẳn để Mini Player không bám dính mãi!
      hasStartedSessionRef.current = false;
      setHasStartedSession(false);
    }
  }, []);

  const dismissAudioSession = useCallback(() => {
    if (switchTimerRef.current) {
      clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }
    isPlayingRef.current = false;
    hasStartedSessionRef.current = false;
    setIsPlaying(false);
    setHasStartedSession(false);
    // Nếu đang ở trong 1 trang chương tiểu thuyết, trả lại Full Dock chờ của chương đó; ngược lại ẩn hẳn
    setActiveTrack(viewingTrackRef.current ? { ...viewingTrackRef.current } : null);
  }, []);

  const presentationMode = useMemo(
    () =>
      resolveGlobalAudioPresentation({
        activeTrack,
        pathname,
        isPlaying,
        hasStartedSession,
      }),
    [activeTrack, pathname, isPlaying, hasStartedSession]
  );

  const value = useMemo<GlobalAudioContextValue>(
    () => ({
      activeTrack,
      viewingTrack,
      isPlaying,
      hasStartedSession,
      presentationMode,
      isMiniPlayerVisible: presentationMode === "mini",
      syncViewingTrack,
      clearViewingTrack,
      switchToViewingTrack,
      reportPlaybackState,
      dismissAudioSession,
    }),
    [
      activeTrack,
      viewingTrack,
      isPlaying,
      hasStartedSession,
      presentationMode,
      syncViewingTrack,
      clearViewingTrack,
      switchToViewingTrack,
      reportPlaybackState,
      dismissAudioSession,
    ]
  );

  return <GlobalAudioContext.Provider value={value}>{children}</GlobalAudioContext.Provider>;
}

export function useGlobalAudio(): GlobalAudioContextValue {
  const ctx = useContext(GlobalAudioContext);
  if (!ctx) {
    throw new Error("useGlobalAudio must be used within GlobalAudioProvider");
  }
  return ctx;
}
