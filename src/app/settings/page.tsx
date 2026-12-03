"use client";

import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { useSession } from 'next-auth/react';
import { useState, useEffect } from 'react';
import { Settings, User, Headphones, Monitor, Type, Save, CheckCircle2, ShieldCheck, Zap, LayoutDashboard, Loader2, ChevronRight, Upload } from 'lucide-react';

import Link from 'next/link';
import { toast } from 'sonner';

export default function SettingsPage() {
  const { data: session, update } = useSession();
  const [saving, setSaving] = useState(false);
  const [voice, setVoice] = useState('vi-VN-Standard-A');
  const [autoPlay, setAutoPlay] = useState(false);
  const [theme, setTheme] = useState('light');
  const [fontSize, setFontSize] = useState(16);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  
  useEffect(() => {
    // Load from localStorage on mount
    const savedVoice = localStorage.getItem('lumina_voice');
    const savedAutoPlay = localStorage.getItem('lumina_autoplay');
    const savedTheme = localStorage.getItem('lumina_theme');
    const savedFontSize = localStorage.getItem('lumina_fontsize');

    if (savedVoice) setVoice(savedVoice);
    if (savedAutoPlay) setAutoPlay(savedAutoPlay === 'true');
    if (savedTheme) setTheme(savedTheme);
    if (savedFontSize) setFontSize(parseInt(savedFontSize));

    if (session) {
      if (!avatarUrl && (session.user as any)?.image) {
        setAvatarUrl((session.user as any).image);
      }
    }
  }, [session]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Tín hiệu từ chối: Năng lượng ảnh quá lớn (>5MB)");
      return;
    }

    setUploadingAvatar(true);
    const toastId = toast.loading("Đang đẩy dữ liệu lên máy chủ hệ thống...");
    
    try {
      const formData = new FormData();
      formData.append('file', file);
      
      const res = await fetch('/api/user/upload-avatar', {
         method: 'POST',
         body: formData
      });
      const data = await res.json();
      
      if (res.ok) {
         setAvatarUrl(data.url);
         toast.success("Tải ảnh thành công! Bạn có thể dán link khác hoặc bấm Lưu gốc để hoàn tất.", { id: toastId, icon: "✅" });
      } else {
         toast.error(data.error || "Lỗi giao thức upload", { id: toastId });
      }
    } catch (err) {
      toast.error("Lỗi giao tiếp máy chủ Core", { id: toastId });
    } finally {
      setUploadingAvatar(false);
      e.target.value = ''; // Reset input
    }
  };

  const handleSave = async () => {
    setSaving(true);
    
    // Save to localStorage
    localStorage.setItem('lumina_voice', voice);
    localStorage.setItem('lumina_autoplay', autoPlay.toString());
    localStorage.setItem('lumina_theme', theme);
    localStorage.setItem('lumina_fontsize', fontSize.toString());

    // Apply global theme immediately
    let activeTheme = theme;
    if (activeTheme === 'system') {
       activeTheme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    if (activeTheme === 'light') {
       document.documentElement.setAttribute('data-theme', 'light');
    } else {
       document.documentElement.setAttribute('data-theme', 'dark');
    }

    try {
      // Gọi API cập nhật thông tin user lên server
      const res = await fetch('/api/user/profile', {
         method: 'PUT',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ avatar: avatarUrl }),
      });

      if (res.ok) {
         // Yêu cầu Client refresh lại session mới nhất chứa avatar vừa được update
         await update({ image: avatarUrl });
         toast.success("Đã ghi nhận cấu hình cá nhân thành công!", { icon: "🛸" });
      } else {
         toast.error("Không thể cập nhật ảnh đại diện lên máy chủ.");
      }
    } catch (e) {
      toast.error("Lỗi giao tiếp với Core Server.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent relative selection:bg-nebula/30">
      {/* Galaxy Background Effects */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute top-[10%] left-[-10%] w-[40%] h-[40%] bg-nebula/10 blur-[120px] rounded-full animate-pulse" />
        <div className="absolute bottom-[10%] right-[-10%] w-[40%] h-[40%] bg-purple-600/10 blur-[120px] rounded-full animate-pulse delay-700" />
      </div>

      <Header />
      
      <main className="flex-1 pt-36 pb-20 relative z-10">
        <div className="max-w-4xl mx-auto px-6 lg:px-8">
          <div className="mb-12 flex items-center space-x-6">
            <div className="p-4 bg-nebula/10 rounded-[1.5rem] text-nebula border border-pink-100 shadow-3xl">
              <Settings className="w-10 h-10" />
            </div>
            <div>
              <h1 className="text-4xl md:text-5xl font-black text-[#1A0A14] italic font-display tracking-tighter uppercase">Cấu hình Hệ Thống</h1>
              <p className="text-[#9D5E7B] font-black uppercase tracking-[0.3em] text-[10px] mt-1">Tùy chỉnh tần số trải nghiệm của bạn</p>
            </div>
          </div>

          <div className="space-y-10">
            {/* Account Info */}
            <section className="glass-crystal rounded-[3.5rem] p-10 border border-pink-100/60 shadow-[0_8px_32px_rgba(233,30,140,0.06)] relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-64 h-64 bg-nebula/5 blur-[100px] rounded-full pointer-events-none" />
              <div className="flex items-center space-x-4 mb-8">
                <User className="w-6 h-6 text-nebula" />
                <h2 className="text-sm font-black text-[#9D5E7B] uppercase tracking-[0.4em]">Danh tính phi hành gia</h2>
              </div>
              <div className="flex flex-col md:flex-row md:items-center space-y-6 md:space-y-0 md:space-x-8 p-6 bg-[#FFF5F9] rounded-[2.5rem] border border-pink-100/80 relative z-10 w-full">
                {/* Avatar Upload Container */}
                <div 
                  className={`w-28 h-28 shrink-0 bg-nebula/10 rounded-[2.5rem] flex items-center justify-center text-4xl font-black text-nebula border border-nebula/20 shadow-2xl overflow-hidden relative group cursor-pointer transition-all ${uploadingAvatar ? 'animate-pulse opacity-50' : ''}`}
                  onClick={() => document.getElementById('avatar-upload')?.click()}
                >
                  <input 
                      id="avatar-upload" 
                      type="file" 
                      accept="image/png, image/jpeg, image/webp" 
                      className="hidden" 
                      onChange={handleAvatarUpload} 
                      disabled={uploadingAvatar}
                  />
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                  ) : (
                    session?.user?.name?.charAt(0).toUpperCase()
                  )}
                  {/* Hover Overlay */}
                  <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                     <Upload className="w-6 h-6 text-white mb-2" />
                     <span className="text-[9px] uppercase tracking-widest text-white font-bold">Tải lên mới</span>
                  </div>
                </div>
                <div className="flex-1 w-full space-y-3">
                  <div className="mb-3">
                    <p className="text-2xl font-black text-[#1A0A14] italic font-display uppercase tracking-tight">{session?.user?.name}</p>
                    <p className="text-xs text-[#9D5E7B] font-black uppercase tracking-widest mt-1">{session?.user?.email}</p>
                  </div>
                  <div>
                    <label className="block text-[9px] font-black text-[#9D5E7B] uppercase tracking-[0.3em] mb-2">Đường dẫn ảnh đại diện (URL)</label>
                    <input 
                      type="text" 
                      value={avatarUrl}
                      onChange={(e) => setAvatarUrl(e.target.value)}
                      className="w-full bg-white border border-pink-200 rounded-xl px-4 py-3 text-xs text-[#1A0A14] placeholder-pink-300 focus:outline-none focus:border-[#E91E8C] transition-all italic shadow-sm"
                      placeholder="Dán link ảnh (e.g. imgur, discord) vào đây làm avatar..."
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Admin Portal Shortcut (Only for Admins/Owners) */}
            {(session?.user as any)?.role >= 1 && (
              <section className="bg-nebula/90 rounded-[3.8rem] p-12 shadow-[0_0_50px_rgba(79,70,229,0.3)] text-white relative overflow-hidden group border border-white/20">
                <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10" />
                <div className="relative z-10">
                  <div className="flex items-center space-x-4 mb-8">
                    <div className="p-3 bg-white/10 rounded-2xl backdrop-blur-xl border border-white/20">
                      <ShieldCheck className="w-10 h-10 text-white" />
                    </div>
                    <div>
                        <h2 className="text-3xl font-black italic tracking-tighter uppercase font-display">Lumina <span className="text-slate-200">Cosmic</span> Command</h2>
                        <p className="text-slate-200 text-[10px] font-black uppercase tracking-[0.4em] mt-1">Cơ quan điều phối tối cao</p>
                    </div>
                  </div>
                  <p className="text-white/70 font-bold mb-10 max-w-md leading-relaxed text-sm">
                    Quyền hạn của bạn cho phép truy cập vào lõi điều hành của LuminaNovel. Hãy quản lý các thực thể và nội dung một cách cẩn trọng.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <Link href="/admin" className="flex items-center justify-between p-6 bg-white/10 hover:bg-white/20 backdrop-blur-xl border border-white/20 rounded-[1.8rem] transition-all group/btn shadow-2xl">
                      <div className="flex items-center space-x-4">
                        <LayoutDashboard className="w-6 h-6" />
                        <span className="font-black uppercase tracking-widest text-xs">Phòng Điều Khiển</span>
                      </div>
                      <ChevronRight className="w-5 h-5 group-hover/btn:translate-x-2 transition-transform" />
                    </Link>
                    <Link href="/admin/scanner" className="flex items-center justify-between p-6 bg-white/20 hover:bg-white/30 backdrop-blur-xl border border-white/30 rounded-[1.8rem] transition-all group/btn shadow-[0_0_30px_rgba(255,255,255,0.1)]">
                      <div className="flex items-center space-x-4">
                        <Zap className="w-6 h-6" />
                        <span className="font-black uppercase tracking-widest text-xs">Quét Tín Hiệu (Scanner)</span>
                      </div>
                      <ChevronRight className="w-5 h-5 group-hover/btn:translate-x-2 transition-transform" />
                    </Link>
                  </div>
                </div>
                {/* Decorative Elements */}
                <div className="absolute top-0 right-0 w-80 h-80 bg-white/10 rounded-full blur-[100px] -mr-40 -mt-40 animate-pulse" />
                <div className="absolute bottom-[-100px] left-[-100px] w-96 h-96 bg-purple-500/20 blur-[120px] rounded-full" />
              </section>
            )}

            {/* AI Voice Settings */}
            <section className="glass-crystal rounded-[3.5rem] p-10 border border-pink-100/60 shadow-[0_8px_32px_rgba(233,30,140,0.06)] relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-64 h-64 bg-purple-500/5 blur-[100px] rounded-full pointer-events-none" />
              <div className="flex items-center space-x-4 mb-8">
                <Headphones className="w-6 h-6 text-nebula" />
                <h2 className="text-sm font-black text-[#9D5E7B] uppercase tracking-[0.4em]">Truyền dẫn âm thanh AI</h2>
              </div>
              <div className="space-y-6">
                <div>
                  <label className="block text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.3em] mb-4">Lựa chọn Tần số Giọng nói</label>
                  <select 
                    value={voice}
                    onChange={(e) => setVoice(e.target.value)}
                    className="w-full p-5 bg-[#FFF5F9] border border-pink-200 rounded-2xl outline-none focus:border-[#E91E8C] text-[#1A0A14] font-bold uppercase tracking-widest text-xs appearance-none cursor-pointer hover:bg-[#FFF5F9]/80 transition-all shadow-sm"
                  >
                    <option value="vi-VN-HoaiAnNeural" className="bg-white text-[#1A0A14] border-none">Nữ - Miền Bắc (Hoài An)</option>
                    <option value="vi-VN-NamMinhNeural" className="bg-white text-[#1A0A14] border-none">Nam - Miền Bắc (Nam Minh)</option>
                    <option value="vi-VN-LanNhiNeural" className="bg-white text-[#1A0A14] border-none">Nữ - Miền Nam (Lan Nhi)</option>
                    <option value="vi-VN-LeMinhNeural" className="bg-white text-[#1A0A14] border-none">Nam - Miền Nam (Lê Minh)</option>
                  </select>
                </div>
                <div className="flex items-center justify-between p-6 bg-[#FFF5F9] rounded-[2rem] border border-pink-100 shadow-inner">
                  <div>
                    <p className="font-black text-[#1A0A14] italic font-display uppercase tracking-tight">Tự động phát</p>
                    <p className="text-[10px] text-[#9D5E7B] font-bold uppercase tracking-wider mt-1">Kích hoạt audio khi tiếp cận chương mới</p>
                  </div>
                  <button
                    onClick={() => setAutoPlay(!autoPlay)}
                    className={`relative inline-flex h-8 w-14 items-center rounded-full transition-all duration-500 focus:outline-none shadow-md border border-pink-200/50 ${
                        autoPlay ? 'bg-[#E91E8C]' : 'bg-pink-100'
                    }`}
                  >
                    <span className={`inline-block h-6 w-6 transform rounded-full bg-white transition-transform duration-500 shadow-[0_0_15px_rgba(255,255,255,0.4)] ${autoPlay ? 'translate-x-7' : 'translate-x-1'}`} />
                  </button>
                </div>
              </div>
            </section>

            {/* Display Settings */}
            <section className="glass-crystal rounded-[3.5rem] p-10 border border-pink-100/60 shadow-[0_8px_32px_rgba(233,30,140,0.06)] relative overflow-hidden group">
              <div className="flex items-center space-x-4 mb-8">
                <Type className="w-6 h-6 text-nebula" />
                <h2 className="text-sm font-black text-[#9D5E7B] uppercase tracking-[0.4em]">Quang phổ & Hiển thị</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="p-6 bg-[#FFF5F9] rounded-[2rem] border border-pink-100 shadow-inner">
                  <label className="block text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.3em] mb-4 text-center">Tông màu (Theme)</label>
                  <div className="flex space-x-3">
                    {['light', 'dark', 'system'].map((t) => (
                      <button
                        key={t}
                        onClick={() => setTheme(t)}
                        className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                          theme === t 
                           ? 'bg-[#E91E8C] text-white shadow-[0_4px_12px_rgba(233,30,140,0.2)] border border-[#E91E8C]' 
                           : 'bg-white text-[#9D5E7B] border border-pink-200 hover:bg-[#FFF5F9] hover:text-[#E91E8C]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="p-6 bg-[#FFF5F9] rounded-[2rem] border border-pink-100 shadow-inner">
                  <label className="block text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.3em] mb-4 text-center">Cỡ chữ (Scale)</label>
                  <div className="flex items-center justify-between px-4">
                    <button onClick={() => setFontSize(Math.max(14, fontSize-2))} className="w-10 h-10 rounded-xl bg-white border border-pink-200 flex items-center justify-center font-bold text-[#E91E8C] hover:bg-[#FFF5F9] transition-all shadow-sm">-</button>
                    <div className="flex flex-col items-center">
                       <span className="font-black text-nebula text-xl font-display italic leading-none">{fontSize}</span>
                       <span className="text-[8px] font-black text-[#9D5E7B] uppercase tracking-widest">Pixel</span>
                    </div>
                    <button onClick={() => setFontSize(Math.min(32, fontSize+2))} className="w-10 h-10 rounded-xl bg-white border border-pink-200 flex items-center justify-center font-bold text-[#E91E8C] hover:bg-[#FFF5F9] transition-all shadow-sm">+</button>
                  </div>
                </div>
              </div>
            </section>

            {/* Save Button */}
            <div className="pt-8 flex justify-center">
              <button
                onClick={handleSave}
                disabled={saving}
                className="group relative px-20 py-6 bg-[#E91E8C] text-white font-black uppercase tracking-[0.4em] text-xs rounded-[2.5rem] hover:bg-[#C01278] hover:scale-105 transition-all shadow-[0_12px_40px_rgba(233,30,140,0.25)] active:scale-95 disabled:bg-pink-300 overflow-hidden"
              >
                <div className="absolute inset-0 bg-white opacity-0 group-hover:opacity-10 transition-opacity" />
                {saving ? (
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-white" />
                ) : (
                  <div className="flex items-center space-x-4">
                    <Save className="w-5 h-5 text-white" />
                    <span>Xác nhận giao thức lưu trữ</span>
                  </div>
                )}
              </button>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
