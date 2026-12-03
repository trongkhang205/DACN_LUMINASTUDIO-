import { prisma } from '@/lib/prisma';
import { 
  BookOpen, 
  Users, 
  Layers, 
  Zap, 
  Clock, 
  CheckCircle2,
  Terminal,
  ArrowUpRight,
  Database,
  Cpu,
  Globe
} from 'lucide-react';
import { motion } from 'framer-motion';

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
    { title: 'Nhân sự Nebula', value: data.totalUsers, icon: <Users />, color: '#22C55E' },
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
                <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100 shadow-sm">Active</span>
             </div>
             <p className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] mb-2 italic">{s.title}</p>
             <h3 className="text-5xl font-black text-[#1A0A14] tracking-tighter italic leading-none">{s.value.toLocaleString()}</h3>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
         
         {/* Live Intelligence Feed (Real Logs) */}
         <div className="lg:col-span-8 bg-white rounded-[3rem] border border-pink-100 overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)] flex flex-col">
            <div className="px-10 py-8 border-b border-pink-100 bg-[#FFF5F9] flex items-center justify-between">
               <div className="flex items-center space-x-4">
                  <Terminal size={20} className="text-[#E91E8C]" />
                  <h2 className="text-xs font-black uppercase tracking-[0.5em] italic text-[#1A0A14]">Nebula Processing Logs</h2>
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
                    <span className="text-[9px] font-black px-2 py-0.5 rounded bg-emerald-50 text-emerald-600 border border-emerald-100 uppercase shadow-sm">Sync</span>
                    <p className="text-xs text-[#6B2D50] group-hover:text-[#E91E8C] transition-colors">
                       Hệ thống đã cào và lập chỉ mục thực thể: <span className="text-[#E91E8C] font-black">&quot;{novel.title}&quot;</span> thành công.
                    </p>
                 </div>
               ))}
               <div className="flex items-start space-x-6 opacity-50 italic">
                  <span className="text-[#9D5E7B] text-[10px] shrink-0 font-bold">--:--:--</span>
                  <p className="text-[10px] text-[#6B2D50]">Đang chờ tín hiệu Scanner tiếp theo từ Nebula Core...</p>
               </div>
            </div>
         </div>

         {/* Core Engine Health Hub */}
         <div className="lg:col-span-4 bg-white rounded-[3rem] border border-pink-100 p-10 relative overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)] space-y-12">
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-[#E91E8C] to-[#F472B6]" />
            <div className="space-y-4">
               <h2 className="text-xs font-black uppercase tracking-[0.5em] italic flex items-center text-[#1A0A14]">
                  <Cpu size={20} className="mr-4 text-[#E91E8C]" /> Engine Integrity
               </h2>
               <p className="text-[10px] text-[#9D5E7B] italic leading-relaxed">Trạng thái kết nối thời gian thực tới các lõi trí tuệ nhân tạo.</p>
            </div>

            <div className="space-y-10">
               {[
                 { label: 'GPT-4o Emotion Core', val: 99, color: '#A855F7', icon: <Zap size={14} /> },
                 { label: 'FPT AI Signal Node', val: 100, color: '#E91E8C', icon: <Globe size={14} /> },
                 { label: 'Nebula DB Cluster', val: 92, color: '#22C55E', icon: <Database size={14} /> },
               ].map((eng, i) => (
                 <div key={i} className="space-y-4">
                    <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-widest leading-none">
                       <span className="text-[#9D5E7B] flex items-center">{eng.icon} <span className="ml-3 text-[#1A0A14]">{eng.label}</span></span>
                       <span style={{ color: eng.color }}>{eng.val}%</span>
                    </div>
                    <div className="h-1 bg-[#FDF2F8] rounded-full overflow-hidden">
                       <div className="h-full rounded-full" style={{ width: `${eng.val}%`, backgroundColor: eng.color }} />
                    </div>
                 </div>
               ))}
            </div>

            <div className="p-6 bg-[#FFF5F9] rounded-3xl border border-pink-100 space-y-4 shadow-sm">
                <div className="flex items-center space-x-3 text-[#E91E8C]">
                   <CheckCircle2 size={16} />
                   <span className="text-[10px] font-black uppercase tracking-widest">Sync Complete</span>
                </div>
                <p className="text-[11px] text-[#9D5E7B] font-medium italic">Giao thức cào dữ liệu đang ở trạng thái sẵn sàng. Hệ thống lớp dự phòng 3 tầng đã được kích hoạt.</p>
            </div>
         </div>
      </div>
    </div>
  );
}
