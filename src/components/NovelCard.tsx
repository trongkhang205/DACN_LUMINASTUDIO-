"use client";

import React from "react";
import { Novel } from "@/models/types";
import { Star } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { resolveStoryDisplayTitle, useTitleDisplayMode } from "@/lib/title-display-prefs";

interface NovelCardProps {
  novel: Novel;
}

// ═══ [V18-GĐ2] React.memo + CSS 60 FPS Sakura Hover (giảm chi phí Framer Motion trên 18+ thẻ cùng lúc) ═══
export const NovelCard = React.memo(function NovelCard({ novel }: NovelCardProps) {
  const isCompleted = novel.status === "Hoàn thành" || novel.status === "completed";
  const [titleMode] = useTitleDisplayMode();
  const [failedCover, setFailedCover] = React.useState<string>();
  const { primary: displayTitle, secondary: secondaryTitle } = resolveStoryDisplayTitle(
    novel.title,
    novel.originalTitle,
    titleMode,
    false
  );

  return (
    <Link href={`/novel/${novel.id}`} prefetch={false} className="group relative block">
      <div className="relative transition-transform duration-300 ease-out will-change-transform group-hover:-translate-y-1.5">
        {/* Cover image container */}
        <div className="relative aspect-[10/15] rounded-2xl overflow-hidden bg-[#FDF2F8] dark:bg-[#161B30] border border-pink-100 dark:border-pink-500/20 transition-all duration-300 group-hover:border-pink-300 dark:group-hover:border-pink-400/50 group-hover:shadow-[0_16px_42px_rgba(233,30,140,0.16)]">
          <Image
            src={
              failedCover === novel.coverImage ? "/placeholder-cover.jpg" :
              novel.coverImage?.startsWith("http")
                ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}`
                : novel.coverImage || "/placeholder-cover.jpg"
            }
            alt={novel.title}
            onError={novel.coverImage && novel.coverImage !== failedCover
              ? () => setFailedCover(novel.coverImage || undefined)
              : undefined}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 200px"
            className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
            loading="lazy"
          />

          {/* Rating Badge */}
          <div className="absolute top-2.5 left-2.5 z-10">
            <div className="px-2 py-1 bg-white/90 dark:bg-[#0B0D17]/85 backdrop-blur-sm rounded-lg border border-pink-100 dark:border-pink-500/30 flex items-center gap-1 shadow-sm">
              <Star size={10} className="text-yellow-500 fill-yellow-500" />
              <span className="text-[10px] font-black text-[#1A0A14] dark:text-white">
                {novel.rating}
              </span>
            </div>
          </div>

          {/* Status Badge */}
          <div className="absolute top-2.5 right-2.5 z-10">
            {isCompleted ? (
              <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/85 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35 rounded-full text-[8px] font-black uppercase tracking-wide">
                Hoàn thành
              </span>
            ) : (
              <span className="px-2 py-0.5 bg-[#FDF2F8] dark:bg-[#1E1022]/90 text-[#E91E8C] dark:text-pink-300 border border-pink-200 dark:border-pink-500/35 rounded-full text-[8px] font-black uppercase tracking-wide">
                Đang ra
              </span>
            )}
          </div>

          {/* Hover Overlay dịu mắt */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#E91E8C]/18 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
        </div>

        {/* Text info */}
        <div className="mt-3 space-y-1 px-0.5">
          <h3
            title={secondaryTitle ? `${displayTitle} (${secondaryTitle})` : displayTitle}
            className="text-xs font-black text-[#1A0A14] dark:text-slate-100 uppercase truncate group-hover:text-[#E91E8C] transition-colors leading-tight"
          >
            {displayTitle}
          </h3>
          {secondaryTitle && (
            <p className="text-[10px] font-semibold text-[#6B2D50]/85 dark:text-slate-400 truncate leading-tight">
              {secondaryTitle}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9px] font-bold text-[#6B2D50] dark:text-slate-400 truncate max-w-[65%]">
              {novel.author}
            </span>
            <span className="text-[8px] font-black text-[#E91E8C] dark:text-pink-300 bg-[#FDF2F8] dark:bg-pink-500/15 px-2 py-0.5 rounded-full shrink-0">
              {novel.chapters} chương
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
});
