import { BookOpen, Facebook, Twitter, Youtube } from 'lucide-react';
import Link from 'next/link';

export function Footer() {
  return (
    <footer className="mt-auto border-t border-pink-100 bg-[#FFF5F9] relative overflow-hidden">
      {/* Decorative top gradient line */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-4xl h-[2px] bg-gradient-to-r from-transparent via-[#E91E8C]/40 to-transparent" />

      <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-10 py-20 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-14 lg:gap-20">

          {/* About */}
          <div className="col-span-1 md:col-span-2">
            <div className="flex items-center gap-3 mb-8 group">
              <div className="p-3 bg-[#FDF2F8] rounded-2xl border border-pink-200 shadow-sm group-hover:scale-110 transition-transform duration-500">
                <BookOpen className="w-7 h-7 text-[#E91E8C]" />
              </div>
              <span className="text-2xl font-black text-[#1A0A14] uppercase italic tracking-tight">
                Lumina<span className="text-[#E91E8C]">Novel</span>
              </span>
            </div>
            <p className="text-[#9D5E7B] mb-8 max-w-md text-sm leading-relaxed font-medium">
              Nền tảng đọc truyện thế hệ mới tích hợp AI. Trải nghiệm đỉnh cao với TTS đa giọng,
              dịch thuật tức thì và hệ thống gợi ý cá nhân hóa. Một sản phẩm từ{' '}
              <span className="text-[#E91E8C] font-black">HKT Team</span>.
            </p>
            {/* Social Icons */}
            <div className="flex gap-3">
              {[Facebook, Twitter, Youtube].map((Icon, i) => (
                <a
                  key={i}
                  href="#"
                  className="p-3 bg-white rounded-xl text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-[#FDF2F8] transition-all border border-pink-100 hover:border-pink-300 hover:shadow-[0_4px_16px_rgba(233,30,140,0.12)] group"
                >
                  <Icon className="w-5 h-5 transition-transform group-hover:scale-110" />
                </a>
              ))}
            </div>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="text-[#1A0A14] font-black uppercase tracking-[0.3em] text-[10px] mb-8 flex items-center gap-2">
              <div className="w-2 h-2 bg-[#E91E8C] rounded-full" />
              Điều hướng
            </h3>
            <ul className="space-y-4">
              {[
                { label: "Trang chủ",  href: "/" },
                { label: "Xếp hạng",  href: "/ranking" },
                { label: "Thể loại",  href: "/genre/all" },
                { label: "Thư viện",  href: "/library" },
              ].map((link, i) => (
                <li key={i}>
                  <Link
                    href={link.href}
                    className="text-[#9D5E7B] hover:text-[#E91E8C] transition-all font-bold text-xs uppercase tracking-widest flex items-center group"
                  >
                    <span className="w-0 group-hover:w-4 h-[2px] bg-[#E91E8C] mr-0 group-hover:mr-3 transition-all rounded-full" />
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Support */}
          <div>
            <h3 className="text-[#1A0A14] font-black uppercase tracking-[0.3em] text-[10px] mb-8 flex items-center gap-2">
              <div className="w-2 h-2 bg-[#F472B6] rounded-full" />
              Hỗ trợ
            </h3>
            <ul className="space-y-4">
              {[
                { label: "Điều khoản dịch vụ", href: "#" },
                { label: "Chính sách bảo mật",  href: "#" },
                { label: "Liên hệ",              href: "#" },
              ].map((link, i) => (
                <li key={i}>
                  <a
                    href={link.href}
                    className="text-[#9D5E7B] hover:text-[#E91E8C] transition-all font-bold text-xs uppercase tracking-widest flex items-center group"
                  >
                    <span className="w-0 group-hover:w-4 h-[2px] bg-[#E91E8C] mr-0 group-hover:mr-3 transition-all rounded-full" />
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-pink-100 mt-16 pt-10 flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-[#C4A0B8] font-black uppercase text-[9px] tracking-[0.5em]">
            &copy; 2026 LuminaNovel &bull; HKT Team
          </p>
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 bg-emerald-400 rounded-full shadow-[0_0_8px_#34d399] animate-pulse" />
            <span className="text-[9px] font-black text-[#E91E8C] uppercase tracking-[0.3em]">System Online</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
