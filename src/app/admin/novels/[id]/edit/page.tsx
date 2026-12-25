"use client";

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { Save, ArrowLeft, Loader2, Image as ImageIcon, Zap } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

export default function AdminEditNovelPage() {
  const { id } = useParams();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [novel, setNovel] = useState<any>(null);

  useEffect(() => {
    fetch(`/api/admin/novels/${id}`)
      .then(res => {
         if (!res.ok) throw new Error("Not Found");
         return res.json();
      })
      .then(data => {
        setNovel(data);
        setLoading(false);
      })
      .catch(err => {
        toast.error("Không tìm thấy dữ liệu truyện!");
        router.push('/admin/novels');
      });
  }, [id, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/novels/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(novel)
      });
      if (res.ok) {
        toast.success("Hệ thống Nebula đã cập nhật thực thể thành công!");
        router.push('/admin/novels');
      } else {
        toast.error("Lỗi khi ghi dữ liệu vào Core");
      }
    } catch (err) {
      toast.error("Lỗi kết nối Nebula");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="min-h-screen [background-color:var(--bg-page)] flex items-center justify-center">
      <Loader2 className="animate-spin text-[#EC4899]" size={48} />
    </div>
  );

  return (
    <div className="min-h-screen [background-color:var(--bg-page)] [color:var(--text-main)]">
      <div className="max-w-4xl mx-auto py-16 px-6">
        
        <Link href="/admin/novels" className="inline-flex items-center space-x-2 [color:var(--text-muted)] hover:text-[#E91E8C] mb-10 transition-colors group">
           <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
           <span className="text-[10px] font-black uppercase tracking-widest">Quay lại Dashboard</span>
        </Link>

        <div className="flex items-center justify-between mb-16">
           <div className="space-y-2">
              <h1 className="text-4xl font-black italic uppercase tracking-tighter">Hiệu chỉnh thực thể</h1>
              <p className="text-[10px] font-black text-[#EC4899] uppercase tracking-[0.4em] italic">Nebula ID: {id}</p>
           </div>
           <button 
             onClick={handleSubmit}
             disabled={saving}
             className="flex items-center space-x-3 px-8 py-4 bg-[#EC4899] text-white rounded-2xl font-black uppercase tracking-widest text-[11px] shadow-lg hover:scale-105 active:scale-95 transition-all disabled:opacity-50"
           >
              {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
              <span>Lưu thay đổi</span>
           </button>
        </div>

        <form className="grid grid-cols-1 md:grid-cols-2 gap-10" onSubmit={handleSubmit}>
           <div className="space-y-8">
              <div className="space-y-3">
                 <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Tên truyện</label>
                 <input 
                   type="text" 
                   value={novel.title}
                   onChange={e => setNovel({...novel, title: e.target.value})}
                   className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl px-6 py-4 focus:border-[#EC4899]/50 transition-all outline-none text-sm"
                 />
              </div>

              <div className="space-y-3">
                 <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Tác giả (Pilot)</label>
                 <input 
                   type="text" 
                   value={novel.author || ''}
                   onChange={e => setNovel({...novel, author: e.target.value})}
                   className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl px-6 py-4 focus:border-[#EC4899]/50 transition-all outline-none text-sm"
                 />
              </div>

                <div className="space-y-3">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Thể loại (Phân loại chính - Cắt nhau bởi dấu phẩy)</label>
                  <input 
                    type="text" 
                    value={novel.category || ''}
                    onChange={e => setNovel({...novel, category: e.target.value})}
                    placeholder="Ví dụ: Hành động, Phiêu lưu, Huyền huyễn"
                    className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl px-6 py-4 focus:border-[#EC4899]/50 transition-all outline-none text-sm italic text-[#EC4899]"
                  />
               </div>

               <div className="space-y-3">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Thẻ tìm kiếm (Tags / Keywords)</label>
                  <input 
                    type="text" 
                    value={novel.tags || ''}
                    onChange={e => setNovel({...novel, tags: e.target.value})}
                    placeholder="Ví dụ: Overpowered, Magic, Swordman"
                    className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl px-6 py-4 focus:border-[#EC4899]/20 transition-all outline-none text-sm text-[#A0A0A0]"
                  />
               </div>

              <div className="grid grid-cols-2 gap-6">
                 <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Loại hình</label>
                    <select 
                      value={novel.type}
                      onChange={e => setNovel({...novel, type: Number(e.target.value)})}
                      className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl px-6 py-4 focus:border-[#EC4899]/50 outline-none text-sm appearance-none"
                    >
                       <option value={0}>Novel (Chữ)</option>
                       <option value={1}>Manga (Ảnh)</option>
                    </select>
                 </div>
                 <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Trạng thái</label>
                    <select 
                      value={novel.status}
                      onChange={e => setNovel({...novel, status: Number(e.target.value)})}
                      className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl px-6 py-4 focus:border-[#EC4899]/50 outline-none text-sm appearance-none"
                    >
                       <option value={0}>Đang nạp dữ liệu (Ongoing)</option>
                       <option value={1}>Hoàn thành (Completed)</option>
                       <option value={2}>Tạm dừng (Dropped)</option>
                    </select>
                 </div>
              </div>

              <div className="space-y-3">
                 <label className="text-[10px] font-black uppercase tracking-widest text-[#9D5E7B] ml-2">Tọa độ nguồn (Source URL - để đồng bộ tự động)</label>
                 <input 
                   type="url" 
                   value={novel.sourceUrl || ''}
                   onChange={e => setNovel({...novel, sourceUrl: e.target.value})}
                   placeholder="https://..."
                   className="w-full [background-color:var(--bg-input)] [border-color:var(--border-default)] border rounded-2xl px-6 py-4 focus:border-[#EC4899] transition-all outline-none text-sm [color:var(--text-main)]"
                 />
              </div>

              <div className="space-y-3">
                 <label className="text-[10px] font-black uppercase tracking-widest text-[#9D5E7B] ml-2">Ngày Xuất Bản / Hệ thống thu thập (Local Time)</label>
                 <input 
                   type="datetime-local" 
                   value={(() => {
                     if (!novel.createdAt) return '';
                     const d = new Date(novel.createdAt);
                     if (Number.isNaN(d.getTime())) return '';
                     return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
                   })()}
                   onChange={e => {
                     const raw = e.target.value;
                     if (!raw) return;
                     const parsed = new Date(raw);
                     if (!Number.isNaN(parsed.getTime())) {
                       setNovel({...novel, createdAt: parsed.toISOString()});
                     }
                   }}
                   className="w-full [background-color:var(--bg-input)] [border-color:var(--border-default)] border rounded-2xl px-6 py-4 focus:border-[#EC4899] transition-all outline-none text-sm [color:var(--text-main)]"
                 />
              </div>

              <div className="space-y-3">
                 <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Đường dẫn Ảnh bìa</label>
                 <div className="relative group">
                    <ImageIcon className="absolute left-6 top-1/2 -translate-y-1/2 text-[#333] group-focus-within:text-[#EC4899]" size={18} />
                    <input 
                      type="text" 
                      value={novel.coverImage}
                      onChange={e => setNovel({...novel, coverImage: e.target.value})}
                      className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-2xl pl-14 pr-6 py-4 focus:border-[#EC4899]/50 transition-all outline-none text-[12px]"
                    />
                 </div>
              </div>
           </div>

           <div className="space-y-8">
              <div className="space-y-3">
                 <label className="text-[10px] font-black uppercase tracking-widest text-[#555] ml-2">Nội dung tóm tắt (Mission Briefing)</label>
                 <textarea 
                   rows={10}
                   value={novel.description}
                   onChange={e => setNovel({...novel, description: e.target.value})}
                   className="w-full [background-color:var(--bg-input)] border [border-color:var(--border-default)] [color:var(--text-main)] rounded-[2rem] px-8 py-6 focus:border-[#EC4899]/50 transition-all outline-none text-sm leading-relaxed"
                 />
              </div>

              <div className="p-8 bg-[#EC4899]/5 border border-[#EC4899]/10 rounded-[2rem] space-y-4">
                 <div className="flex items-center space-x-3 text-[#EC4899]">
                    <Zap size={16} />
                    <span className="text-[10px] font-black uppercase tracking-widest">Hệ thống đồng bộ AI</span>
                 </div>
                 <p className="text-[11px] text-[#A0A0A0] leading-relaxed italic">Thông tin sau khi lưu sẽ được cập nhật ngay lập tức lên Lumina Hub. Nếu bạn thay đổi loại hình (Manga/Novel), hãy đảm bảo cấu hình chương phù hợp.</p>
              </div>
           </div>
        </form>
      </div>
    </div>
  );
}
