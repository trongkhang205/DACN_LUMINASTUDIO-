"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BookOpen, Github, Mail, Lock, ArrowRight, Loader2, Sparkles, User } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const result = await signIn("credentials", {
        redirect: false,
        username,
        password,
      });

      if (result?.error) {
        setError("Tên đăng nhập hoặc mật khẩu không chính xác.");
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (err) {
      setError("Có lỗi hệ thống xảy ra.");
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
        {/* Dynamic Energy Particles */}
        <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(circle_at_center,rgba(233,30,140,0.08)_0%,transparent_70%)]" />
      </div>

      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1, ease: "easeOut" }}
        className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-0 relative z-10 rounded-[3rem] border shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
      >
        {/* Left Side: Visual / DNA Scanning simulated UI */}
        <div className="hidden lg:flex flex-col p-16 border-r relative overflow-hidden" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
           <div className="relative z-10 h-full flex flex-col justify-between">
              <div className="space-y-4">
                 <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-[#E91E8C]/10 rounded-xl flex items-center justify-center border border-[#E91E8C]/30 shadow-sm">
                       <Sparkles className="w-6 h-6 text-[#E91E8C]" />
                    </div>
                    <span className="text-xl font-black italic tracking-tighter uppercase font-display" style={{ color: 'var(--text-main)' }}>Gate 01 / Lumina</span>
                 </div>
                 <h3 className="text-4xl font-black leading-tight uppercase font-display italic" style={{ color: 'var(--text-main)' }}>Khởi chạy giao thức kết nối</h3>
              </div>

              <div className="relative group py-20">
                 {/* Biometric Scanning Animation */}
                 <div className="w-full aspect-square border-2 border-[#E91E8C]/20 rounded-full flex items-center justify-center relative">
                    <motion.div 
                      animate={{ rotate: 360 }}
                      transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
                      className="absolute inset-0 border-t-2 border-[#E91E8C] rounded-full"
                    />
                    <div className="w-[80%] h-[80%] border border-[#E91E8C]/10 rounded-full flex items-center justify-center">
                       <User className="w-24 h-24 text-[#E91E8C]/30 group-hover:text-[#E91E8C] transition-colors duration-1000" />
                    </div>
                    <motion.div 
                      animate={{ y: [0, 200, 0] }}
                      transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                      className="absolute top-0 left-0 right-0 h-1 bg-[#E91E8C] shadow-[0_0_20px_#E91E8C] z-20"
                    />
                 </div>
              </div>

              <div className="space-y-2">
                 <p className="text-[10px] font-black uppercase tracking-[0.4em]" style={{ color: 'var(--text-muted)' }}>System Status</p>
                 <div className="flex items-center space-x-4">
                    <div className="flex items-center space-x-2">
                       <div className="w-2 h-2 bg-emerald-500 rounded-full animate-ping" />
                       <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest">Verified Auth System</span>
                    </div>
                    <div className="w-px h-3 bg-pink-200" />
                    <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>Encrypted SSL 5.0</span>
                 </div>
              </div>
           </div>
           {/* Abstract Background shapes */}
           <div className="absolute top-[20%] right-[-10%] w-64 h-64 bg-[#E91E8C]/5 blur-[100px] rounded-full" />
        </div>

        {/* Right Side: Login Form */}
        <div className="p-12 md:p-16 lg:p-20 flex flex-col justify-center relative">
          <div className="relative z-10 space-y-10">
            <div className="space-y-3">
              <h2 className="text-4xl md:text-5xl font-black font-display tracking-tighter uppercase italic leading-none" style={{ color: 'var(--text-main)' }}>
                Truy cập <br /><span className="text-[#E91E8C]">Hạt nhân</span>
              </h2>
              <p className="font-bold uppercase text-[10px] tracking-[0.4em]" style={{ color: 'var(--text-muted)' }}>Lumina Galactic Terminal v4.0</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
              {error && (
                <motion.div 
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="p-4 bg-rose-500/10 text-rose-500 text-[10px] font-black uppercase tracking-widest rounded-2xl border border-rose-500/20 text-center shadow-sm"
                >
                  {error}
                </motion.div>
              )}

              <div className="space-y-5">
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-[0.3em] px-2 italic" style={{ color: 'var(--text-muted)' }}>Sector ID</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-6 py-4 border rounded-2xl focus:outline-none focus:border-[#E91E8C] transition-all font-bold text-base shadow-sm"
                      style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
                      placeholder="Username / Identity"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center px-2">
                    <label className="text-[10px] font-black uppercase tracking-[0.3em] italic" style={{ color: 'var(--text-muted)' }}>Access Key</label>
                    <Link href="#" className="text-[10px] font-black text-[#E91E8C] hover:opacity-80 transition-colors uppercase">Quên khóa?</Link>
                  </div>
                  <div className="relative">
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-6 py-4 border rounded-2xl focus:outline-none focus:border-[#E91E8C] transition-all font-bold text-base shadow-sm"
                      style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
                      placeholder="••••••••"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-5 bg-[#E91E8C] hover:bg-[#C01278] text-white rounded-2xl font-black uppercase tracking-[0.3em] text-[11px] shadow-[0_12px_32px_rgba(233,30,140,0.3)] transition-all active:scale-95 group flex items-center justify-center space-x-3 cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <span>Tiến vào quỹ đạo</span>
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-2 transition-transform duration-300" />
                  </>
                )}
              </button>

              <div className="relative py-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t" style={{ borderColor: 'var(--border-default)' }}></div>
                </div>
                <div className="relative flex justify-center text-[10px] font-black tracking-widest">
                  <span className="px-4" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}>OR CONNECT VIA</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => signIn("google", { callbackUrl: "/" })}
                className="w-full flex items-center justify-center space-x-4 py-4 border rounded-2xl font-bold text-sm transition-all active:scale-95 group cursor-pointer shadow-sm"
                style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
              >
                <img src="https://authjs.dev/img/providers/google.svg" className="w-5 h-5 group-hover:scale-110 transition-transform duration-300" alt="Google" />
                <span className="uppercase font-black text-[10px] tracking-widest">Google Galactic Account</span>
              </button>
            </form>

            <div className="pt-6 border-t text-center" style={{ borderColor: 'var(--border-default)' }}>
              <p className="font-bold uppercase text-[9px] tracking-[0.3em]" style={{ color: 'var(--text-muted)' }}>
                Chưa có thực thể?{" "}
                <Link href="/register" className="text-[#E91E8C] hover:underline transition-colors pb-1">Khởi tạo ID mới</Link>
              </p>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
