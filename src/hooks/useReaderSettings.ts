"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_READER_PREFS,
  loadReaderPrefs,
  saveReaderPrefs,
  type ReaderBgId,
  type ReaderFontId,
  type ReaderPrefs,
} from "@/components/ReaderSettingsPopover";

// ═══ [V19-Sync] Hook quản lý ReaderPrefs: tức thì qua localStorage + đồng bộ nền lên SQL Server (/api/user/settings) ═══

const VALID_BG_IDS = new Set<ReaderBgId>(["system", "cream", "white", "sage", "slate", "oled"]);
const VALID_FONT_IDS = new Set<ReaderFontId>(["serif", "sans", "clean", "mono"]);

export function useReaderSettings(isAuthenticated: boolean) {
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(DEFAULT_READER_PREFS);
  const syncTimerRef = useRef<number | null>(null);
  const hasHydratedRemoteRef = useRef(false);

  // 1) Đọc tức thì 0ms từ localStorage khi mount
  useEffect(() => {
    setReaderPrefs(loadReaderPrefs());
  }, []);

  // 2) Đồng bộ 1 lần từ SQL Server khi đã đăng nhập
  useEffect(() => {
    if (!isAuthenticated || hasHydratedRemoteRef.current) return;
    hasHydratedRemoteRef.current = true;
    fetch("/api/user/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const s = data?.settings;
        if (!s || typeof s !== "object") return;
        setReaderPrefs((prev) => {
          const merged: ReaderPrefs = {
            ...prev,
            fontSize: typeof s.fontSize === "number" && s.fontSize >= 14 && s.fontSize <= 30 ? s.fontSize : prev.fontSize,
            lineHeight:
              typeof s.lineHeight === "number" && s.lineHeight >= 1.4 && s.lineHeight <= 2.8
                ? s.lineHeight
                : prev.lineHeight,
            bgTheme: VALID_BG_IDS.has(s.readerTheme) ? s.readerTheme : prev.bgTheme,
            fontFamily: VALID_FONT_IDS.has(s.fontFamily) ? s.fontFamily : prev.fontFamily,
          };
          saveReaderPrefs(merged);
          return merged;
        });
      })
      .catch(() => {});
  }, [isAuthenticated]);

  const updateReaderPrefs = useCallback(
    (next: ReaderPrefs) => {
      setReaderPrefs(next);
      saveReaderPrefs(next);

      if (!isAuthenticated) return;
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        fetch("/api/user/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fontSize: next.fontSize,
            lineHeight: next.lineHeight,
            fontFamily: next.fontFamily,
            readerTheme: next.bgTheme,
          }),
        }).catch(() => {});
      }, 450);
    },
    [isAuthenticated]
  );

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  return { readerPrefs, updateReaderPrefs };
}
