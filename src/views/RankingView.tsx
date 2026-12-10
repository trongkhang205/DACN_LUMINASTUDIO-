"use client";

import { useState, useMemo } from 'react';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelCard } from '@/components/NovelCard';
import { Trophy, TrendingUp, Star, Heart, Shield, Crown } from 'lucide-react';
import { Novel } from '@/models/types';
import Link from 'next/link';
import { motion } from 'framer-motion';

interface RankingViewProps {
  viewRankings: Novel[];
  ratingRankings: Novel[];
  bookmarkRankings: Novel[];
  likeRankings: Novel[];
}

export function RankingView({ viewRankings, ratingRankings, bookmarkRankings, likeRankings }: RankingViewProps) {
  const [activeTab, setActiveTab] = useState<'views' | 'rating' | 'bookmarks' | 'likes'>('views');
  const [activeMode, setActiveMode] = useState<0 | 1>(0);

  const currentData = useMemo(() => {
    let list: Novel[] = [];
    if (activeTab === 'views')     list = viewRankings;
    else if (activeTab === 'rating')    list = ratingRankings;
    else if (activeTab === 'bookmarks') list = bookmarkRankings;
    else if (activeTab === 'likes')     list = likeRankings;
    return list.filter(n => n.type === activeMode);
  }, [activeTab, activeMode, viewRankings, ratingRankings, bookmarkRankings, likeRankings]);

  const top3   = currentData.slice(0, 3);
  const others = currentData.slice(3);

  const tabConfigs = [
    { id: 'views',     label: 'Lượt xem',  icon: TrendingUp, color: 'text-[#E91E8C]' },
    { id: 'rating',    label: 'Đánh giá',  icon: Star,        color: 'text-yellow-500' },
    { id: 'bookmarks', label: 'Thư viện',  icon: Shield,      color: 'text-emerald-500' },
    { id: 'likes',     label: 'Yêu thích', icon: Heart,       color: 'text-rose-500'   },
  ];

  return (
    <div className="min-h-screen flex flex-col text-[#1A0A14] relative" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Background decoration */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] bg-[#E91E8C]/4 blur-[120px] rounded-full animate-pulse-slow" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] bg-[#F472B6]/4 blur-[120px] rounded-full animate-pulse-slow" />
      </div>

      <Header />

      <main className="flex-1 pt-32 pb-20 relative z-10">
        <div className="max-w-7xl mx-auto px-6 lg:px-10">

          {/* Page Header */}
          <div className="text-center mb-20 space-y-6">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="inline-flex items-center gap-3 px-6 py-2.5 bg-[#FDF2F8] border border-pink-200 rounded-full shadow-sm"
            >
              <Trophy className="w-5 h-5 text-[#E91E8C]" />
              <span className="text-[10px] font-black uppercase tracking-[0.4em] text-[#9D5E7B] italic">Bảng Xếp Hạng</span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-5xl md:text-7xl font-black text-[#1A0A14] italic tracking-tight uppercase leading-none"
            >
              Hall of <span className="text-gradient-nebula">Fame</span>
            </motion.h1>
            <p className="text-[#9D5E7B] text-[11px] font-black uppercase tracking-[0.8em] max-w-md mx-auto">
              Những tác phẩm được yêu thích nhất
            </p>

            {/* Mode Toggle */}
            <div className="flex justify-center pt-4">
              <div className="inline-flex bg-[#FDF2F8] p-1.5 rounded-2xl border border-pink-200">
                <button
                  onClick={() => setActiveMode(0)}
                  className={`px-8 py-2.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all ${
                    activeMode === 0 ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)]' : 'text-[#9D5E7B] hover:text-[#6B2D50]'
                  }`}
                >Light Novel</button>
                <button
                  onClick={() => setActiveMode(1)}
                  className={`px-8 py-2.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all ${
                    activeMode === 1 ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)]' : 'text-[#9D5E7B] hover:text-[#6B2D50]'
                  }`}
                >Manga Series</button>
              </div>
            </div>
          </div>

          {/* Tab Selector */}
          <div className="flex justify-center mb-16 sm:mb-20 px-1">
            <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto max-w-full p-1.5 sm:p-2 bg-white rounded-3xl border border-pink-200 shadow-[0_4px_24px_rgba(233,30,140,0.08)] gap-1">
              {tabConfigs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center justify-center gap-2 sm:gap-3 px-3 sm:px-7 py-2.5 sm:py-4 rounded-2xl text-[10px] sm:text-[11px] font-black uppercase tracking-[0.1em] sm:tracking-[0.15em] transition-all duration-300 ${
                    activeTab === tab.id
                      ? 'bg-[#E91E8C] text-white shadow-[0_4px_20px_rgba(233,30,140,0.30)] sm:scale-105 italic'
                      : 'text-[#9D5E7B] hover:text-[#1A0A14] hover:bg-[#FDF2F8]'
                  }`}
                >
                  <tab.icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${activeTab === tab.id ? 'text-white' : tab.color}`} />
                  <span className="truncate">{tab.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Podium Top 3 */}
          <div className="flex flex-col md:flex-row justify-center items-center md:items-end gap-8 mb-28 px-4">
            {top3[1] && (
              <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="order-2 md:order-1 w-full max-w-[260px]">
                <PodiumCard novel={top3[1]} rank={2} />
              </motion.div>
            )}
            {top3[0] && (
              <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="order-1 md:order-2 w-full max-w-[300px] mb-6 md:mb-10">
                <PodiumCard novel={top3[0]} rank={1} />
              </motion.div>
            )}
            {top3[2] && (
              <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="order-3 w-full max-w-[260px]">
                <PodiumCard novel={top3[2]} rank={3} />
              </motion.div>
            )}
          </div>

          {/* Rankings Table */}
          {others.length > 0 && (
            <div className="bg-white rounded-[3rem] border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.08)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-pink-100 bg-[#FFF5F9]">
                      <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] italic">Hạng</th>
                      <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] italic">Tác phẩm</th>
                      <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] italic">Tác giả</th>
                      <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] italic text-right">Chỉ số</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pink-50">
                    {others.map((novel, index) => (
                      <tr key={novel.id} className="group hover:bg-[#FDF2F8] transition-all duration-300">
                        <td className="px-8 py-7">
                          <span className="text-3xl font-black text-[#E91E8C]/15 italic group-hover:text-[#E91E8C] transition-all duration-500 inline-block group-hover:scale-110">
                            #{index + 4}
                          </span>
                        </td>
                        <td className="px-8 py-7">
                          <Link href={`/novel/${novel.id}`} prefetch={false} className="flex items-center gap-6 group/link">
                            <div className="w-16 h-22 rounded-2xl overflow-hidden border border-pink-200 transform group-hover/link:scale-110 group-hover/link:rotate-1 transition-all duration-500 shrink-0" style={{ height: '88px' }}>
                              <img src={novel.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}` : novel.coverImage} className="w-full h-full object-cover" alt={novel.title} />
                            </div>
                            <span className="text-lg font-black text-[#1A0A14] italic uppercase tracking-tight group-hover/link:text-[#E91E8C] transition-colors duration-300 line-clamp-2">{novel.title}</span>
                          </Link>
                        </td>
                        <td className="px-8 py-7 text-[#9D5E7B] font-black uppercase tracking-[0.15em] text-xs group-hover:text-[#6B2D50] transition-colors">
                          {novel.author}
                        </td>
                        <td className="px-8 py-7 text-right">
                          <div className="flex items-center justify-end gap-3">
                            <span className="text-2xl font-black text-[#1A0A14] italic tracking-tight">
                              {activeTab === 'views'     ? (novel.views || 0).toLocaleString() :
                               activeTab === 'rating'    ? novel.rating :
                               activeTab === 'bookmarks' ? novel.bookmarkCount || 0 :
                               (novel as any).likeCount || 0}
                            </span>
                            <div className="p-2 bg-[#FDF2F8] rounded-xl border border-pink-200 group-hover:bg-[#E91E8C] group-hover:border-[#E91E8C] transition-all">
                              {activeTab === 'views'     ? <TrendingUp className="w-5 h-5 text-[#E91E8C] group-hover:text-white" /> :
                               activeTab === 'rating'    ? <Star       className="w-5 h-5 text-yellow-500 fill-yellow-500" /> :
                               activeTab === 'bookmarks' ? <Shield     className="w-5 h-5 text-emerald-500 fill-emerald-500" /> :
                                                           <Heart      className="w-5 h-5 text-rose-500 fill-rose-500" />}
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

function PodiumCard({ novel, rank }: { novel: Novel; rank: number }) {
  const configs = {
    1: { crown: 'text-yellow-500', bg: 'bg-yellow-50 border-yellow-200', badge: 'from-yellow-400 to-yellow-500', glow: 'rgba(234,179,8,0.25)' },
    2: { crown: 'text-slate-400',  bg: 'bg-slate-50 border-slate-200',   badge: 'from-slate-300 to-slate-400',   glow: 'rgba(148,163,184,0.20)' },
    3: { crown: 'text-orange-400', bg: 'bg-orange-50 border-orange-200', badge: 'from-orange-400 to-orange-500', glow: 'rgba(251,146,60,0.20)'  },
  }[rank]!;

  return (
    <div className={`relative group ${rank === 1 ? 'scale-105' : 'scale-100'}`}>
      {rank === 1 && (
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 animate-bounce">
          <Crown className={`w-10 h-10 ${configs.crown} fill-current drop-shadow-[0_0_10px_${configs.glow}]`} />
        </div>
      )}
      <Link href={`/novel/${novel.id}`} prefetch={false} className="block">
        <div className="relative aspect-[10/14] rounded-[2.5rem] overflow-hidden border-2 border-pink-200 group-hover:border-[#E91E8C]/50 transition-all duration-700 shadow-[0_12px_40px_rgba(233,30,140,0.12)]">
          <img
            src={novel.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}` : novel.coverImage}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            alt={novel.title}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A14]/70 via-transparent to-transparent" />

          <div className="absolute bottom-0 left-0 right-0 p-6 text-center translate-y-2 group-hover:translate-y-0 transition-transform">
            <h3 className="text-lg font-black text-white italic uppercase tracking-tight line-clamp-1 mb-1">{novel.title}</h3>
            <p className="text-[9px] text-white/60 font-bold uppercase tracking-widest mb-3">{novel.author}</p>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/20 backdrop-blur-sm rounded-full border border-white/20">
              <Star className="w-3.5 h-3.5 text-yellow-400 fill-yellow-400" />
              <span className="text-sm font-black text-white">{novel.rating}</span>
            </div>
          </div>

          {/* Rank badge */}
          <div className={`absolute top-4 left-4 w-12 h-12 rounded-2xl ${configs.bg} border flex items-center justify-center shadow-lg`}>
            <span className={`text-xl font-black italic bg-gradient-to-br ${configs.badge} bg-clip-text text-transparent`}>#{rank}</span>
          </div>
        </div>
      </Link>
    </div>
  );
}
