"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSession } from "next-auth/react";
import { BookOpen, Search, ArrowRight, ShieldAlert, CheckCircle2, RotateCcw } from "lucide-react";
import {
  GUIDE_GROUPS,
  GuideRole,
  canRoleAccessGuideArticle,
  isAllowedGuideRoute,
  searchGuideArticles,
} from "@/lib/guide/catalog";
import { GuideAssistant } from "@/components/guide/GuideAssistant";

function resolveUserGuideRole(session: ReturnType<typeof useSession>["data"]): GuideRole {
  if (!session?.user) return "guest";
  const rawRole = (session.user as { role?: number | string }).role;
  if (typeof rawRole === "number" && rawRole >= 1) return "admin";
  if (rawRole === "admin" || rawRole === "ADMIN") return "admin";
  return "author";
}

export function GuideCenterView() {
  const { data: session } = useSession();
  const [query, setQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string>("all");

  const userRole = resolveUserGuideRole(session);

  const { matches, suggestions } = useMemo(
    () => searchGuideArticles(query, selectedGroup),
    [query, selectedGroup]
  );

  return (
    <main className="min-h-screen bg-[#FFF5F9] dark:bg-[#0B0D17] text-[#1A0A14] dark:text-slate-100 pt-24 pb-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <section className="rounded-2xl border border-pink-200 dark:border-pink-500/20 bg-white dark:bg-[#111527] p-6 sm:p-8 shadow-sm">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-pink-50 dark:bg-pink-500/15 text-[#E91E8C] mb-3">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Trung tâm Lumina Guide · Hoạt động cả khi AI tắt</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Hướng dẫn sử dụng LuminaNovel &amp; Creative Studio
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
            Tìm nhanh theo tiếng Việt có dấu hoặc không dấu (ví dụ: &ldquo;chap&rdquo;, &ldquo;chương&rdquo;, &ldquo;panel&rdquo;, &ldquo;vẽ tiếp&rdquo;, &ldquo;sửa thoại&rdquo;, &ldquo;GPU bận&rdquo;).
          </p>

          <div className="mt-5 relative max-w-2xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="guide-search-input"
              placeholder="Tìm hướng dẫn... (ví dụ: nối trang, khóa nhân vật, sửa bóng thoại)"
              aria-label="Tìm bài hướng dẫn Lumina Guide"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-pink-200 dark:border-slate-700 bg-[#FFF5F9]/60 dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#E91E8C]"
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Lọc theo nhóm chủ đề">
            <button
              type="button"
              role="tab"
              aria-selected={selectedGroup === "all"}
              onClick={() => setSelectedGroup("all")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors motion-reduce:transition-none cursor-pointer ${
                selectedGroup === "all"
                  ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                  : "bg-white dark:bg-slate-900 border-pink-200 dark:border-slate-700 text-[#6B2D50] dark:text-slate-300"
              }`}
            >
              Tất cả ({GUIDE_GROUPS.length} nhóm)
            </button>
            {GUIDE_GROUPS.map((grp) => (
              <button
                key={grp}
                type="button"
                role="tab"
                aria-selected={selectedGroup === grp}
                onClick={() => setSelectedGroup(grp)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors motion-reduce:transition-none cursor-pointer ${
                  selectedGroup === grp
                    ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                    : "bg-white dark:bg-slate-900 border-pink-200 dark:border-slate-700 text-[#6B2D50] dark:text-slate-300"
                }`}
              >
                {grp}
              </button>
            ))}
          </div>
        </section>

        <GuideAssistant userRole={userRole} />

        {matches.length > 0 ? (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-5" data-testid="guide-article-grid">
            {matches.map((article) => {
              const allowed = isAllowedGuideRoute(article.actionHref);
              const hasRole = canRoleAccessGuideArticle(userRole, article);
              return (
                <article
                  key={article.slug}
                  data-testid={`guide-card-${article.slug}`}
                  className="rounded-2xl border border-pink-200 dark:border-slate-800 bg-white dark:bg-[#111527] overflow-hidden flex flex-col justify-between shadow-sm"
                >
                  <div>
                    <div className="relative w-full aspect-[16/7] bg-[#0B0D17]">
                      <Image
                        src={article.screenshot}
                        alt={article.screenshotAlt}
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    </div>
                    <div className="p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#E91E8C]">
                          {article.group}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {article.steps.length} bước
                        </span>
                      </div>
                      <h2 className="text-base font-extrabold leading-snug">
                        <Link href={`/guide/${article.slug}`} className="hover:text-[#E91E8C]">
                          {article.title}
                        </Link>
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {article.goal}
                      </p>
                      <div className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 pt-1">
                        <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{article.expected}</span>
                      </div>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-pink-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/guide/${article.slug}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#E91E8C] hover:underline"
                    >
                      <span>Xem chi tiết</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>

                    {allowed && hasRole ? (
                      <Link
                        href={article.actionHref}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#E91E8C] text-white hover:opacity-95"
                      >
                        <span>{article.actionLabel}</span>
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Cần đăng nhập tác giả để thực hành</span>
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        ) : (
          <section
            data-testid="guide-empty-fallback"
            className="rounded-2xl border border-pink-200 dark:border-slate-800 bg-white dark:bg-[#111527] p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold">
                  Không tìm thấy bài khớp với &ldquo;{query}&rdquo;
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Bạn có thể thử một trong các chủ đề nền tảng gần nhất dưới đây hoặc quay về toàn bộ danh mục.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSelectedGroup("all");
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-pink-200 dark:border-slate-700 text-[#E91E8C] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Về toàn bộ danh mục</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {suggestions.map((item) => (
                <Link
                  key={item.slug}
                  href={`/guide/${item.slug}`}
                  className="p-4 rounded-xl border border-pink-100 dark:border-slate-800 hover:border-[#E91E8C] transition-colors"
                >
                  <span className="text-[11px] font-bold text-[#E91E8C]">{item.group}</span>
                  <div className="text-sm font-bold mt-0.5">{item.title}</div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
