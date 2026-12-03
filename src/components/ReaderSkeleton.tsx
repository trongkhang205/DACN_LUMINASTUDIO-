import React from 'react';

export function ReaderSkeleton() {
  return (
    <div className="min-h-screen bg-[#080808] animate-pulse">
      {/* Header Skeleton */}
      <div className="fixed top-0 left-0 right-0 h-24 bg-white/5 border-b border-white/5 flex items-center justify-between px-12 z-[1000]">
        <div className="flex items-center space-x-6">
          <div className="w-12 h-12 bg-white/10 rounded-xl" />
          <div className="w-12 h-12 bg-white/10 rounded-xl" />
          <div className="space-y-2 hidden sm:block">
            <div className="w-32 h-2 bg-[#FF6B35]/20 rounded-full" />
            <div className="w-48 h-3 bg-white/10 rounded-full" />
          </div>
        </div>
        <div className="w-32 h-10 bg-[#FF6B35]/10 rounded-2xl border border-[#FF6B35]/10" />
      </div>

      {/* Content Skeleton */}
      <main className="pt-52 pb-64 px-10">
        <div className="max-w-[900px] mx-auto space-y-16">
          <div className="text-center space-y-8 mb-20">
            <div className="w-20 h-5 bg-[#FF6B35]/10 mx-auto rounded-full" />
            <div className="w-3/4 h-12 bg-white/10 mx-auto rounded-2xl" />
            <div className="h-px w-20 bg-[#FF6B35]/20 mx-auto" />
          </div>

          <div className="space-y-8">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
              <div key={i} className="space-y-3">
                <div className="w-full h-4 bg-white/5 rounded-full" />
                <div className="w-5/6 h-4 bg-white/5 rounded-full" />
                <div className="w-4/6 h-4 bg-white/5 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </main>

      {/* Bottom Bar Skeleton */}
      <div className="fixed bottom-0 left-0 right-0 h-32 bg-black/60 backdrop-blur-2xl border-t border-white/5 z-[1000] flex items-center justify-center">
        <div className="w-96 h-12 bg-white/5 rounded-2xl" />
      </div>
    </div>
  );
}
