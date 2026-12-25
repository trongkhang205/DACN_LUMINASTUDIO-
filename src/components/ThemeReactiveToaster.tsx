"use client";

import { useEffect, useState } from "react";
import { Toaster } from "sonner";

export function ThemeReactiveToaster() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const syncTheme = () => {
      const root = document.documentElement;
      const isDark =
        root.classList.contains("dark") ||
        root.getAttribute("data-theme") === "dark";
      setTheme(isDark ? "dark" : "light");
    };

    syncTheme();

    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const active = detail?.activeTheme || detail?.theme;
      if (active === "dark" || active === "light") {
        setTheme(active);
      } else {
        syncTheme();
      }
    };

    window.addEventListener("lumina-theme-change", onThemeChange);
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    return () => {
      window.removeEventListener("lumina-theme-change", onThemeChange);
      observer.disconnect();
    };
  }, []);

  return <Toaster position="top-center" richColors theme={theme} />;
}
