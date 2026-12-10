"use client";

import { useEffect, useRef } from "react";

// ═══ [V19-Modular] Hook quản lý Screen Wake Lock (giữ sáng màn hình khi đang phát Audio) ═══
export function useWakeLock(enabled: boolean) {
  const wakeLockRef = useRef<any>(null);

  useEffect(() => {
    let active = true;

    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {}
        wakeLockRef.current = null;
      }
    };

    const acquireWakeLock = async () => {
      if (!active || !enabled) return;
      if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
      if (document.visibilityState !== "visible") return;
      try {
        wakeLockRef.current = await (navigator as any).wakeLock.request("screen");
      } catch {}
    };

    if (enabled) {
      void acquireWakeLock();
    } else {
      void releaseWakeLock();
    }

    const onVis = () => {
      if (document.visibilityState === "visible" && enabled) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVis);
      void releaseWakeLock();
    };
  }, [enabled]);
}
