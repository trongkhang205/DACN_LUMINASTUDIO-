import { NovelController } from '@/controllers/NovelController';
import { SearchView } from '@/views/SearchView';

type Props = {
  searchParams: Promise<{
    q?: string;
    category?: string;
    status?: string;
    sort?: string;
    page?: string;
  }>;
};

export default async function SearchPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const query = (resolvedParams.q || '').trim().slice(0, 100);
  const category = (resolvedParams.category || 'all').trim().slice(0, 60);
  const sort = ['newest', 'views', 'rating'].includes(resolvedParams.sort || '')
    ? (resolvedParams.sort as 'newest' | 'views' | 'rating')
    : 'views';
  const parsedStatus =
    resolvedParams.status === '0' ? 0 : resolvedParams.status === '1' ? 1 : null;
  const rawPage = Number.parseInt(resolvedParams.page || '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(200, rawPage) : 1;

  const [paginated, genres] = await Promise.all([
    NovelController.searchNovelsPaginated({
      query,
      category,
      status: parsedStatus,
      sort,
      page,
      pageSize: 15,
    }).catch(() => ({
      items: [],
      totalItems: 0,
      totalPages: 1,
      page: 1,
      pageSize: 15,
    })),
    NovelController.getAllGenres().catch(() => []),
  ]);

  return (
    <SearchView
      query={query}
      category={category}
      status={parsedStatus}
      sort={sort}
      page={paginated.page}
      totalPages={paginated.totalPages}
      totalItems={paginated.totalItems}
      genres={genres.filter((g: { slug?: string }) => g.slug && g.slug !== 'all')}
      searchResults={paginated.items}
    />
  );
}
