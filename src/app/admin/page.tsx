import { prisma } from '@/lib/prisma';
import { 
  BookOpen, 
  Users, 
  Layers, 
  Zap, 
  Terminal,
} from 'lucide-react';
import { AIEngineStatusPanel } from '@/components/admin/AIEngineStatusPanel';

async function getAdminData() {
  const now = new Date();
  const startOfDay = new Date(now.setHours(0, 0, 0, 0));

  const totalStories = await prisma.story.count();
  const totalChapters = await prisma.chapter.count();
  const totalUsers = await prisma.user.count();
  const totalViewsData = await prisma.story.aggregate({ _sum: { views: true } });
  const todaySignals = await prisma.readingHistory.count({ where: { lastReadAt: { gte: startOfDay } } });
  const recentNovels = await prisma.story.findMany({
    take: 8,
    orderBy: { createdAt: 'desc' },
    select: { title: true, createdAt: true, id: true }
  });

  return { 
    totalStories, 
    totalChapters, 
    totalUsers, 
    totalViews: totalViewsData._sum.views || 0,
    todaySignals,
    recentNovels 
  };
}

export default async function AdminDashboardPage() {
  const data = await getAdminData();

  const stats = [
    { title: 'Thực thể truyện', value: data.totalStories, icon: <BookOpen />, color: '#FF6B35' },
    { title: 'Tổng dữ liệu View', value: data.totalViews, icon: <Layers />, color: '#A855F7' },
    { title: 'Nhân sự Lumina', value: data.totalUsers, icon: <Users />, color: '#22C55E' },
    { title: 'Tín hiệu hôm nay', value: data.todaySignals, icon: <Zap />, color: '#EAB308' },
  ];

  return (
    <div className="space-y-12 animate-in fade-in duration-1000">
      
      {/* Real-time Intel Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        {stats.map((s, i) => (
          <div key={i} className="bg-white p-10 rounded-[2.5rem] border border-pink-100 relative group hover:border-pink-300 transition-all shadow-[0_8px_40px_rgba(233,30,140,0.06)] hover:shadow-[0_16px_60px_rgba(233,30,140,0.12)]">
             <div className="absolute top-0 right-0 w-32 h-32 opacity-5 bg-[#E91E8C] blur-3xl rounded-full -mr-16 -mt-16 group-hover:opacity-10 transition-opacity" />
             <div className="flex items-center justify-between mb-8">
                <div className="p-4 bg-[#FDF2F8] rounded-2xl group-hover:scale-110 transition-transform shadow-sm" style={{ color: s.color === '#FF6B35' ? '#E91E8C' : s.color }}>
                   {s.icon}
                </div>
                <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-100 dark:border-emerald-500/25 shadow-sm">Active</span>
             </div>
             <p className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] mb-2 italic">{s.title}</p>
             <h3 className="text-5xl font-black text-[#1A0A14] tracking-tighter italic leading-none">{s.value.toLocaleString("vi-VN")}</h3>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
         
         {/* Live Intelligence Feed (Real Logs) */}
         <div className="lg:col-span-8 bg-white rounded-[3rem] border border-pink-100 overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)] flex flex-col">
            <div className="px-10 py-8 border-b border-pink-100 bg-[#FFF5F9] flex items-center justify-between">
               <div className="flex items-center space-x-4">
                  <Terminal size={20} className="text-[#E91E8C]" />
                  <h2 className="text-xs font-black uppercase tracking-[0.5em] italic text-[#1A0A14]">Lumina Processing Logs</h2>
               </div>
               <div className="flex items-center space-x-3">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                  <span className="text-[9px] font-bold text-[#9D5E7B] uppercase tracking-widest">Live Syncing</span>
               </div>
            </div>
            <div className="p-10 space-y-6 font-mono flex-1" style={{ backgroundColor: 'var(--bg-input)' }}>
               {data.recentNovels.map((novel, i) => (
                 <div key={i} className="flex items-start space-x-6 group animate-in slide-in-from-left duration-500" style={{ animationDelay: `${i * 100}ms` }}>
                    <span className="text-[#9D5E7B] text-[10px] shrink-0 font-bold">{new Date(novel.createdAt).toLocaleTimeString()}</span>
                    <span className="text-[9px] font-black px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-500/25 uppercase shadow-sm">Sync</span>
                    <p className="text-xs text-[#6B2D50] group-hover:text-[#E91E8C] transition-colors">
                       Hệ thống đã cào và lập chỉ mục thực thể: <span className="text-[#E91E8C] font-black">&quot;{novel.title}&quot;</span> thành công.
                    </p>
                 </div>
               ))}
               <div className="flex items-start space-x-6 opacity-50 italic">
                  <span className="text-[#9D5E7B] text-[10px] shrink-0 font-bold">--:--:--</span>
                  <p className="text-[10px] text-[#6B2D50]">Đang chờ tín hiệu Scanner tiếp theo từ Lumina Core...</p>
               </div>
            </div>
         </div>

         {/* Live AI Model & Infrastructure Health Hub */}
         <AIEngineStatusPanel />
      </div>
    </div>
  );
}
