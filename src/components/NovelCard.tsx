"use client";

import { Novel } from "@/models/types";
import { Star } from "lucide-react";
import Link from "next/link";
import { motion } from "framer-motion";
import Image from "next/image";

interface NovelCardProps {
  novel: Novel;
}

export function NovelCard({ novel }: NovelCardProps) {
  const isCompleted = novel.status === 'Hoàn thành' || novel.status === 'completed';

  return (
    <Link href={`/novel/${novel.id}`} prefetch={false} className="group relative block">
      <motion.div
        whileHover={{ y: -6 }}
        transition={{ type: "spring", stiffness: 300, damping: 20 }}
        className="relative"
      >
        {/* Cover image container */}
        <div className="relative aspect-[10/15] rounded-2xl overflow-hidden bg-[#FDF2F8] border border-pink-100 transition-all duration-300 group-hover:border-pink-300 group-hover:shadow-[0_20px_50px_rgba(233,30,140,0.18)]">
          <Image
            src={
              novel.coverImage?.startsWith('http')
                ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}`
                : (novel.coverImage || "/placeholder-cover.jpg")
            }
            alt={novel.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 200px"
            className="object-cover transition-transform duration-700 group-hover:scale-105"
            loading="lazy"
          />

          {/* Rating Badge */}
          <div className="absolute top-2.5 left-2.5 z-10">
            <div className="px-2 py-1 bg-white/90 backdrop-blur-sm rounded-lg border border-pink-100 flex items-center gap-1 shadow-sm">
              <Star size={10} className="text-yellow-500 fill-yellow-500" />
              <span className="text-[10px] font-black text-[#1A0A14]">
                {novel.rating}
              </span>
            </div>
          </div>

          {/* Status Badge */}
          <div className="absolute top-2.5 right-2.5 z-10">
            {isCompleted ? (
              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-full text-[8px] font-black uppercase tracking-wide">
                Hoàn thành
              </span>
            ) : (
              <span className="px-2 py-0.5 bg-[#FDF2F8] text-[#E91E8C] border border-pink-200 rounded-full text-[8px] font-black uppercase tracking-wide">
                Đang ra
              </span>
            )}
          </div>

          {/* Hover Overlay với info */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#E91E8C]/20 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
        </div>

        {/* Text info */}
        <div className="mt-3 space-y-1 px-0.5">
          <h3 className="text-xs font-black text-[#1A0A14] uppercase truncate group-hover:text-[#E91E8C] transition-colors leading-tight">
            {novel.title}
          </h3>
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-bold text-[#9D5E7B] truncate max-w-[70%]">
              {novel.author}
            </span>
            <span className="text-[8px] font-black text-[#E91E8C] bg-[#FDF2F8] px-2 py-0.5 rounded-full">
              {novel.chapters} chương
            </span>
          </div>
        </div>
      </motion.div>
    </Link>
  );
}
