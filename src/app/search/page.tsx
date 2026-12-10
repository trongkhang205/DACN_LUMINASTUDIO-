import { NovelController } from '@/controllers/NovelController';
import { SearchView } from '@/views/SearchView';

type Props = { searchParams: Promise<{ q?: string }> };

// ═══ [V18-GĐ1] Chặn truy vấn tìm kiếm rỗng LIKE '%%' & giới hạn độ dài q <= 100 ký tự ═══
export default async function SearchPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const query = (resolvedParams.q || '').trim().slice(0, 100);

  const searchResults =
    query.length >= 1
      ? await NovelController.searchNovels(query).catch(() => [])
      : await NovelController.getPopularNovels(16).catch(() => []);

  return (
    <SearchView
      query={query}
      searchResults={searchResults}
    />
  );
}
