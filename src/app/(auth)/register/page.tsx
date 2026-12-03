"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BookOpen, User, Mail, Lock, ArrowRight, Loader2, CheckCircle2, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function RegisterPage() {
  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: ""
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    if (formData.password !== formData.confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      setIsLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData)
      });

      const data = await res.json();

      if (res.ok) {
        setSuccess(true);
        setTimeout(() => router.push("/login"), 3000);
      } else {
        setError(data.message || "Có lỗi xảy ra khi đăng ký.");
      }
    } catch (err) {
      setError("Lỗi kết nối máy chủ.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-6 lg:p-12 overflow-hidden selection:bg-nebula/30" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Cinematic Background Layer */}
      <div className="fixed inset-0 z-0">
        <div
          className="absolute inset-0 bg-gradient-to-br from-pink-100 via-white to-purple-100 opacity-60"
        />
        <div className="absolute inset-0 backdrop-blur-sm" style={{ backgroundColor: 'var(--bg-page)', opacity: 0.93 }} />
        <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(circle_at_center,rgba(139,92,246,0.1)_0%,transparent_70%)]" />
      </div>

      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1, ease: "easeOut" }}
        className="w-full max-w-6xl relative z-10 rounded-[3rem] border shadow-2xl overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
      >
        <AnimatePresence mode="wait">
          {success ? (
            <motion.div 
              key="success"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-32 text-center"
            >
               <div className="w-24 h-24 bg-emerald-500/20 rounded-[2.5rem] border border-emerald-500/30 flex items-center justify-center mx-auto mb-10 shadow-emerald-500/20 shadow-2xl">
                  <CheckCircle2 className="w-12 h-12 text-emerald-400" />
               </div>
               <h2 className="text-5xl font-black text-white italic font-display uppercase tracking-tight mb-4">Mạng lưới đã ghi nhận</h2>
               <p className="text-slate-500 font-bold uppercase tracking-[0.4em] text-xs">Đang chuyển hướng đến cổng Gate 01...</p>
               <div className="mt-12 flex justify-center"><Loader2 className="w-8 h-8 text-nebula animate-spin" /></div>
            </motion.div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2">
              {/* Left: Branding & Mission */}
              <div className="hidden lg:flex flex-col p-20 bg-white/[0.02] border-r border-white/5 justify-between relative">
                <div className="relative z-10 space-y-8">
                   <div className="flex items-center space-x-4">
                      <div className="w-12 h-12 bg-white text-black rounded-2xl flex items-center justify-center shadow-xl">
                         <BookOpen className="w-7 h-7" />
                      </div>
                      <span className="text-2xl font-black text-white italic tracking-tighter uppercase font-display">Initialization Protocol</span>
                   </div>
                   <h1 className="text-6xl font-black text-white leading-[0.85] uppercase italic font-display">Tạo lập <br /><span className="text-gradient-nebula">Tâm Trí Mới</span></h1>
                   <p className="text-slate-500 text-sm font-bold uppercase tracking-[0.5em] leading-loose">Khởi tạo ID tại Trạm Lumina. <br />Khám phá tri thức vũ trụ.</p>
                </div>

                <div className="relative z-10 space-y-6">
                   <div className="flex items-center space-x-6 p-6 rounded-3xl bg-nebula/5 border border-nebula/10">
                      <Sparkles className="w-8 h-8 text-nebula" />
                      <div className="flex-1">
                         <p className="text-[10px] font-black text-white uppercase tracking-widest mb-1">Dịch thuật AI Đa dải</p>
                         <p className="text-[9px] text-slate-500 font-bold uppercase tracking-widest">Tương đương 120 ngôn ngữ thiên hà</p>
                      </div>
                   </div>
                   <div className="flex items-center space-x-6 p-6 rounded-3xl bg-white/[0.02] border border-white/5">
                      <Lock className="w-8 h-8 text-slate-600" />
                      <div className="flex-1">
                         <p className="text-[10px] font-black text-white uppercase tracking-widest mb-1">Mã hóa Sinh trắc học</p>
                         <p className="text-[9px] text-slate-500 font-bold uppercase tracking-widest">Bảo mật đa tầng thực thể</p>
                      </div>
                   </div>
                </div>
                {/* Visual Decoration */}
                <div className="absolute bottom-[-10%] left-[-10%] w-96 h-96 bg-nebula/5 blur-[120px] rounded-full pointer-events-none" />
              </div>

              {/* Right: Registration Form */}
              <div className="p-12 md:p-16 lg:p-20 relative">
                 <div className="relative z-10 space-y-12">
                   <div className="space-y-4">
                      <h2 className="text-4xl font-black font-display tracking-tighter uppercase italic text-white">Khởi tạo <span className="text-gradient-nebula">ID Thực thể</span></h2>
                      <p className="text-slate-500 font-black uppercase text-[10px] tracking-[0.5em]">Gate 01 Registration Terminal</p>
                   </div>

                   <form onSubmit={handleSubmit} className="space-y-6">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                           <label className="text-[10px] font-black text-slate-600 uppercase tracking-[0.3em] pl-2 italic">User Identity</label>
                           <input 
                              type="text" required
                              value={formData.username}
                              onChange={(e) => setFormData({...formData, username: e.target.value})}
                              className="w-full px-6 py-4 bg-black/40 border border-white/5 rounded-2xl focus:border-nebula outline-none font-bold text-white transition-all shadow-inner"
                              placeholder="Name"
                           />
                        </div>
                        <div className="space-y-2">
                           <label className="text-[10px] font-black text-slate-600 uppercase tracking-[0.3em] pl-2 italic">Comm Link (Email)</label>
                           <input 
                              type="email" required
                              value={formData.email}
                              onChange={(e) => setFormData({...formData, email: e.target.value})}
                              className="w-full px-6 py-4 bg-black/40 border border-white/5 rounded-2xl focus:border-nebula outline-none font-bold text-white transition-all shadow-inner"
                              placeholder="Email"
                           />
                        </div>
                      </div>

                      <div className="space-y-2">
                         <label className="text-[10px] font-black text-slate-600 uppercase tracking-[0.3em] pl-2 italic">Access Key (Password)</label>
                         <input 
                            type="password" required
                            value={formData.password}
                            onChange={(e) => setFormData({...formData, password: e.target.value})}
                            className="w-full px-6 py-5 bg-black/40 border border-white/5 rounded-2xl focus:border-nebula outline-none font-bold text-white transition-all shadow-inner"
                            placeholder="••••••••"
                         />
                      </div>

                      <div className="space-y-2">
                         <label className="text-[10px] font-black text-slate-600 uppercase tracking-[0.3em] pl-2 italic">Confirm Key</label>
                         <input 
                            type="password" required
                            value={formData.confirmPassword}
                            onChange={(e) => setFormData({...formData, confirmPassword: e.target.value})}
                            className="w-full px-6 py-5 bg-black/40 border border-white/5 rounded-2xl focus:border-nebula outline-none font-bold text-white transition-all shadow-inner"
                            placeholder="••••••••"
                         />
                      </div>

                      <button
                         type="submit"
                         disabled={isLoading}
                         className="w-full py-6 bg-white text-slate-950 rounded-[2rem] font-black uppercase tracking-[0.4em] text-[11px] shadow-3xl hover:bg-nebula hover:text-white transition-all active:scale-95 group flex items-center justify-center space-x-4"
                      >
                         {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                           <>
                             <span>Phát hành thực thể</span>
                             <ArrowRight className="w-5 h-5 group-hover:translate-x-3 transition-transform duration-500" />
                           </>
                         )}
                      </button>
                   </form>

                   <div className="pt-10 border-t border-white/5 text-center">
                      <p className="text-slate-600 font-bold uppercase text-[9px] tracking-[0.3em]">
                        Đã có thẻ căn cước?{" "}
                        <Link href="/login" className="text-nebula hover:text-white transition-colors border-b border-nebula/30 pb-1">Đến Gate 01</Link>
                      </p>
                   </div>
                 </div>
              </div>
            </div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
