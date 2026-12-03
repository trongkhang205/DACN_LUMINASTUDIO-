import { NovelController } from '@/controllers/NovelController';
import { SearchView } from '@/views/SearchView';

type Props = { searchParams: Promise<{ q?: string }> };

export default async function SearchPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const query = resolvedParams.q || '';

  const searchResults = await NovelController.searchNovels(query).catch(() => []);

  return (
    <SearchView 
      query={query}
      searchResults={searchResults}
    />
  );
}
