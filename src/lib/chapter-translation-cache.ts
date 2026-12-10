import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";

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

export async function getCachedChapterTranslation(
  chapterId: string,
  lang: string
): Promise<CachedChapterTranslation | null> {
  if (!chapterId || !lang) return null;
  const normLang = normalizeTranslationLang(lang);
  try {
    const rows = await prisma.$queryRaw<Array<{ title: string; content: string; updatedAt: Date }>>`
      SELECT TOP 1 [title], [content], [updatedAt]
      FROM [dbo].[ChapterTranslation]
      WHERE [chapterId] = ${chapterId} AND [lang] = ${normLang}
    `;
    const row = rows?.[0];
    if (!row || !row.content || row.content.trim().length < 40) return null;
    return row;
  } catch (err: any) {
    console.warn("[ChapterTranslationCache] Read warning:", err?.message);
    return null;
  }
}

export async function saveCachedChapterTranslation(
  chapterId: string,
  lang: string,
  title: string,
  content: string
): Promise<void> {
  if (!chapterId || !lang || !content || content.trim().length < 40) return;
  const normLang = normalizeTranslationLang(lang);
  const safeTitle = (title || "").trim().slice(0, 480);
  const newId = randomUUID();
  try {
    await prisma.$executeRaw`
      MERGE [dbo].[ChapterTranslation] WITH (HOLDLOCK) AS target
      USING (SELECT ${chapterId} AS chapterId, ${normLang} AS lang) AS src
      ON target.[chapterId] = src.chapterId AND target.[lang] = src.lang
      WHEN MATCHED THEN
        UPDATE SET [title] = ${safeTitle}, [content] = ${content}, [updatedAt] = CURRENT_TIMESTAMP
      WHEN NOT MATCHED THEN
        INSERT ([id], [chapterId], [lang], [title], [content], [updatedAt])
        VALUES (${newId}, ${chapterId}, ${normLang}, ${safeTitle}, ${content}, CURRENT_TIMESTAMP);
    `;
  } catch (err: any) {
    console.warn("[ChapterTranslationCache] Save warning:", err?.message);
  }
}
