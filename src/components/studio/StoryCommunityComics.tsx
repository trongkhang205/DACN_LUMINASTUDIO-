"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, Clapperboard, Heart, Users } from "lucide-react";

interface FanProject {
  id: string;
  title: string;
  coverUrl?: string | null;
  likesCount: number;
  user: { username: string };
  characters: Array<{ id: string; name: string; avatarUrl?: string | null }>;
  pages: Array<{ id: string; composedImageUrl?: string | null }>;
}

export function StoryCommunityComics({
  storyId,
  storyTitle,
  firstChapterId,
}: {
  storyId: string;
  storyTitle: string;
  firstChapterId?: string;
}) {
  const [projects, setProjects] = useState<FanProject[]>([]);

  useEffect(() => {
    fetch(`/api/studio/showcase?storyId=${encodeURIComponent(storyId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.projects)) {
          setProjects(d.projects);
        }
      })
      .catch(() => {});
  }, [storyId]);

  const studioHref = firstChapterId
    ? `/studio?mode=novel&storyId=${encodeURIComponent(storyId)}&chapterId=${encodeURIComponent(firstChapterId)}`
    : `/studio?mode=novel&storyId=${encodeURIComponent(storyId)}`;

  return (
    <section
      className="rounded-2xl border p-5 space-y-4"
      style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#E91E8C]" />
            Nhân Vật & Truyện Tranh Độc Giả Sáng Tạo
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
            Tự tạo hình mẫu nhân vật hoặc chuyển thể các cảnh cao trào của &ldquo;{storyTitle}&rdquo; thành truyện tranh bằng AI Studio.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={studioHref}
            style={{ color: "#ffffff" }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] !text-white shadow-sm"
          >
            <Clapperboard className="w-3.5 h-3.5" /> Hóa Truyện Tranh
          </Link>
          <Link
            href="/showcase"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
            style={{ borderColor: "var(--border-default)", color: "var(--text-main)" }}
          >
            <Users className="w-3.5 h-3.5 text-[#E91E8C]" /> Xem tất cả
          </Link>
        </div>
      </div>

      {projects.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {projects.slice(0, 3).map((proj) => {
            const thumb = proj.coverUrl || proj.pages[0]?.composedImageUrl || proj.characters[0]?.avatarUrl;
            return (
              <Link
                key={proj.id}
                href="/showcase"
                className="rounded-xl border overflow-hidden flex items-center gap-3 p-2.5 transition-colors hover:border-[#E91E8C]"
                style={{ borderColor: "var(--border-default)" }}
              >
                <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-900 shrink-0">
                  {thumb && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumb} alt={proj.title} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold truncate">{proj.title}</p>
                  <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                    bởi {proj.user.username} • {proj.characters.length} nhân vật
                  </p>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#E91E8C] mt-1">
                    <Heart className="w-3 h-3" /> {proj.likesCount}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
