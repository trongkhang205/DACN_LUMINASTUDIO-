"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  BookOpen,
  Users,
  Zap,
  ChevronRight,
  PlusCircle,
  ArrowLeft,
  Download,
  Compass,
  Sparkles,
  Menu,
  X,
} from "lucide-react";

const menuItems = [
  { name: "Dashboard", path: "/admin", icon: <LayoutGrid size={18} /> },
  { name: "Quản lý truyện", path: "/admin/novels", icon: <BookOpen size={18} /> },
  { name: "Dịch Manga AI", path: "/admin/manga-jobs", icon: <Sparkles size={18} /> },
  { name: "Duyệt truyện", path: "/admin/discovery", icon: <Compass size={18} /> },
  { name: "Nhập truyện", path: "/admin/importer", icon: <Download size={18} /> },
  { name: "Thống kê người dùng", path: "/admin/users", icon: <Users size={18} /> },
  { name: "Scanner AI", path: "/admin/scanner", icon: <Zap size={18} /> },
];

export function AdminSidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const sidebarContent = (onNavigate?: () => void) => (
    <div className="bg-white dark:bg-[#121627] border border-pink-100 dark:border-pink-500/20 rounded-[2.5rem] p-6 h-full flex flex-col shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
      <div className="mb-8 px-4 flex items-start justify-between">
        <div>
          <Link
            href="/"
            onClick={onNavigate}
            className="inline-flex items-center space-x-2 text-[#6B2D50] dark:text-slate-300 hover:text-[#E91E8C] transition-all mb-6 group"
          >
            <div className="w-8 h-8 rounded-full bg-[#FDF2F8] dark:bg-pink-500/10 flex items-center justify-center group-hover:bg-[#E91E8C]/10 group-hover:scale-110 border border-pink-100 dark:border-pink-500/25 transition-all">
              <ArrowLeft size={14} className="group-hover:-translate-x-0.5 transition-transform" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-[0.2em]">Quay lại</span>
          </Link>

          <h2 className="text-xs font-black text-[#E91E8C] uppercase tracking-[0.3em] italic">
            Lumina Core
          </h2>
          <p className="text-[10px] text-[#6B2D50] dark:text-slate-400 uppercase font-bold mt-1">
            Hệ thống quản trị truyện
          </p>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Đóng menu quản trị"
            className="lg:hidden w-9 h-9 rounded-xl bg-[#FDF2F8] dark:bg-slate-800 text-[#6B2D50] dark:text-slate-200 flex items-center justify-center cursor-pointer"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav aria-label="Điều hướng quản trị" className="flex-1 space-y-2 overflow-y-auto">
        {menuItems.map((item) => {
          const active = pathname === item.path;
          return (
            <Link
              key={item.path}
              href={item.path}
              onClick={onNavigate}
              className={`flex items-center justify-between p-4 rounded-2xl text-[11px] font-bold uppercase transition-all group ${
                active
                  ? "bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]"
                  : "text-[#6B2D50] dark:text-slate-300 hover:bg-[#FDF2F8] dark:hover:bg-pink-500/10 hover:text-[#E91E8C]"
              }`}
            >
              <div className="flex items-center space-x-4">
                {item.icon}
                <span className="tracking-widest">{item.name}</span>
              </div>
              {active && <ChevronRight size={14} />}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto pt-6 border-t border-pink-100 dark:border-pink-500/20">
        <Link
          href="/admin/novels/new"
          onClick={onNavigate}
          className="w-full flex items-center justify-center space-x-2 py-4 bg-[#FDF2F8] dark:bg-pink-500/10 border border-pink-200 dark:border-pink-500/30 text-[#E91E8C] rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] transition-all shadow-sm hover:shadow-[0_4px_12px_rgba(233,30,140,0.2)]"
        >
          <PlusCircle size={16} />
          <span>Thêm truyện mới</span>
        </Link>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile / Tablet Admin Top Controls (< lg) */}
      <div className="lg:hidden fixed top-4 left-4 z-[110] flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Mở menu quản trị"
          aria-expanded={mobileOpen}
          className="w-11 h-11 bg-white/95 dark:bg-[#121627]/95 backdrop-blur-xl border border-pink-200 dark:border-pink-500/30 rounded-2xl flex items-center justify-center text-[#E91E8C] shadow-[0_8px_24px_rgba(233,30,140,0.16)] active:scale-95 transition-all cursor-pointer"
        >
          <Menu size={20} />
        </button>
        <Link
          href="/"
          aria-label="Về trang chủ"
          className="w-11 h-11 bg-white/95 dark:bg-[#121627]/95 backdrop-blur-xl border border-pink-200 dark:border-pink-500/30 rounded-2xl flex items-center justify-center text-[#6B2D50] dark:text-slate-200 shadow-[0_8px_24px_rgba(233,30,140,0.12)] active:scale-95 transition-all"
        >
          <ArrowLeft size={18} />
        </Link>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu quản trị"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="w-[300px] max-w-[86vw] h-full p-3"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent(() => setMobileOpen(false))}
          </div>
        </div>
      )}

      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 py-10 sticky top-[100px] h-[calc(100vh-100px)]">
        {sidebarContent()}
      </aside>
    </>
  );
}
