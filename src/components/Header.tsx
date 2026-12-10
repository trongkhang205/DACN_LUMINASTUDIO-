"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { Search, X, Languages, LogOut, LayoutDashboard, Bookmark, History, ShieldCheck, BookOpen, Users, Zap, Trophy, Compass, Library, Sparkles, Sun, Moon } from "lucide-react";
import { useSession, signOut, signIn } from "next-auth/react";
import { motion, AnimatePresence } from "framer-motion";

const NAV_LINKS = [
  { label: "Khám phá", href: "/", icon: Compass },
  { label: "Xếp hạng", href: "/ranking", icon: Trophy },
  { label: "Thể loại", href: "/genre/all", icon: BookOpen },
  { label: "Thư viện", href: "/library", icon: Library },
  { label: "Dịch thuật", href: "/translate", icon: Languages },
];

export function Header() {
  const { data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
  }, []);

  const handleSearchKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchQuery.trim().length > 0) {
      setShowMobileSearch(false);
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  }, [router, searchQuery]);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    handleResize();
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleResize, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Khởi tạo theme — kiểm tra cả DOM class, data-theme và localStorage
  useEffect(() => {
    const checkIsDark = (): boolean => {
      if (typeof document === 'undefined') return false;
      const root = document.documentElement;
      if (root.classList.contains('dark')) return true;
      if (root.getAttribute('data-theme') === 'dark') return true;
      if (root.classList.contains('light') || root.getAttribute('data-theme') === 'light') return false;
      const saved = localStorage.getItem('lumina_theme') || localStorage.getItem('theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return false; // Mặc định light
    };

    queueMicrotask(() => setTheme(checkIsDark() ? 'dark' : 'light'));

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const t = detail?.activeTheme || detail?.theme;
      if (t === 'dark' || t === 'light') setTheme(t);
      else setTheme(checkIsDark() ? 'dark' : 'light');
    };
    window.addEventListener('lumina-theme-change', handler);

    const obs = new MutationObserver(() => {
      queueMicrotask(() => setTheme(checkIsDark() ? 'dark' : 'light'));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    return () => {
      window.removeEventListener('lumina-theme-change', handler);
      obs.disconnect();
    };
  }, []);

  const handleToggleTheme = () => {
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(newTheme);
    localStorage.setItem('lumina_theme', newTheme);
    localStorage.setItem('theme', newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
    if (newTheme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }
    window.dispatchEvent(new CustomEvent('lumina-theme-change', { detail: { theme: newTheme, activeTheme: newTheme } }));
  };

  // Đóng menu khi click ngoài
  useEffect(() => {
    const close = (e: MouseEvent) => {
      const target = e.target as Element;
      if (!target.closest('#user-menu-wrapper')) setShowUserMenu(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const isAdmin = session?.user ? ((session.user as any).role >= 1) : false;

  const adminMenuItems = [
    { name: 'Dashboard',       path: '/admin',         icon: <LayoutDashboard size={16} /> },
    { name: 'Quản lý truyện',  path: '/admin/novels',  icon: <BookOpen size={16} /> },
    { name: 'Thành viên',      path: '/admin/users',   icon: <Users size={16} /> },
    { name: 'Scanner AI',      path: '/admin/scanner', icon: <Zap size={16} /> },
  ];

  const isDark = theme === 'dark';

  const isFloatingDesktop = scrolled && !isMobile;

  return (
    <div className={`fixed z-[1000] transition-[top,left,right] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] flex flex-col ${
      isFloatingDesktop ? 'top-4 left-4 md:left-[3%] items-start pointer-events-none' : 'top-0 left-0 right-0 items-center pointer-events-none'
    }`}>
      <motion.header
        drag={isFloatingDesktop}
        dragMomentum={true}
        whileDrag={{ scale: 1.03, cursor: 'grabbing' }}
        style={{
          borderColor: isDark ? 'rgba(236,72,153,0.20)' : '#FCE7F3',
        }}
        className={`lumina-header-bar pointer-events-auto transition-[width,padding,margin,border-radius,transform] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] flex items-center justify-between backdrop-blur-2xl ${
          isFloatingDesktop
            ? 'scrolled w-auto gap-3 border rounded-full px-3 py-2 cursor-grab active:cursor-grabbing border-pink-200 dark:border-pink-500/20'
            : 'w-full px-3.5 sm:px-6 lg:px-[5%] py-3 sm:py-4 border-b border-pink-100 dark:border-pink-500/20'
        }`}
      >

        {/* Logo */}
        <Link href="/" prefetch={false} className="flex items-center group shrink-0">
          <div
            style={{
              borderColor: isDark ? 'rgba(236,72,153,0.30)' : '#FBCFE8',
              backgroundColor: isDark ? 'rgba(236,72,153,0.12)' : '#FDF2F8',
            }}
            className={`lumina-header-logo-box transition-transform duration-200 border border-pink-200 dark:border-pink-500/30 flex items-center justify-center overflow-hidden group-hover:scale-105 ${
              isFloatingDesktop ? 'w-9 h-9 rounded-full' : 'w-9 h-9 sm:w-11 sm:h-11 rounded-xl'
            }`}
          >
            <img src="/logo.png" alt="LuminaNovel" className="w-full h-full object-cover" />
          </div>
          <span
            style={{ color: isDark ? '#F8FAFC' : '#000000' }}
            className={`font-black uppercase italic tracking-tighter ${isFloatingDesktop ? 'hidden' : 'ml-2 sm:ml-3 text-sm sm:text-lg'}`}
          >
            Lumina<span className="text-[#E91E8C]">Novel</span>
          </span>
        </Link>

        {/* Nav Links — chỉ hiện khi full mode */}
        {!isFloatingDesktop && (
          <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 shrink-0">
            {NAV_LINKS.map((link) => {
              const isActive = pathname === link.href || (link.href !== '/' && pathname.startsWith(link.href));
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  prefetch={false}
                  style={{
                    color: isActive ? '#E91E8C' : (isDark ? '#94A3B8' : '#9D5E7B'),
                    backgroundColor: isActive
                      ? (isDark ? 'rgba(236,72,153,0.12)' : '#FDF2F8')
                      : 'transparent',
                  }}
                  className={`relative whitespace-nowrap px-3 xl:px-3.5 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider transition-colors duration-150 hover:text-[#E91E8C] ${
                    isDark ? 'hover:bg-[rgba(236,72,153,0.12)]' : 'hover:bg-[#FDF2F8]'
                  }`}
                >
                  {link.label}
                  {isActive && (
                    <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-[#E91E8C] rounded-full" />
                  )}
                </Link>
              );
            })}
          </nav>
        )}

        {/* Search Bar */}
        <div className={`hidden md:flex transition-[width] duration-300 ${isFloatingDesktop ? 'w-44 ml-2' : 'w-52 xl:w-72 mx-2 xl:mx-4'}`}>
          <div className="relative w-full group">
            <Search
              size={scrolled ? 13 : 15}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D4B8C8] dark:text-[#475569] group-focus-within:text-[#E91E8C] transition-colors"
            />
            <input
              type="text"
              id="global-search"
              value={searchQuery}
              onChange={handleSearchChange}
              onKeyDown={handleSearchKeyDown}
              autoComplete="off"
              placeholder={scrolled ? "Tìm kiếm..." : "Tìm truyện yêu thích..."}
              style={{
                borderColor: isDark ? 'rgba(236,72,153,0.25)' : '#FCE7F3',
                backgroundColor: isDark ? 'rgba(2,6,23,0.6)' : '#FDF2F8',
                color: isDark ? '#E2E8F0' : '#1A0A14',
              }}
              className={`lumina-header-search w-full border border-pink-100 dark:border-pink-500/25 focus:outline-none focus:border-[#E91E8C]/50 focus:shadow-[0_0_0_3px_rgba(233,30,140,0.08)] transition-all placeholder:text-[#64748B] ${
                scrolled
                  ? 'rounded-full py-2 pl-10 pr-4 text-[11px]'
                  : 'rounded-2xl py-2.5 pl-11 pr-5 text-xs'
              }`}
            />
          </div>
        </div>

        {/* Auth Actions & Studio */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 z-50">

          {/* Mobile Search Toggle */}
          <button
            type="button"
            onClick={() => setShowMobileSearch((prev) => !prev)}
            aria-label={showMobileSearch ? "Đóng tìm kiếm" : "Mở tìm kiếm"}
            style={{
              borderColor: isDark ? 'rgba(236,72,153,0.25)' : '#FBCFE8',
              backgroundColor: isDark ? 'rgba(236,72,153,0.08)' : '#FDF2F8',
              color: isDark ? '#F8FAFC' : '#6B2D50',
            }}
            className="md:hidden w-9 h-9 rounded-xl border flex items-center justify-center lumina-press cursor-pointer"
          >
            {showMobileSearch ? <X size={16} /> : <Search size={16} />}
          </button>

          {/* Nút Lumina Studio */}
          <Link
            href="/studio"
            prefetch={false}
            onClick={() => {
              try {
                sessionStorage.removeItem("lumina_studio_scanned");
                sessionStorage.removeItem("lumina_studio_standalone");
                localStorage.removeItem("lumina_studio_standalone");
              } catch (_) {}
            }}
            style={{
              borderColor: isDark ? 'rgba(236,72,153,0.35)' : '#FBCFE8',
              backgroundColor: isDark ? 'rgba(236,72,153,0.10)' : 'rgba(236,72,153,0.07)',
              color: isDark ? '#F472B6' : '#E91E8C',
            }}
            className={`lumina-header-studio-btn hidden sm:flex items-center gap-1.5 font-black uppercase tracking-wider border border-pink-200 dark:border-pink-500/35 rounded-2xl lumina-press shadow-sm hover:shadow-[0_4px_16px_rgba(233,30,140,0.22)] hover:bg-[rgba(236,72,153,0.18)] ${
              isFloatingDesktop ? 'px-3 py-1.5 text-[10px]' : 'px-3.5 py-2 text-[11px]'
            }`}
            title="Mở Lumina Studio dịch truyện tranh"
          >
            <Sparkles size={isFloatingDesktop ? 13 : 15} className="text-[#E91E8C]" />
            <span className="hidden md:inline">Lumina</span>
            <span>Studio</span>
          </Link>

          {session ? (
            <div className="relative shrink-0" id="user-menu-wrapper">
              <button
                onClick={() => setShowUserMenu(!showUserMenu)}
                style={{
                  backgroundColor: isAdmin
                    ? 'rgba(236,72,153,0.12)'
                    : (isDark ? 'rgba(15,23,42,0.8)' : '#FDF2F8'),
                  borderColor: isAdmin
                    ? 'rgba(236,72,153,0.35)'
                    : (isDark ? 'rgba(236,72,153,0.20)' : '#FBCFE8'),
                }}
                className={`flex items-center transition-all border ${
                  scrolled ? 'gap-2 p-1.5 pr-3 rounded-full' : 'gap-3 p-1.5 pr-4 rounded-2xl'
                }`}
              >
                <div className={`flex items-center justify-center text-white font-black shadow-sm transition-all overflow-hidden ${
                  scrolled ? 'w-7 h-7 rounded-full' : 'w-9 h-9 rounded-xl'
                } ${isAdmin ? 'bg-[#E91E8C]' : 'bg-gradient-to-br from-[#E91E8C] to-[#F472B6]'}`}>
                  {(session.user as any)?.image ? (
                    <img src={(session.user as any).image} alt="Avatar" className="w-full h-full object-cover" />
                  ) : isAdmin ? (
                    <ShieldCheck size={scrolled ? 13 : 18} />
                  ) : (
                    <span className="text-xs font-black">{session.user?.name?.[0] || "U"}</span>
                  )}
                </div>
                <div className="hidden sm:flex flex-col items-start justify-center leading-none">
                  {!scrolled && (
                    <span
                      style={{ color: isDark ? '#F8FAFC' : '#1A0A14' }}
                      className="text-[10px] font-black uppercase tracking-widest"
                    >
                      {session.user?.name?.split(' ')[0]}
                    </span>
                  )}
                  {isAdmin && (
                    <span className={`font-black text-[#E91E8C] uppercase tracking-widest ${scrolled ? 'text-[8px]' : 'text-[7px] mt-0.5'}`}>
                      Owner{scrolled ? '' : ' Mode'}
                    </span>
                  )}
                </div>
              </button>

              <AnimatePresence>
                {showUserMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={{ duration: 0.2 }}
                    style={{
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      borderColor: isDark ? 'rgba(236,72,153,0.20)' : '#FCE7F3',
                      boxShadow: isDark
                        ? '0 20px 60px rgba(0,0,0,0.6)'
                        : '0 20px 60px rgba(233,30,140,0.15)',
                      width: '272px',
                    }}
                    className="absolute top-full right-0 mt-3 border rounded-3xl p-5 backdrop-blur-xl z-[1100]"
                  >
                    <div className="space-y-4">

                      {/* Admin Section */}
                      {isAdmin && (
                        <div className="space-y-1">
                          <p
                            style={{ color: isDark ? '#475569' : '#C4A0B8' }}
                            className="text-[9px] font-black uppercase tracking-[0.3em] px-2 mb-3"
                          >
                            Core Modulator
                          </p>
                          {adminMenuItems.map((item) => (
                            <Link
                              key={item.path}
                              href={item.path}
                              prefetch={false}
                              onClick={() => setShowUserMenu(false)}
                              style={{ color: isDark ? '#94A3B8' : '#9D5E7B' }}
                              className="flex items-center gap-3 p-2.5 hover:bg-[rgba(236,72,153,0.08)] hover:text-[#E91E8C] rounded-xl transition-all group"
                            >
                              <div
                                style={{
                                  backgroundColor: isDark ? 'rgba(236,72,153,0.10)' : '#FDF2F8',
                                  color: '#E91E8C',
                                }}
                                className="p-2 rounded-lg group-hover:bg-[#E91E8C] group-hover:text-white transition-all"
                              >
                                {item.icon}
                              </div>
                              <span className="text-[10px] font-black uppercase tracking-widest">{item.name}</span>
                            </Link>
                          ))}
                          <div
                            style={{ backgroundColor: isDark ? 'rgba(236,72,153,0.12)' : '#FCE7F3' }}
                            className="h-px my-3"
                          />
                        </div>
                      )}

                      {/* User Section */}
                      <div className="space-y-1">
                        <p
                          style={{ color: isDark ? '#475569' : '#C4A0B8' }}
                          className="text-[9px] font-black uppercase tracking-[0.3em] px-2 mb-3"
                        >
                          Tài khoản
                        </p>
                        {[
                          { href: '/library', icon: <Bookmark size={16} />, label: 'Tủ sách' },
                          { href: '/history', icon: <History size={16} />, label: 'Lịch sử' },
                          { href: '/settings', icon: <Users size={16} />, label: 'Hồ sơ & Cài đặt' },
                        ].map((item) => (
                          <Link
                            key={item.href}
                            href={item.href}
                            prefetch={false}
                            onClick={() => setShowUserMenu(false)}
                            style={{ color: isDark ? '#94A3B8' : '#9D5E7B' }}
                            className="flex items-center gap-3 p-2.5 hover:bg-[rgba(236,72,153,0.08)] hover:text-[#E91E8C] rounded-xl transition-all"
                          >
                            {item.icon}
                            <span className="text-[10px] font-black uppercase tracking-widest">{item.label}</span>
                          </Link>
                        ))}
                      </div>

                      <div
                        style={{ borderColor: isDark ? 'rgba(236,72,153,0.15)' : '#FCE7F3' }}
                        className="pt-2 border-t"
                      >
                        <button
                          onClick={() => signOut()}
                          className="w-full flex items-center gap-3 p-2.5 hover:bg-red-500/10 text-red-400 rounded-xl transition-all"
                        >
                          <LogOut size={16} />
                          <span className="text-[10px] font-black uppercase tracking-widest">Đăng xuất</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <button
              onClick={() => signIn()}
              className={`btn-primary lumina-press ${isFloatingDesktop ? 'px-5 py-2 text-[10px] rounded-full' : 'px-4 sm:px-7 py-2 sm:py-2.5 text-[10px] sm:text-[11px]'}`}
            >
              Đăng nhập
            </button>
          )}

          {/* Nút Theme Toggle */}
          <button
            onClick={handleToggleTheme}
            style={{
              borderColor: isDark ? 'rgba(236,72,153,0.25)' : '#FBCFE8',
              backgroundColor: isDark ? 'rgba(236,72,153,0.08)' : '#FDF2F8',
              color: isDark ? '#94A3B8' : '#9D5E7B',
            }}
            className={`lumina-header-theme-toggle flex items-center justify-center lumina-press border border-pink-200 dark:border-pink-500/25 hover:border-[#E91E8C]/40 hover:text-[#E91E8C] cursor-pointer ${
              isFloatingDesktop ? 'w-8 h-8 rounded-full' : 'w-9 h-9 rounded-xl'
            }`}
            title={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
          >
            {isDark ? <Sun size={isFloatingDesktop ? 14 : 16} /> : <Moon size={isFloatingDesktop ? 14 : 16} />}
          </button>
        </div>
      </motion.header>

      {/* Mobile Slide-Down Search Bar */}
      <AnimatePresence>
        {showMobileSearch && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="md:hidden pointer-events-auto w-full px-3.5 py-2.5 border-b backdrop-blur-xl"
            style={{
              backgroundColor: isDark ? 'rgba(11, 13, 23, 0.96)' : 'rgba(255, 255, 255, 0.96)',
              borderColor: isDark ? 'rgba(236, 72, 153, 0.20)' : '#FCE7F3',
            }}
          >
            <div className="relative flex items-center gap-2">
              <Search size={15} className="absolute left-3.5 text-[#E91E8C] pointer-events-none" />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={handleSearchChange}
                onKeyDown={handleSearchKeyDown}
                placeholder="Tìm tên truyện, tác giả..."
                style={{
                  borderColor: isDark ? 'rgba(236,72,153,0.25)' : '#FBCFE8',
                  backgroundColor: isDark ? '#161B30' : '#FDF2F8',
                  color: isDark ? '#F8FAFC' : '#1A0A14',
                }}
                className="flex-1 min-h-[42px] pl-10 pr-4 py-2 rounded-xl border text-sm outline-none focus:border-[#E91E8C]"
              />
              <button
                type="button"
                onClick={() => {
                  if (searchQuery.trim()) {
                    setShowMobileSearch(false);
                    router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#E91E8C] text-white text-xs font-bold lumina-press cursor-pointer"
              >
                Tìm
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
