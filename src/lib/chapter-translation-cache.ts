import { createHash, randomUUID } from "crypto";
import { prisma } from "./prisma";

// ═══ [V19-DB] Helper đọc/ghi cache bản dịch đa ngôn ngữ trên bảng ChapterTranslation ═══
// Dùng parameterized $queryRaw/$executeRaw để luôn tương thích an toàn với SQL Server
// mà không bị lệ thuộc vào DLL Prisma Client bị khóa khi server production đang chạy.

export interface CachedChapterTranslation {
  title: string;
  content: string;
  updatedAt: Date;
}

export function normalizeTranslationLang(lang: string): string {
  const raw = (lang || "").trim().toLowerCase();
  if (!raw) return "vi";
  if (raw === "zh" || raw === "zh-cn" || raw === "zh-hans") return "zh-CN";
  if (raw === "zh-tw" || raw === "zh-hant") return "zh-TW";
  return raw.slice(0, 16);
}

export type Revision = {id:string; contentRevision:number; glossaryRevision:number};
type ChapterText = Revision & {
  storyId:string; chapterNumber:number; title:string; contentOriginal:string;
  contentTranslated:string | null; translatedTitle:string | null; authored:boolean;
  createdAt:Date; views:number; isVIP:boolean; price:number;
};

export function audioTextKey(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

// Load the source and both revisions in the same statement before contacting a provider.
async function readTexts(key:string, byStory:boolean) {
  try {
    return byStory ? await prisma.$queryRaw<ChapterText[]>`
      SELECT * FROM dbo.V39ChapterText WHERE storyId=${key} ORDER BY chapterNumber`
      : await prisma.$queryRaw<ChapterText[]>`SELECT * FROM dbo.V39ChapterText WHERE id=${key}`;
  } catch (error) {
    const db = error as {code?:string; meta?:{code?:string}};
    if (db.code!=="P2010" || db.meta?.code!=="208") throw error;
    // A pre-migration installation may read originals but cannot verify or publish caches.
    return prisma.$queryRaw<ChapterText[]>`
      SELECT id,storyId,chapterNumber,title,contentOriginal,isVIP,price,createdAt,views,
        CAST(NULL AS nvarchar(max)) AS contentTranslated, CAST(NULL AS nvarchar(1000)) AS translatedTitle,
        0 AS contentRevision,0 AS glossaryRevision,CAST(0 AS bit) AS authored
      FROM dbo.Chapter WHERE (${byStory?1:0}=0 AND id=${key}) OR (${byStory?1:0}=1 AND storyId=${key})
      ORDER BY chapterNumber`;
  }
}

export async function getChapterText(id:string) {
  return (await readTexts(id,false))[0] ?? null;
}

export function getStoryTexts(storyId:string) {
  return readTexts(storyId,true);
}

function translationKey(lang:string, mode:"nmt"|"ai") {
  const normalized = normalizeTranslationLang(lang);
  return mode === "ai" ? normalized.slice(0,13)+":ai" : normalized;
}

// Old SQL rows do not identify the model or privacy mode. Only reuse a row
// whose exact output was verified in this process under the same settings.
const provenance = new Map<string,string>();
function stamp(chapter:Revision, key:string, title:string, content:string) {
  const {AI_LOCAL_ONLY, OLLAMA_BASE_URL, OLLAMA_MODEL, OLLAMA_MANGAKA_MODEL, GEMINI_MODEL, GROQ_MODEL,AI_PRIORITY_MODE}=process.env;
  return audioTextKey(JSON.stringify([chapter.contentRevision,chapter.glossaryRevision,key,title,content,
    AI_LOCAL_ONLY,OLLAMA_BASE_URL,OLLAMA_MODEL,OLLAMA_MANGAKA_MODEL,GEMINI_MODEL,GROQ_MODEL,AI_PRIORITY_MODE]));
}

export async function getCachedChapterTranslation(
  chapter: Revision, lang:string, mode:"nmt"|"ai"="nmt"
): Promise<CachedChapterTranslation | null> {
  if (!chapter.contentRevision || !chapter.glossaryRevision) return null;
  const [row] = await prisma.$queryRaw<CachedChapterTranslation[]>`
    SELECT t.title, t.content, t.updatedAt FROM dbo.ChapterTranslation t
    JOIN dbo.Chapter c ON t.chapterId=c.id AND c.contentRevision=t.contentRevision
    JOIN dbo.Story s ON c.storyId=s.id AND s.glossaryRevision=t.glossaryRevision
    WHERE t.chapterId=${chapter.id} AND t.lang=${translationKey(lang,mode)}
      AND t.contentRevision=${chapter.contentRevision} AND t.glossaryRevision=${chapter.glossaryRevision}`;
  const key=translationKey(lang,mode);
  return row?.content.trim() && provenance.get(chapter.id+":"+key)===stamp(chapter,key,row.title,row.content) ? row : null;
}

export async function saveCachedChapterTranslation(
  chapter: Revision, lang:string, title:string, content:string, mode:"nmt"|"ai"="nmt"
) {
  const {id,contentRevision,glossaryRevision} = chapter;
  if (!contentRevision || !glossaryRevision) return "unversioned";
  const key = translationKey(lang,mode);
  const safeTitle = title.trim().slice(0,480);
  const result=await prisma.$transaction(async tx => {
    // Serialize writers per chapter, and retain a shared lock on the glossary version until commit.
    const [current] = await tx.$queryRaw<Revision[]>`
      SELECT c.contentRevision,s.glossaryRevision FROM dbo.Chapter c WITH (UPDLOCK,HOLDLOCK)
      JOIN dbo.Story s WITH (HOLDLOCK) ON c.storyId=s.id WHERE c.id=${id}`;
    if (current?.contentRevision !== contentRevision || current.glossaryRevision !== glossaryRevision)
      return "stale";
    if (!content.trim()) return "empty";
    await tx.$executeRaw`
      MERGE dbo.ChapterTranslation WITH (HOLDLOCK) AS dest
      USING (SELECT ${id} AS chapterId, ${key} AS lang) AS src
      ON dest.chapterId=src.chapterId AND dest.lang=src.lang
      WHEN MATCHED THEN UPDATE SET title=${safeTitle},content=${content},updatedAt=SYSUTCDATETIME(),
        contentRevision=${contentRevision},glossaryRevision=${glossaryRevision}
      WHEN NOT MATCHED THEN INSERT (id,chapterId,lang,title,content,updatedAt,contentRevision,glossaryRevision)
        VALUES (${randomUUID()},${id},${key},${safeTitle},${content},SYSUTCDATETIME(),${contentRevision},${glossaryRevision});`;
    if (key==="vi" || key==="vi:ai") {
      // Never write into a pre-existing unversioned translation or an author's original.
      await tx.$executeRaw`
        UPDATE dbo.Chapter SET contentTranslated=${content}, translatedAt=SYSUTCDATETIME(),
          translatedContentRevision=${contentRevision},translatedGlossaryRevision=${glossaryRevision}
        WHERE id=${id} AND (contentTranslated IS NULL OR
          (translatedContentRevision IS NOT NULL AND translatedGlossaryRevision IS NOT NULL AND translatedAt IS NOT NULL))
          AND (${key}='vi:ai' OR NOT EXISTS (
            SELECT 1 FROM dbo.ChapterTranslation WHERE chapterId=${id} AND lang='vi:ai'
              AND contentRevision=${contentRevision} AND glossaryRevision=${glossaryRevision}))`;
    }
    return "saved";
  });
  if(result==="saved"){
    const idKey=id+":"+key;
    provenance.delete(idKey);
    provenance.set(idKey,stamp(chapter,key,safeTitle,content));
    if(provenance.size>512) provenance.delete(provenance.keys().next().value!);
  }
  return result;
}
