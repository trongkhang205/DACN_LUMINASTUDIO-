"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Headphones,
  Languages,
  Moon,
  Sparkles,
  Sun,
} from "lucide-react";
import { motion } from "framer-motion";

interface AuthShellProps {
  badge?: string;
  headline: string;
  subtitle: string;
  children: React.ReactNode;
}

const LUMINA_HIGHLIGHTS = [
  {
    icon: Languages,
    title: "Dịch truyện & văn bản 11 ngôn ngữ",
    desc: "Tự động xóa chữ giữ nền ảnh bằng AI và dịch ngữ cảnh tự nhiên.",
  },
  {
    icon: Headphones,
    title: "Nghe sách nói AI đồng bộ từng từ",
    desc: "6 giọng đọc tiếng Việt 24kHz tự nhiên cùng chế độ cảm xúc thông minh.",
  },
  {
    icon: BookOpen,
    title: "Tủ sách cá nhân đồng bộ mọi thiết bị",
    desc: "Lưu lịch sử đọc, đánh dấu chương yêu thích và tiếp tục mượt trên điện thoại.",
  },
];

export function AuthShell({ badge = "Lumina Studio", headline, subtitle, children }: AuthShellProps) {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const readTheme = (): "light" | "dark" => {
      if (typeof document === "undefined") return "light";
      const root = document.documentElement;
      if (root.classList.contains("dark") || root.getAttribute("data-theme") === "dark") {
        return "dark";
      }
      const saved = localStorage.getItem("lumina_theme") || localStorage.getItem("theme");
      return saved === "dark" ? "dark" : "light";
    };

    queueMicrotask(() => setTheme(readTheme()));

    const onChange = () => setTheme(readTheme());
    window.addEventListener("lumina-theme-change", onChange);
    return () => window.removeEventListener("lumina-theme-change", onChange);
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("lumina_theme", next);
    localStorage.setItem("theme", next);
    document.documentElement.setAttribute("data-theme", next);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(next);
    document.documentElement.style.colorScheme = next;
    window.dispatchEvent(
      new CustomEvent("lumina-theme-change", { detail: { theme: next, activeTheme: next } })
    );
  };

  const isDark = theme === "dark";

  return (
    <div
      className="min-h-screen w-full relative flex flex-col justify-between px-4 py-5 sm:px-6 sm:py-8 lg:px-10"
      style={{
        backgroundColor: isDark ? "#0B0D17" : "#FFF8FB",
        color: isDark ? "#F8FAFC" : "#1A0A14",
      }}
    >
      {/* Subtle non-interactive ambient glow */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
        <div
          className="absolute -top-32 -left-24 w-80 h-80 rounded-full blur-3xl"
          style={{
            backgroundColor: isDark ? "rgba(233, 30, 140, 0.10)" : "rgba(244, 114, 182, 0.16)",
          }}
        />
        <div
          className="absolute -bottom-32 -right-24 w-96 h-96 rounded-full blur-3xl"
          style={{
            backgroundColor: isDark ? "rgba(99, 102, 241, 0.08)" : "rgba(251, 207, 232, 0.28)",
          }}
        />
      </div>

      {/* Dedicated top bar — always clear of form buttons */}
      <header className="relative z-10 w-full max-w-5xl mx-auto flex items-center justify-between gap-3 mb-5 sm:mb-7">
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border lumina-press transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
          style={{
            backgroundColor: isDark ? "rgba(18, 22, 39, 0.9)" : "#FFFFFF",
            borderColor: isDark ? "rgba(233, 30, 140, 0.22)" : "#FBCFE8",
            color: isDark ? "#F8FAFC" : "#1A0A14",
          }}
        >
          <ArrowLeft className="w-4 h-4 text-[#E91E8C]" />
          <span>Về trang chủ</span>
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border lumina-press transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
          style={{
            backgroundColor: isDark ? "rgba(18, 22, 39, 0.9)" : "#FFFFFF",
            borderColor: isDark ? "rgba(233, 30, 140, 0.22)" : "#FBCFE8",
            color: isDark ? "#F8FAFC" : "#1A0A14",
          }}
        >
          {isDark ? (
            <>
              <Sun className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Giao diện sáng</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-[#E91E8C]" />
              <span className="hidden sm:inline">Giao diện tối</span>
            </>
          )}
        </button>
      </header>

      {/* Main Card */}
      <main className="relative z-10 w-full max-w-5xl mx-auto my-auto">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="w-full grid grid-cols-1 lg:grid-cols-12 rounded-3xl border overflow-hidden"
          style={{
            backgroundColor: isDark ? "#121627" : "#FFFFFF",
            borderColor: isDark ? "rgba(233, 30, 140, 0.18)" : "#FCE7F3",
            boxShadow: isDark
              ? "0 20px 50px rgba(0, 0, 0, 0.45)"
              : "0 20px 50px rgba(233, 30, 140, 0.08)",
          }}
        >
          {/* Left Editorial Showcase (Desktop only) */}
          <aside
            className="hidden lg:flex lg:col-span-5 flex-col justify-between p-10 border-r"
            style={{
              backgroundColor: isDark ? "#151A2F" : "#FFF5F9",
              borderColor: isDark ? "rgba(233, 30, 140, 0.16)" : "#FCE7F3",
            }}
          >
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2.5">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center border"
                  style={{
                    backgroundColor: isDark ? "rgba(233, 30, 140, 0.14)" : "#FFFFFF",
                    borderColor: isDark ? "rgba(233, 30, 140, 0.3)" : "#FBCFE8",
                  }}
                >
                  <Sparkles className="w-5 h-5 text-[#E91E8C]" />
                </div>
                <div>
                  <p className="text-base font-extrabold tracking-tight leading-none">
                    Lumina<span className="text-[#E91E8C]">Studio</span>
                  </p>
                  <p
                    className="text-[11px] font-medium mt-0.5"
                    style={{ color: isDark ? "#B68AA4" : "#9D5E7B" }}
                  >
                    {badge}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <h1 className="text-3xl font-extrabold tracking-tight leading-snug">
                  {headline}
                </h1>
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: isDark ? "#CBD5E1" : "#6B2D50" }}
                >
                  {subtitle}
                </p>
              </div>
            </div>

            <div className="space-y-3.5 my-8">
              {LUMINA_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3.5 p-3.5 rounded-2xl border"
                    style={{
                      backgroundColor: isDark ? "rgba(18, 22, 39, 0.72)" : "#FFFFFF",
                      borderColor: isDark ? "rgba(233, 30, 140, 0.14)" : "#FCE7F3",
                    }}
                  >
                    <div
                      className="w-9 h-9 rounded-xl shrink-0 flex items-center justify-center"
                      style={{
                        backgroundColor: isDark ? "rgba(233, 30, 140, 0.14)" : "#FDF2F8",
                      }}
                    >
                      <Icon className="w-4 h-4 text-[#E91E8C]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-snug">{item.title}</p>
                      <p
                        className="text-xs leading-relaxed mt-0.5"
                        style={{ color: isDark ? "#94A3B8" : "#6B2D50" }}
                      >
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <p
              className="text-xs"
              style={{ color: isDark ? "#94A3B8" : "#9D5E7B" }}
            >
              Bảo mật phiên đăng nhập mã hóa chuẩn JWT & OAuth 2.0.
            </p>
          </aside>

          {/* Right Form Container */}
          <section className="lg:col-span-7 p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
            {/* Compact brand mark on Mobile */}
            <div className="flex lg:hidden items-center gap-2.5 mb-6">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center border"
                style={{
                  backgroundColor: isDark ? "rgba(233, 30, 140, 0.14)" : "#FDF2F8",
                  borderColor: isDark ? "rgba(233, 30, 140, 0.3)" : "#FBCFE8",
                }}
              >
                <Sparkles className="w-4 h-4 text-[#E91E8C]" />
              </div>
              <span className="text-base font-extrabold tracking-tight">
                Lumina<span className="text-[#E91E8C]">Studio</span>
              </span>
            </div>

            {children}
          </section>
        </motion.div>
      </main>

      <footer
        className="relative z-10 w-full max-w-5xl mx-auto text-center text-xs mt-6"
        style={{ color: isDark ? "#94A3B8" : "#9D5E7B" }}
      >
        Lumina Studio &middot; Nền tảng đọc truyện & dịch thuật AI đa phương thức
      </footer>
    </div>
  );
}
