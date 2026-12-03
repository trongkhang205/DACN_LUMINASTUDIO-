import { NovelController } from '@/controllers/NovelController';
import { GenreView } from '@/views/GenreView';

export const revalidate = 30; // Cache trang thể loại trong 30 giây (ISR)

type Props = {
  params: Promise<{ slug: string }>;
};

export default async function GenrePage({ params }: Props) {
  const resolvedParams = await params;
  const slug = resolvedParams.slug;
  
  // Run queries in parallel for maximum speed
  const [novels, allGenres] = await Promise.all([
    NovelController.getNovelsByGenre(slug).catch(() => []),
    NovelController.getAllGenres().catch(() => []),
  ]);
  
  const genre = allGenres.find(g => g.slug === slug);

  return (
    <GenreView 
      slug={slug} 
      genre={genre} 
      novels={novels} 
      allGenres={allGenres} 
    />
  );
}
