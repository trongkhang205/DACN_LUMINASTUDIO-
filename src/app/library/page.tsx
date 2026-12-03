import { LibraryView } from "@/views/LibraryView";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export default async function LibraryPage() {
  const session = await getServerSession(authOptions);
  
  // Nếu chưa đăng nhập, trả về trang trống (LibraryView đã có logic xử lý)
  if (!session?.user) {
    return <LibraryView initialNovels={[]} />;
  }

  // Truy vấn danh sách truyện đã lưu (Bookmarks) của User
  const userWithLibrary = await prisma.user.findUnique({
    where: { email: session.user.email! },
    include: {
      bookmarks: {
        include: {
          story: true
        }
      }
    }
  });

  const bookmarkedNovels = userWithLibrary?.bookmarks.map(b => b.story) || [];

  return <LibraryView initialNovels={bookmarkedNovels as any} />;
}
