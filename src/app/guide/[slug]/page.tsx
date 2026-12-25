import React from "react";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, AlertTriangle, PlayCircle, RotateCcw } from "lucide-react";
import {
  GUIDE_ARTICLES,
  getGuideArticleBySlug,
  isAllowedGuideRoute,
} from "@/lib/guide/catalog";

export function generateStaticParams() {
  return GUIDE_ARTICLES.map((article) => ({ slug: article.slug }));
}

export default async function GuideArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = getGuideArticleBySlug(slug);
  if (!article) notFound();

  const safeHref = isAllowedGuideRoute(article.actionHref) ? article.actionHref : "/guide";

  return (
    <main className="min-h-screen bg-[#FFF5F9] dark:bg-[#0B0D17] text-[#1A0A14] dark:text-slate-100 pt-24 pb-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/guide"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E91E8C] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại danh mục Lumina Guide</span>
          </Link>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Nhóm: {article.group} · Đã rà soát: {article.reviewedBuild}
          </span>
        </div>

        <article className="rounded-2xl border border-pink-200 dark:border-pink-500/20 bg-white dark:bg-[#111527] overflow-hidden shadow-sm">
          <div className="relative w-full aspect-[16/7] bg-[#0B0D17]">
            <Image
              src={article.screenshot}
              alt={article.screenshotAlt}
              fill
              unoptimized
              className="object-cover"
            />
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div>
              <h1 className="text-2xl font-extrabold">{article.title}</h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {article.goal}
              </p>
            </div>

            <section className="rounded-xl bg-[#FFF5F9] dark:bg-slate-900/70 border border-pink-100 dark:border-slate-800 p-4">
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#E91E8C] mb-2">
                Điều kiện chuẩn bị
              </h2>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                {article.prerequisites.map((pre, i) => (
                  <li key={i}>{pre}</li>
                ))}
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-extrabold">Các bước thao tác theo đúng nút trên giao diện</h2>
              <ol className="space-y-2.5">
                {article.steps.map((step, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 p-3 rounded-xl border border-pink-100 dark:border-slate-800 bg-white dark:bg-slate-900/40 text-sm"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#E91E8C] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 p-4 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div className="text-sm">
                <div className="font-bold text-emerald-800 dark:text-emerald-300">Kết quả mong đợi</div>
                <p className="text-slate-700 dark:text-slate-300 mt-0.5">{article.expected}</p>
              </div>
            </section>

            <section className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Cách xử lý khi gặp lỗi</span>
              </div>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                {article.recovery.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </section>

            <div className="pt-2 border-t border-pink-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{article.backAction}</span>
              </div>
              <Link
                href={safeHref}
                data-testid="guide-practice-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] text-white hover:opacity-95"
              >
                <PlayCircle className="w-4 h-4" />
                <span>{article.actionLabel}</span>
              </Link>
            </div>
          </div>
        </article>
      </div>
    </main>
  );
}
