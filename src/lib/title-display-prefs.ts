"use client";

import { useEffect, useState } from "react";

// ═══ [V18-Title] Cài đặt chế độ hiển thị tên truyện (Tiếng Việt / Song ngữ / Tên gốc) đồng bộ tức thì 0ms ═══
export type TitleDisplayMode = "vi" | "bilingual" | "original";

const STORAGE_KEY = "lumina_title_display_mode";
const CHANGE_EVENT = "lumina-title-mode-change";
let hasHydratedFromServer = false;

export const TITLE_DISPLAY_OPTIONS: Array<{ id: TitleDisplayMode; label: string; shortLabel: string }> = [
  { id: "vi", label: "Tiếng Việt", shortLabel: "Việt" },
  { id: "bilingual", label: "Song ngữ", shortLabel: "Song ngữ" },
  { id: "original", label: "Tên gốc", shortLabel: "Gốc" },
];

export function readTitleDisplayMode(): TitleDisplayMode {
  if (typeof window === "undefined") return "vi";
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "vi" || raw === "bilingual" || raw === "original") return raw;
  } catch {}
  return "vi";
}

export function setGlobalTitleDisplayMode(mode: TitleDisplayMode, syncRemote = true): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {}
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: mode }));
  // [V19-Sync] Đồng bộ ngầm lên SQL Server cho tài khoản đã đăng nhập (im lặng nếu là khách 401)
  if (syncRemote) {
    fetch("/api/user/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titleDisplayMode: mode }),
    }).catch(() => {});
  }
}

export function resolveStoryDisplayTitle(
  title: string,
  originalTitle?: string | null,
  mode: TitleDisplayMode = "vi",
  alwaysShowSecondary: boolean = false
): { primary: string; secondary: string | null } {
  const viTitle = (title || "").trim();
  const origTitle = (originalTitle || "").trim();
  const hasDistinctOrig = Boolean(origTitle && origTitle.toLowerCase() !== viTitle.toLowerCase());

  if (!hasDistinctOrig || !viTitle) {
    return { primary: viTitle || origTitle, secondary: null };
  }

  if (mode === "original") {
    return {
      primary: origTitle,
      secondary: alwaysShowSecondary ? viTitle : null,
    };
  }
  if (mode === "bilingual") {
    return {
      primary: viTitle,
      secondary: origTitle,
    };
  }
  // mode === "vi"
  return {
    primary: viTitle,
    secondary: alwaysShowSecondary ? origTitle : null,
  };
}

export function useTitleDisplayMode(): [TitleDisplayMode, (next: TitleDisplayMode) => void] {
  const [mode, setMode] = useState<TitleDisplayMode>("vi");

  useEffect(() => {
    setMode(readTitleDisplayMode());
    // [V19-Sync] Chỉ gọi /api/user/settings khi đã có phiên đăng nhập (tránh lỗi 401 Console cho khách vãng lai)
    if (!hasHydratedFromServer) {
      hasHydratedFromServer = true;
      fetch("/api/auth/session")
        .then((s) => (s.ok ? s.json() : null))
        .then((sess) => {
          if (!sess?.user) return null;
          return fetch("/api/user/settings").then((r) => (r.ok ? r.json() : null));
        })
        .then((data) => {
          const remote = data?.settings?.titleDisplayMode;
          if (remote === "vi" || remote === "bilingual" || remote === "original") {
            const local = readTitleDisplayMode();
            if (remote !== local) {
              setGlobalTitleDisplayMode(remote, false);
            }
          }
        })
        .catch(() => {});
    }
    const onCustom = (e: Event) => {
      const next = (e as CustomEvent).detail;
      if (next === "vi" || next === "bilingual" || next === "original") {
        setMode(next);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setMode(readTitleDisplayMode());
      }
    };
    window.addEventListener(CHANGE_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = (next: TitleDisplayMode) => {
    setMode(next);
    setGlobalTitleDisplayMode(next);
  };

  return [mode, update];
}
