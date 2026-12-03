"use client";

import { useState } from 'react';
import { Novel } from '@/models/types';
import { Search, Plus, Edit2, Trash2, Eye, LayoutGrid, List as ListIcon, Loader2, CheckCircle, ShieldAlert, Zap, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

interface AdminNovelListViewProps {
  initialNovels: Novel[];
}

export default function AdminNovelListView({ initialNovels }: AdminNovelListViewProps) {
  const [novels, setNovels] = useState(initialNovels);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isLoading, setIsLoading] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

  const handleDelete = async (id: string) => {
    if (!confirm('Xác nhận xóa truyện này khỏi hệ thống Nebula?')) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/novels/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNovels(novels.filter(n => n.id !== id));
        toast.success("Hệ thống đã loại bỏ thực thể thành công");
      }
    } catch (error) {
       toast.error("Lỗi khi kết nối Nebula Core");
    } finally {
       setIsLoading(false);
    }
  };

  const handleApprove = async (id: string) => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/novels/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isApproved: true })
      });
      
      if (res.ok) {
        setNovels(novels.map(n => n.id === id ? { ...n, isApproved: true, status: 1 } : n));
        toast.success("Tín hiệu truyện đã được phê duyệt!", { icon: <Zap size={16} /> });
      } else {
        const errorData = await res.json();
        toast.error(`Lỗi phê duyệt: ${errorData.message || res.statusText}`);
      }
    } catch (error: any) {
       toast.error("Không thể kết nối với trung tâm điều phối: " + error.message);
    } finally {
       setIsLoading(false);
    }
  };

  const handleSync = async (novel: Novel) => {
    if (!novel.sourceUrl) {
       toast.error("Truyện này không có tọa độ nguồn để đồng bộ!");
       return;
    }
    
    setIsLoading(true);
    setSyncStatus(`Đang đồng bộ: ${novel.title}...`);
    
    try {
      const response = await fetch('/api/admin/scanner/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: novel.sourceUrl,
          rebuild: false,
          storyType: (novel as any).type ?? 0,
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể khởi tạo tác vụ đồng bộ");
      }

      toast.success(`Đã đưa "${novel.title}" vào hàng đợi cào nền!`, {
        icon: <RefreshCw size={16} />,
        action: {
          label: "Theo dõi tiến độ",
          onClick: () => { window.location.href = "/admin/scanner"; }
        }
      });
    } catch (error: any) {
       toast.error(error?.message || "Quá trình đồng bộ hóa bị gián đoạn");
    } finally {
       setIsLoading(false);
       setSyncStatus(null);
    }
  };

  const filteredNovels = novels.filter(n => n.title.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div className="space-y-12 animate-in fade-in slide-in-from-bottom-5 duration-700">
      
      {/* Search & Control Radar */}
      <div className="bg-white p-8 rounded-[2.5rem] border border-pink-100 flex flex-col md:flex-row items-center justify-between gap-8 shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
         <div className="relative flex-1 max-w-xl group">
            <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-pink-300 group-focus-within:text-[#E91E8C] transition-colors" size={20} />
            <input 
              type="text" 
              placeholder="Quét mã thực thể / Tìm kiếm tên truyện..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-16 pr-6 py-4 bg-[#FDF2F8] border border-pink-200 rounded-2xl focus:outline-none focus:border-[#E91E8C] focus:bg-white transition-all text-sm font-medium text-[#1A0A14] placeholder:text-pink-300"
            />
         </div>
         
         <div className="flex items-center space-x-6">
            <div className="flex bg-[#FFF5F9] p-1 rounded-xl border border-pink-100 shadow-sm">
                <button type="button" aria-label="Xem dạng lưới" title="Xem dạng lưới" onClick={() => setViewMode('grid')} className={`p-3 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]' : 'text-[#9D5E7B] hover:text-[#E91E8C]'}`}><LayoutGrid size={18} /></button>
                <button type="button" aria-label="Xem dạng danh sách" title="Xem dạng danh sách" onClick={() => setViewMode('list')} className={`p-3 rounded-lg transition-all ${viewMode === 'list' ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]' : 'text-[#9D5E7B] hover:text-[#E91E8C]'}`}><ListIcon size={18} /></button>
            </div>
            
            <Link href="/admin/novels/new" className="flex items-center space-x-3 px-8 py-4 bg-[#E91E8C] text-white rounded-2xl font-black uppercase tracking-widest text-[11px] shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-105 active:scale-95 transition-all">
                <Plus size={18} />
                <span>Khởi tạo truyện mới</span>
            </Link>
         </div>
      </div>

      {/* Novel Data Matrix */}
      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
           {filteredNovels.map((n) => (
             <div key={n.id} className="group relative bg-[#FDF2F8] border border-pink-100 rounded-[2.5rem] overflow-hidden hover:border-[#E91E8C]/30 transition-all duration-500 shadow-sm hover:shadow-[0_8px_30px_rgba(233,30,140,0.12)]">
                <div className="aspect-[10/14] overflow-hidden relative">
                   <img src={n.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(n.coverImage)}` : (n.coverImage || '/covers/default.png')} alt={n.title} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 opacity-90 group-hover:opacity-100" />
                   <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A14]/80 via-[#1A0A14]/20 to-transparent" />
                   
                   <div className="absolute top-4 right-4 flex flex-col space-y-2 translate-x-12 group-hover:translate-x-0 opacity-0 group-hover:opacity-100 transition-all duration-500 z-20">
                      <button type="button" onClick={() => handleSync(n)} aria-label={`Đồng bộ ${n.title}`} title="Đồng bộ nội dung mới" className="p-3 bg-white/20 backdrop-blur-md rounded-xl text-white hover:bg-[#E91E8C] transition-all border border-white/20"><RefreshCw size={16} /></button>
                      <Link href={`/admin/novels/${n.id}/edit`} aria-label={`Chỉnh sửa ${n.title}`} title="Chỉnh sửa" className="p-3 bg-white/20 backdrop-blur-md rounded-xl text-white hover:bg-sky-500 transition-all border border-white/20"><Edit2 size={16} /></Link>
                      <button type="button" onClick={() => handleDelete(n.id)} aria-label={`Xóa ${n.title}`} title="Xóa truyện" className="p-3 bg-white/20 backdrop-blur-md rounded-xl text-white hover:bg-rose-500 transition-all border border-white/20"><Trash2 size={16} /></button>
                   </div>

                   {!n.isApproved && (
                      <div className="absolute inset-0 bg-[#FFF5F9]/80 backdrop-blur-[4px] flex items-center justify-center p-6 text-center z-10">
                         <div className="space-y-4">
                            <ShieldAlert className="mx-auto text-[#E91E8C]" size={32} />
                            <p className="text-[10px] font-black text-[#1A0A14] uppercase tracking-widest leading-loose">Chờ điều phối</p>
                            <button 
                              onClick={() => handleApprove(n.id)}
                              className="px-6 py-3 bg-[#E91E8C] text-white rounded-xl text-[9px] font-black uppercase tracking-widest shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-105 transition-all"
                            >
                               Phê duyệt
                            </button>
                         </div>
                      </div>
                   )}

                   <div className="absolute bottom-6 left-6 right-6">
                      <p className="text-[9px] font-black text-pink-200 uppercase tracking-widest mb-1 italic">Source: External</p>
                      <h3 className="text-lg font-black text-white uppercase italic tracking-tight truncate leading-tight mb-3 drop-shadow-md">{n.title}</h3>
                      <div className="flex flex-wrap gap-2">
                          {(n as any).category ? (n as any).category.split(', ').slice(0, 3).map((cat: string) => (
                             <span key={cat} className="text-[7px] font-bold bg-[#E91E8C]/90 text-white border border-pink-300/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {cat}
                             </span>
                          )) : (
                             <span className="text-[7px] font-bold bg-white/20 text-white border border-white/30 px-2 py-0.5 rounded-full uppercase tracking-tighter italic">
                                Chưa phân loại
                             </span>
                          )}
                       </div>
                   </div>
                </div>
                
                <div className="p-6 flex items-center justify-between border-t border-pink-100 bg-[#FFF5F9]">
                   <div className="flex items-center space-x-4">
                      <div className="flex flex-col">
                         <span className="text-[8px] font-black text-[#9D5E7B] uppercase tracking-widest">Chapters</span>
                         <span className="text-sm font-black text-[#1A0A14]">{n.chapterCount || 0}</span>
                      </div>
                      <div className="w-px h-6 bg-pink-200" />
                      <div className="flex flex-col">
                         <span className="text-[8px] font-black text-[#9D5E7B] uppercase tracking-widest">Status</span>
                         <span className={`text-[10px] font-black uppercase ${n.isApproved ? 'text-emerald-500' : 'text-[#6B2D50]'}`}>
                            {n.isApproved ? 'Active' : 'Pending'}
                         </span>
                      </div>
                   </div>
                   {n.isApproved && <CheckCircle size={16} className="text-emerald-500" />}
                </div>
             </div>
           ))}
        </div>
      ) : (
        <div className="bg-white rounded-[2.5rem] border border-pink-100 overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
           <table className="w-full text-left">
              <thead>
                 <tr className="border-b border-pink-100 bg-[#FFF5F9]">
                    <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">Truyện</th>
                    <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">Trạng thái</th>
                    <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest text-right">Thao tác</th>
                 </tr>
              </thead>
              <tbody>
                 {filteredNovels.map((n) => (
                   <tr key={n.id} className="border-b border-pink-50 hover:bg-[#FDF2F8] transition-colors group">
                      <td className="px-8 py-6">
                         <div className="flex items-center space-x-4">
                            <div className="w-12 h-16 rounded-lg overflow-hidden border border-pink-200 shrink-0 shadow-sm relative">
                               <img src={n.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(n.coverImage)}` : (n.coverImage || '/covers/default.png')} alt={n.title} className={`w-full h-full object-cover ${!n.isApproved ? 'grayscale' : ''}`} />
                            </div>
                            <div className="flex flex-col">
                                <span className="text-sm font-black text-[#1A0A14] uppercase group-hover:text-[#E91E8C] transition-colors">{n.title}</span>
                                <div className="flex flex-wrap gap-2 mt-1">
                                   {(n as any).category ? (n as any).category.split(', ').slice(0, 3).map((cat: string) => (
                                      <span key={cat} className="text-[7px] font-bold text-[#E91E8C] uppercase tracking-widest leading-none">#{cat}</span>
                                   )) : <span className="text-[7px] font-bold text-[#9D5E7B] uppercase tracking-widest">N/A</span>}
                                </div>
                             </div>
                         </div>
                      </td>
                      <td className="px-8 py-6">
                         <span className={`px-4 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest ${n.isApproved ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-pink-50 text-[#E91E8C] border border-pink-100'}`}>
                            {n.isApproved ? 'Đã phê duyệt' : 'Đang chờ duyệt'}
                         </span>
                      </td>
                      <td className="px-8 py-6 text-right">
                         <div className="flex items-center justify-end space-x-4">
                            {!n.isApproved && (
                               <button type="button" onClick={() => handleApprove(n.id)} className="flex items-center space-x-2 px-4 py-2 bg-[#E91E8C] text-white rounded-xl text-[9px] font-black uppercase tracking-widest shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-105 transition-all">
                                  <Zap size={12} />
                                  <span>Phê duyệt</span>
                               </button>
                            )}
                            <button type="button" onClick={() => handleSync(n)} aria-label={`Đồng bộ ${n.title}`} title="Đồng bộ ngay" className="p-2 text-[#9D5E7B] hover:text-[#E91E8C] transition-all"><RefreshCw size={16} /></button>
                            <Link href={`/admin/novels/${n.id}/edit`} aria-label={`Chỉnh sửa ${n.title}`} title="Chỉnh sửa" className="p-2 text-[#9D5E7B] hover:text-sky-500 transition-all"><Edit2 size={16} /></Link>
                            <button type="button" onClick={() => handleDelete(n.id)} aria-label={`Xóa ${n.title}`} title="Xóa truyện" className="p-2 text-[#9D5E7B] hover:text-rose-500 transition-all"><Trash2 size={16} /></button>
                         </div>
                      </td>
                   </tr>
                 ))}
              </tbody>
           </table>
        </div>
      )}

      {isLoading && (
        <div className="fixed inset-0 bg-[#FFF5F9]/80 backdrop-blur-sm z-[3000] flex items-center justify-center p-12">
           <div className="flex flex-col items-center space-y-8 max-w-lg text-center bg-white p-12 rounded-[3rem] shadow-[0_16px_60px_rgba(233,30,140,0.12)] border border-pink-100">
              <div className="relative">
                 <Loader2 size={64} className="text-[#E91E8C] animate-spin" />
                 <div className="absolute inset-0 bg-[#E91E8C]/20 blur-3xl animate-pulse" />
              </div>
              <div className="space-y-4">
                 <p className="text-[14px] font-black text-[#1A0A14] uppercase tracking-[0.4em] italic">{syncStatus || "Syncing with Nebula Core..."}</p>
                 <p className="text-[10px] text-[#9D5E7B] font-bold uppercase tracking-widest">Hệ thống đang thực hiện giao thức đồng bộ hóa thông minh. Vui lòng giữ kết nối...</p>
              </div>
           </div>
        </div>
      )}
    </div>
  );
}
