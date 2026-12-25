"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, ArrowLeft, Loader2, Image as ImageIcon, Zap, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

export default function AdminNewNovelPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [novel, setNovel] = useState<any>({
    title: '',
    author: '',
    description: '',
    category: '',
    tags: '',
    sourceUrl: '',
    type: 0,
    status: 0,
    coverImage: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novel.title) {
      toast.error('Cần nhập tên truyện!');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/novels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(novel)
      });
      if (res.ok) {
        toast.success("Hệ thống Nebula đã tạo thực thể mới thành công!");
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

  /* ── Tailwind classes dùng CSS variables từ globals.css ─────────────────
     Dark  : --bg-secondary=#0B0F19, --bg-card=#0F172A, --bg-input=#020617
             --text-main=#F8FAFC, --text-muted=#94A3B8
             --border-default=rgba(236,72,153,0.15)
     Light : --bg-secondary=#FFF,   --bg-card=#FFF,    --bg-input=#FFF
             --text-main=#1A0A14,   --text-muted=#7A355A
             --border-default=rgba(236,72,153,0.22)
  ─────────────────────────────────────────────────────────────────────── */

  const cardCls = `
    [background-color:var(--bg-secondary)]
    [border-color:var(--border-default)]
    border rounded-[2.5rem]
  `;

  const inputCls = `
    w-full
    [background-color:var(--bg-input)]
    [border-color:var(--border-default)]
    border rounded-2xl px-5 py-3.5
    focus:outline-none focus:border-[#E91E8C]
    text-sm font-medium
    [color:var(--text-main)]
    placeholder:[color:var(--text-muted)]
    transition-all
  `;

  const labelCls = `text-[11px] font-black uppercase tracking-wider [color:var(--text-muted)] ml-1`;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-5 duration-700">

      {/* Top Header Card */}
      <div
        className={`${cardCls} p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-[0_8px_40px_rgba(233,30,140,0.06)]`}
      >
        <div>
          <Link
            href="/admin/novels"
            className="inline-flex items-center space-x-2 [color:var(--text-muted)] hover:text-[#E91E8C] transition-all mb-4 group"
          >
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center group-hover:bg-[#E91E8C]/10 group-hover:scale-110 border transition-all"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)' }}
            >
              <ArrowLeft size={14} className="group-hover:-translate-x-0.5 transition-transform" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-[0.2em]">Quay lại danh sách</span>
          </Link>

          <h1 className="text-2xl md:text-3xl font-black [color:var(--text-main)] flex items-center gap-3">
            <Sparkles className="w-7 h-7 text-[#E91E8C]" />
            Khởi Tạo Truyện Mới
          </h1>
          <p className="text-xs [color:var(--text-muted)] font-bold uppercase tracking-[0.25em] mt-1">
            Nebula Core • Thêm mới tác phẩm vào hệ thống
          </p>
        </div>

        <button
          onClick={handleSubmit}
          disabled={saving}
          className="flex items-center space-x-3 px-8 py-4 bg-[#E91E8C] text-white rounded-2xl font-black uppercase tracking-widest text-[11px] shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-105 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
        >
          {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
          <span>Đưa vào hệ thống</span>
        </button>
      </div>

      {/* Main Form Card */}
      <form
        className={`${cardCls} p-8 md:p-10 shadow-[0_8px_40px_rgba(233,30,140,0.06)] grid grid-cols-1 md:grid-cols-2 gap-10`}
        onSubmit={handleSubmit}
      >
        {/* Left Column */}
        <div className="space-y-6">

          <div className="space-y-2">
            <label className={labelCls}>
              Tên truyện <span className="text-[#E91E8C]">*</span>
            </label>
            <input
              type="text"
              value={novel.title}
              onChange={(e) => setNovel({ ...novel, title: e.target.value })}
              required
              placeholder="Nhập tên truyện..."
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className={labelCls}>Tác giả (Pilot)</label>
            <input
              type="text"
              value={novel.author}
              onChange={(e) => setNovel({ ...novel, author: e.target.value })}
              placeholder="Tên tác giả..."
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className={labelCls}>Thể loại chính (Category - Cách nhau bởi dấu phẩy)</label>
            <input
              type="text"
              value={novel.category}
              onChange={(e) => setNovel({ ...novel, category: e.target.value })}
              placeholder="Ví dụ: Hành động, Tiên Hiệp, Huyền Huyễn"
              className={`${inputCls} !text-[#E91E8C]`}
            />
          </div>

          <div className="space-y-2">
            <label className={labelCls}>Từ khóa tìm kiếm (Tags - Cách nhau bởi dấu phẩy)</label>
            <input
              type="text"
              value={novel.tags}
              onChange={(e) => setNovel({ ...novel, tags: e.target.value })}
              placeholder="Ví dụ: Action, Adventure, Fantasy, Overpowered"
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className={labelCls}>Tọa độ nguồn (Source URL - tùy chọn)</label>
            <input
              type="url"
              value={novel.sourceUrl}
              onChange={(e) => setNovel({ ...novel, sourceUrl: e.target.value })}
              placeholder="https://..."
              className={`${inputCls} !text-xs`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={labelCls}>Loại hình</label>
              <select
                value={novel.type}
                onChange={(e) => setNovel({ ...novel, type: Number(e.target.value) })}
                className={`${inputCls} cursor-pointer`}
              >
                <option value={0}>Novel (Truyện chữ)</option>
                <option value={1}>Manga (Truyện tranh)</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className={labelCls}>Trạng thái ban đầu</label>
              <select
                value={novel.status}
                onChange={(e) => setNovel({ ...novel, status: Number(e.target.value) })}
                className={`${inputCls} cursor-pointer`}
              >
                <option value={0}>Đang nạp dữ liệu (Ongoing)</option>
                <option value={1}>Hoàn thành (Completed)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className={labelCls}>Đường dẫn Ảnh bìa</label>
            <div className="relative group">
              <ImageIcon
                className="absolute left-5 top-1/2 -translate-y-1/2 text-[#E91E8C]/50 group-focus-within:text-[#E91E8C] transition-colors"
                size={18}
              />
              <input
                type="text"
                value={novel.coverImage}
                onChange={(e) => setNovel({ ...novel, coverImage: e.target.value })}
                placeholder="https://... (tùy chọn)"
                className={`${inputCls} !pl-12 !text-xs`}
              />
            </div>
          </div>
        </div>

        {/* Right Column */}
        <div className="space-y-6 flex flex-col">
          <div className="space-y-2 flex-1 flex flex-col">
            <label className={labelCls}>Nội dung tóm tắt (Description)</label>
            <textarea
              rows={9}
              value={novel.description}
              onChange={(e) => setNovel({ ...novel, description: e.target.value })}
              placeholder="Nhập tóm tắt cốt truyện, giới thiệu tác phẩm..."
              className={`${inputCls} !rounded-3xl !px-6 !py-6 flex-1 min-h-[180px] leading-relaxed resize-none`}
            />
          </div>

          <div
            className="p-6 rounded-3xl space-y-3 border"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-default)',
            }}
          >
            <div className="flex items-center space-x-2.5 text-[#E91E8C]">
              <Zap size={18} />
              <span className="text-[11px] font-black uppercase tracking-wider">Ghi chú tạo mới</span>
            </div>
            <p className="text-xs [color:var(--text-muted)] leading-relaxed">
              Truyện mới được tạo sẽ tự động được gán thẻ <strong className="text-[#E91E8C]">&quot;Đã phê duyệt&quot;</strong> với quyền Admin. Sau khi tạo xong, bạn có thể thiết lập thêm Tọa độ nguồn (Source URL) trong màn hình Chỉnh sửa để cắm Scanner AI đồng bộ tự động chương.
            </p>
          </div>
        </div>
      </form>
    </div>
  );
}
