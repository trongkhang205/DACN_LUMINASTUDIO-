"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Compass,
  FolderHeart,
  Paintbrush,
  Sparkles,
  User,
} from "lucide-react";

const HIDDEN_PREFIXES = [
  "/read/",
  "/studio",
  "/create",
  "/login",
  "/register",
  "/forgot-password",
  "/admin",
];

export function shouldHideMobileBottomNav(pathname: string): boolean {
  return HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function MobileBottomNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const checkDark = () => {
      if (typeof document === "undefined") return false;
      const root = document.documentElement;
      return (
        root.classList.contains("dark") ||
        root.getAttribute("data-theme") === "dark"
      );
    };

    queueMicrotask(() => setIsDark(checkDark()));
    const onTheme = () => setIsDark(checkDark());
    window.addEventListener("lumina-theme-change", onTheme);
    const obs = new MutationObserver(() => setIsDark(checkDark()));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => {
      window.removeEventListener("lumina-theme-change", onTheme);
      obs.disconnect();
    };
  }, []);

  if (shouldHideMobileBottomNav(pathname)) {
    return null;
  }

  const accountHref = session?.user ? "/settings" : "/login";
  const accountLabel = session?.user ? "Tài khoản" : "Đăng nhập";

  const items = [
    { label: "Khám phá", href: "/", icon: Compass, match: (p: string) => p === "/" },
    {
      label: "Sáng tạo",
      href: "/create",
      icon: Sparkles,
      highlight: true,
      match: (p: string) => p.startsWith("/create"),
    },
    {
      label: "Kho của tôi",
      href: "/my-works",
      icon: FolderHeart,
      match: (p: string) => p.startsWith("/my-works"),
    },
    {
      label: "Biên tập",
      href: "/studio",
      icon: Paintbrush,
      match: (p: string) => p.startsWith("/studio"),
    },
    {
      label: accountLabel,
      href: accountHref,
      icon: User,
      match: (p: string) => p.startsWith("/settings") || p.startsWith("/library"),
    },
  ];

  return (
    <>
      {/* Spacer so bottom content / footer is never covered by fixed mobile bar */}
      <div className="h-[74px] md:hidden" aria-hidden="true" />

      <nav
        aria-label="Điều hướng di động"
        className="md:hidden fixed bottom-0 inset-x-0 z-[900] border-t backdrop-blur-xl lumina-safe-bottom"
        style={{
          backgroundColor: isDark ? "rgba(11, 13, 23, 0.92)" : "rgba(255, 255, 255, 0.94)",
          borderColor: isDark ? "rgba(233, 30, 140, 0.22)" : "#FCE7F3",
          boxShadow: isDark
            ? "0 -8px 28px rgba(0, 0, 0, 0.45)"
            : "0 -6px 24px rgba(233, 30, 140, 0.08)",
        }}
      >
        <div className="grid grid-cols-5 items-center max-w-lg mx-auto px-1 pt-1.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.match(pathname);
            return (
              <Link
                key={item.href + item.label}
                href={item.href}
                prefetch={false}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl lumina-press transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
                style={{
                  color: active
                    ? "#E91E8C"
                    : item.highlight
                    ? "#E91E8C"
                    : isDark
                    ? "#94A3B8"
                    : "#6B2D50",
                }}
              >
                <span
                  className="w-8 h-7 rounded-xl flex items-center justify-center transition-colors duration-150"
                  style={{
                    backgroundColor: active
                      ? "rgba(233, 30, 140, 0.14)"
                      : item.highlight
                      ? "rgba(233, 30, 140, 0.09)"
                      : "transparent",
                  }}
                >
                  <Icon className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[10px] font-bold leading-none truncate max-w-[64px]">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
