"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Image as ImageIcon, Star } from "lucide-react";

export interface ChatStoryCard {
  id: string;
  title: string;
  author: string;
  category: string;
  type: number;
  coverImage: string | null;
  rating: number;
  chaptersCount: number;
  href: string;
}

export interface ChatQuickAction {
  label: string;
  href: string;
}

interface StoryRecCardsProps {
  recommendations?: ChatStoryCard[];
  quickActions?: ChatQuickAction[];
  onNavigate?: () => void;
}

export function StoryRecCards({
  recommendations,
  quickActions,
  onNavigate,
}: StoryRecCardsProps) {
  const hasRecs = Array.isArray(recommendations) && recommendations.length > 0;
  const hasActions = Array.isArray(quickActions) && quickActions.length > 0;

  if (!hasRecs && !hasActions) return null;

  return (
    <div className="mt-2.5 space-y-2">
      {hasRecs && (
        <div className="space-y-2">
          {recommendations!.map((story) => (
            <Link
              key={story.id}
              href={story.href}
              prefetch={false}
              onClick={onNavigate}
              className="group flex items-center gap-3 p-2.5 rounded-2xl border transition-colors duration-150 hover:border-[#E91E8C] lumina-press"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
              }}
            >
              <div
                className="w-11 h-14 rounded-xl overflow-hidden shrink-0 border flex items-center justify-center"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-default)",
                }}
              >
                {story.coverImage ? (
                  <img
                    src={story.coverImage}
                    alt={story.title}
                    className="w-full h-full object-cover"
                  />
                ) : story.type === 1 ? (
                  <ImageIcon className="w-4 h-4 text-[#E91E8C]" />
                ) : (
                  <BookOpen className="w-4 h-4 text-[#E91E8C]" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <p
                  className="text-xs font-extrabold leading-snug truncate group-hover:text-[#E91E8C] transition-colors"
                  style={{ color: "var(--text-main)" }}
                >
                  {story.title}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  <span className="px-1.5 py-0.5 rounded-md bg-[#E91E8C]/12 text-[#E91E8C]">
                    {story.type === 1 ? "Truyện tranh" : "Tiểu thuyết"}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>{story.category}</span>
                </div>
                <div
                  className="flex items-center gap-2 text-[10px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span className="inline-flex items-center gap-0.5 text-amber-500 font-bold">
                    <Star className="w-3 h-3 fill-current" />
                    {story.rating.toFixed(1)}
                  </span>
                  <span>&middot;</span>
                  <span>{story.chaptersCount} chương</span>
                </div>
              </div>

              <span className="w-8 h-8 rounded-xl bg-[#E91E8C]/10 text-[#E91E8C] group-hover:bg-[#E91E8C] group-hover:text-white flex items-center justify-center shrink-0 transition-colors duration-150">
                <ArrowUpRight className="w-4 h-4" />
              </span>
            </Link>
          ))}
        </div>
      )}

      {hasActions && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {quickActions!.map((act) => (
            <Link
              key={act.href + act.label}
              href={act.href}
              prefetch={false}
              onClick={onNavigate}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-[11px] font-bold text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white transition-colors duration-150"
              style={{
                backgroundColor: "rgba(233, 30, 140, 0.08)",
                borderColor: "rgba(233, 30, 140, 0.25)",
              }}
            >
              <span>{act.label}</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
