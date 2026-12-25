"use client";

import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelCard } from '@/components/NovelCard';
import { BookOpen, Clock, Heart, Trash2, Archive, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Novel } from '@/models/types';
import { motion, AnimatePresence } from "motion/react";
import { toast } from 'sonner';

interface LibraryViewProps {
  initialNovels: Novel[];
  initialTab?: 'bookmarks' | 'history';
}

export function LibraryView({ initialNovels = [], initialTab = 'bookmarks' }: LibraryViewProps) {
  const [novels, setNovels] = useState(initialNovels);
  const [activeTab] = useState<'bookmarks' | 'history'>(initialTab);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const handleRemove = async (novelId: string, title: string) => {
    if (removingId) return;
    setRemovingId(novelId);
    try {
      if (activeTab === 'bookmarks') {
        const res = await fetch('/api/user/bookmark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ novelId }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.message || 'Không thể xóa khỏi tủ sách');
        }
        setNovels((prev) => prev.filter((item) => item.id !== novelId));
        toast.success(`Đã gỡ "${title}" khỏi tủ sách`);
      } else {
        const res = await fetch(`/api/user/history?storyId=${encodeURIComponent(novelId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.message || 'Không thể xóa khỏi lịch sử đọc');
        }
        setNovels((prev) => prev.filter((item) => item.id !== novelId));
        toast.success(`Đã xóa "${title}" khỏi lịch sử đọc`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi kết nối');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="min-h-screen text-[#1A0A14] relative" style={{ backgroundColor: 'var(--bg-page)' }}>
      <Header />

      <main className="container-nebula pb-32 pt-28 md:pt-36">

        {/* Library Header */}
        <div className="flex flex-col md:flex-row items-end justify-between gap-8 mb-20">
          <div className="space-y-3">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-[#FDF2F8] rounded-2xl text-[#E91E8C] border border-pink-200 flex items-center justify-center shadow-sm">
                <Archive size={26} />
              </div>
              <h1 className="text-4xl md:text-5xl font-black uppercase italic tracking-tight leading-none text-[#1A0A14]">
                Personal Archive
              </h1>
            </div>
            <div className="flex items-center gap-3 ml-1">
              <div className="w-8 h-px bg-[#E91E8C]" />
              <p className="text-[10px] font-black uppercase tracking-[0.35em] text-[#9D5E7B] italic">
                Kho lưu trữ cá nhân của bạn
              </p>
            </div>
          </div>

          {/* Tab Toggle */}
          <div className="flex bg-[#FDF2F8] p-1.5 rounded-2xl border border-pink-200 shadow-sm">
            <Link
              href="/library"
              prefetch={false}
              className={`flex items-center gap-2.5 px-8 py-3.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                activeTab === 'bookmarks'
                  ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)]'
                  : 'text-[#9D5E7B] hover:text-[#6B2D50]'
              }`}
            >
              <Heart size={13} fill={activeTab === 'bookmarks' ? 'currentColor' : 'none'} />
              <span>Tủ sách</span>
            </Link>
            <Link
              href="/history"
              prefetch={false}
              className={`flex items-center gap-2.5 px-8 py-3.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                activeTab === 'history'
                  ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)]'
                  : 'text-[#9D5E7B] hover:text-[#6B2D50]'
              }`}
            >
              <Clock size={13} />
              <span>Lịch sử đọc</span>
            </Link>
          </div>
        </div>

        {/* Content Area */}
        {novels.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-6 gap-y-10">
            <AnimatePresence mode="popLayout">
              {novels.map((n) => (
                <motion.div
                  key={n.id}
                  layout
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                >
                  <div className="relative group">
                    <NovelCard novel={n} />
                    {/* Trash button — luôn visible khi hover hoặc focus */}
                    <button
                      type="button"
                      disabled={removingId === n.id}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleRemove(n.id, n.title);
                      }}
                      aria-label={activeTab === 'bookmarks' ? `Gỡ ${n.title} khỏi tủ sách` : `Xóa ${n.title} khỏi lịch sử đọc`}
                      title={activeTab === 'bookmarks' ? 'Gỡ khỏi tủ sách' : 'Xóa khỏi lịch sử'}
                      className="absolute -top-2 -right-2 p-2.5 bg-white dark:bg-[#121627] rounded-xl text-[#9D5E7B] hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50 border border-pink-200 dark:border-pink-500/30 hover:border-red-200 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all z-30 shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      {removingId === n.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    </button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-32 gap-8 bg-[#FFF5F9] rounded-[3rem] border-2 border-dashed border-pink-200">
            <div className="p-8 bg-[#FDF2F8] rounded-full text-[#E91E8C] border border-pink-200">
              <BookOpen size={52} />
            </div>
            <div className="text-center space-y-2">
              <h3 className="text-2xl font-black text-[#1A0A14] uppercase tracking-widest italic">Kho lưu trữ trống</h3>
              <p className="text-[11px] font-bold text-[#9D5E7B] uppercase tracking-[0.3em]">
                Hãy khám phá và lưu những truyện bạn yêu thích
              </p>
            </div>
            <Link
              href="/"
              prefetch={false}
              className="px-10 py-4 bg-[#E91E8C] text-white rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-[0_8px_24px_rgba(233,30,140,0.25)] hover:bg-[#C01278] hover:scale-105 transition-all"
            >
              Khám phá ngay
            </Link>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
