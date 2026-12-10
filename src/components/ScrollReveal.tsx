"use client";

import React, { useEffect, useRef, useState } from "react";

// ═══ [V18-GĐ2] ScrollReveal — Hiệu ứng hiện dần nhẹ nhàng khi cuộn trang (IntersectionObserver, 0 tốn CPU khi đứng yên) ═══
interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  yOffset?: number;
}

export function ScrollReveal({
  children,
  className = "",
  delayMs = 0,
  yOffset = 14,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -36px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`lumina-reveal ${visible ? "lumina-reveal-visible" : ""} ${className}`}
      style={{
        transitionDelay: visible && delayMs ? `${delayMs}ms` : "0ms",
        ["--lumina-reveal-y" as any]: `${yOffset}px`,
      }}
    >
      {children}
    </div>
  );
}
