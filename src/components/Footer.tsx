import { BookOpen, Compass, Paintbrush, Sparkles } from 'lucide-react';
import Link from 'next/link';

export function Footer() {
  return (
    <footer className="mt-auto border-t border-pink-100 dark:border-pink-500/20 bg-[#FFF5F9] dark:bg-[#0B0D17] relative overflow-hidden">
      {/* Decorative top gradient line */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-4xl h-[2px] bg-gradient-to-r from-transparent via-[#E91E8C]/40 to-transparent" />

      <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-10 py-16 sm:py-20 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 lg:gap-16">
          {/* About */}
          <div className="col-span-1 md:col-span-2">
            <div className="flex items-center gap-3 mb-6 group">
              <div className="p-3 bg-[#FDF2F8] dark:bg-pink-500/10 rounded-2xl border border-pink-200 dark:border-pink-500/30 shadow-sm group-hover:scale-105 transition-transform duration-300">
                <BookOpen className="w-7 h-7 text-[#E91E8C]" />
              </div>
              <span className="text-2xl font-black text-[#1A0A14] dark:text-white uppercase italic tracking-tight">
                Lumina<span className="text-[#E91E8C]">Novel</span>
              </span>
            </div>
            <p className="text-[#6B2D50] dark:text-slate-300 mb-7 max-w-md text-sm leading-relaxed font-medium">
              Nền tảng đọc truyện &amp; sáng tác truyện tranh tích hợp AI. Trải nghiệm TTS đa giọng,
              dịch thuật truyện tranh thị giác máy tính và Xưởng Sáng Tạo đa chương từ{' '}
              <span className="text-[#E91E8C] font-black">HKT Team</span>.
            </p>
            {/* Quick Action Icons (real routes, no dead # links) */}
            <div className="flex gap-3">
              {[
                { href: '/create', label: 'Mở Xưởng Sáng Tạo', Icon: Sparkles },
                { href: '/studio', label: 'Mở Phòng Biên Tập Canvas', Icon: Paintbrush },
                { href: '/showcase', label: 'Khám phá Cộng đồng', Icon: Compass },
              ].map(({ href, label, Icon }) => (
                <Link
                  key={href}
                  href={href}
                  aria-label={label}
                  title={label}
                  className="p-3 bg-white dark:bg-[#121627] rounded-xl text-[#6B2D50] dark:text-slate-300 hover:text-[#E91E8C] dark:hover:text-pink-400 hover:bg-[#FDF2F8] dark:hover:bg-pink-500/10 transition-all border border-pink-100 dark:border-pink-500/20 hover:border-pink-300 hover:shadow-[0_4px_16px_rgba(233,30,140,0.12)] group"
                >
                  <Icon className="w-5 h-5 transition-transform group-hover:scale-110" />
                </Link>
              ))}
            </div>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="text-[#1A0A14] dark:text-white font-black uppercase tracking-[0.25em] text-[10px] mb-6 flex items-center gap-2">
              <div className="w-2 h-2 bg-[#E91E8C] rounded-full" />
              Điều hướng
            </h3>
            <ul className="space-y-3.5">
              {[
                { label: 'Trang chủ', href: '/' },
                { label: 'Xếp hạng', href: '/ranking' },
                { label: 'Thể loại', href: '/genre/all' },
                { label: 'Tủ sách theo dõi', href: '/library' },
              ].map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-[#6B2D50] dark:text-slate-300 hover:text-[#E91E8C] dark:hover:text-pink-400 transition-all font-bold text-xs uppercase tracking-widest flex items-center group"
                  >
                    <span className="w-0 group-hover:w-4 h-[2px] bg-[#E91E8C] mr-0 group-hover:mr-3 transition-all rounded-full" />
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Studio & Tools */}
          <div>
            <h3 className="text-[#1A0A14] dark:text-white font-black uppercase tracking-[0.25em] text-[10px] mb-6 flex items-center gap-2">
              <div className="w-2 h-2 bg-[#F472B6] rounded-full" />
              Xưởng &amp; Tiện ích
            </h3>
            <ul className="space-y-3.5">
              {[
                { label: 'Xưởng Sáng Tạo', href: '/create' },
                { label: 'Phòng Biên Tập', href: '/studio' },
                { label: 'Cộng đồng tác phẩm', href: '/showcase' },
                { label: 'Tài khoản & Cài đặt', href: '/settings' },
              ].map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-[#6B2D50] dark:text-slate-300 hover:text-[#E91E8C] dark:hover:text-pink-400 transition-all font-bold text-xs uppercase tracking-widest flex items-center group"
                  >
                    <span className="w-0 group-hover:w-4 h-[2px] bg-[#E91E8C] mr-0 group-hover:mr-3 transition-all rounded-full" />
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-pink-100 dark:border-pink-500/20 mt-14 pt-8 flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-[#6B2D50] dark:text-slate-400 font-black uppercase text-[10px] tracking-[0.35em]">
            &copy; 2026 LuminaNovel &bull; HKT Team
          </p>
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 bg-emerald-400 rounded-full shadow-[0_0_8px_#34d399] animate-pulse" />
            <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-[0.25em]">
              System Online
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
