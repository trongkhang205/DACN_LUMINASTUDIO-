// Server Component — không có "use client"
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AdminSidebar } from "@/components/AdminSidebar";

export const dynamic = "force-dynamic";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // === LỚP BẢO VỆ SERVER-SIDE ===
  // Middleware đã lọc ở tầng Edge, đây là lớp phòng thủ thứ 2 (Defense-in-Depth)
  const session = await getServerSession(authOptions);
  if (!session || (session.user as any)?.role < 1) {
    redirect("/login?error=AccessDenied");
  }

  return (
    <div className="min-h-screen text-[#1A0A14] relative" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Mobile Back Button - Visible only on small screens */}
      <div className="lg:hidden fixed top-6 left-6 z-[100]">
        <Link 
          href="/" 
          className="w-12 h-12 bg-white/90 backdrop-blur-xl border border-pink-200 rounded-2xl flex items-center justify-center text-[#9D5E7B] shadow-[0_8px_24px_rgba(233,30,140,0.12)] active:scale-95 transition-all"
        >
          <ArrowLeft size={20} />
        </Link>
      </div>

      <div className="container-nebula offset-elite flex gap-10">
        {/* Sidebar tách riêng thành Client Component để dùng usePathname */}
        <AdminSidebar />

        {/* Nội dung chính bên phải */}
        <main className="flex-1 py-10 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
