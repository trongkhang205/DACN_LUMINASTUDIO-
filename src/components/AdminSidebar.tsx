"use client";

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

  return (
    <aside className="hidden lg:block w-72 shrink-0 py-10 sticky top-[100px] h-[calc(100vh-100px)]">
      <div className="bg-white border border-pink-100 rounded-[2.5rem] p-6 h-full flex flex-col shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
        <div className="mb-10 px-4">
          <Link
            href="/"
            className="inline-flex items-center space-x-2 text-[#9D5E7B] hover:text-[#E91E8C] transition-all mb-8 group"
          >
            <div className="w-8 h-8 rounded-full bg-[#FDF2F8] flex items-center justify-center group-hover:bg-[#E91E8C]/10 group-hover:scale-110 border border-pink-100 transition-all">
              <ArrowLeft size={14} className="group-hover:-translate-x-0.5 transition-transform" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-[0.2em]">Quay lại</span>
          </Link>
          
          <h2 className="text-xs font-black text-[#E91E8C] uppercase tracking-[0.3em] italic">
            Nebula Core
          </h2>
          <p className="text-[9px] text-[#9D5E7B] uppercase font-bold mt-1">
            Hệ thống quản trị truyện
          </p>
        </div>

        <nav className="flex-1 space-y-2">
          {menuItems.map((item) => (
            <Link
              key={item.path}
              href={item.path}
              className={`flex items-center justify-between p-4 rounded-2xl text-[11px] font-bold uppercase transition-all group ${
                pathname === item.path
                  ? "bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]"
                  : "text-[#9D5E7B] hover:bg-[#FDF2F8] hover:text-[#E91E8C]"
              }`}
            >
              <div className="flex items-center space-x-4">
                {item.icon}
                <span className="tracking-widest">{item.name}</span>
              </div>
              {pathname === item.path && <ChevronRight size={14} />}
            </Link>
          ))}
        </nav>

        <div className="mt-auto pt-6 border-t border-pink-100">
          <Link
            href="/admin/novels/new"
            className="w-full flex items-center justify-center space-x-2 py-4 bg-[#FDF2F8] border border-pink-200 text-[#E91E8C] rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] transition-all shadow-sm hover:shadow-[0_4px_12px_rgba(233,30,140,0.2)]"
          >
            <PlusCircle size={16} />
            <span>Thêm truyện mới</span>
          </Link>
        </div>
      </div>
    </aside>
  );
}
