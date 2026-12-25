// Server Component — không có "use client"
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AdminSidebar } from "@/components/AdminSidebar";

export const dynamic = "force-dynamic";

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
    <div className="min-h-screen text-[#1A0A14] dark:text-slate-100 relative" style={{ backgroundColor: 'var(--bg-page)' }}>
      <div className="container-nebula offset-elite flex gap-10">
        {/* Sidebar tách riêng thành Client Component (có cả Mobile Drawer cho < lg) */}
        <AdminSidebar />

        {/* Nội dung chính bên phải */}
        <main className="flex-1 pt-20 lg:pt-10 pb-10 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
