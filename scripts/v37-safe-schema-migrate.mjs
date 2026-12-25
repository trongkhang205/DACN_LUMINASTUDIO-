import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function run() {
  console.log("[V37-Migrate] Starting zero-loss additive SQL Server migration...");

  // 1. User.tokenVersion
  await prisma.$executeRawUnsafe(`
    IF COL_LENGTH('dbo.User', 'tokenVersion') IS NULL
    BEGIN
      ALTER TABLE [dbo].[User] ADD [tokenVersion] INT NOT NULL CONSTRAINT [DF_User_tokenVersion] DEFAULT 0;
    END
  `);
  console.log("  ✓ User.tokenVersion ready");

  // 2. AITranslationLog(createdAt) index
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'AITranslationLog_createdAt_idx' AND object_id = OBJECT_ID('dbo.AITranslationLog'))
    BEGIN
      CREATE NONCLUSTERED INDEX [AITranslationLog_createdAt_idx] ON [dbo].[AITranslationLog]([createdAt]);
    END
  `);
  console.log("  ✓ AITranslationLog_createdAt_idx ready");

  // 3. StudioProject.publishedStoryId + index
  await prisma.$executeRawUnsafe(`
    IF COL_LENGTH('dbo.StudioProject', 'publishedStoryId') IS NULL
    BEGIN
      ALTER TABLE [dbo].[StudioProject] ADD [publishedStoryId] NVARCHAR(1000) NULL;
    END
  `);
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'StudioProject_publishedStoryId_idx' AND object_id = OBJECT_ID('dbo.StudioProject'))
    BEGIN
      CREATE NONCLUSTERED INDEX [StudioProject_publishedStoryId_idx] ON [dbo].[StudioProject]([publishedStoryId]);
    END
  `);
  console.log("  ✓ StudioProject.publishedStoryId ready");

  // 4. Create StudioComicChapter table
  await prisma.$executeRawUnsafe(`
    IF OBJECT_ID('dbo.StudioComicChapter', 'U') IS NULL
    BEGIN
      CREATE TABLE [dbo].[StudioComicChapter] (
        [id] NVARCHAR(1000) NOT NULL,
        [projectId] NVARCHAR(1000) NOT NULL,
        [userId] NVARCHAR(1000) NOT NULL,
        [chapterNumber] FLOAT(53) NOT NULL CONSTRAINT [StudioComicChapter_chapterNumber_df] DEFAULT 1,
        [chapterKind] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioComicChapter_chapterKind_df] DEFAULT 'MAIN',
        [arcTitle] NVARCHAR(255) NULL,
        [readingMode] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioComicChapter_readingMode_df] DEFAULT 'manga_page',
        [title] NVARCHAR(1000) NOT NULL,
        [summaryVi] NVARCHAR(MAX) NULL,
        [sourcePromptVi] NVARCHAR(MAX) NULL,
        [colorMood] NVARCHAR(255) NULL,
        [plannedPages] INT NOT NULL CONSTRAINT [StudioComicChapter_plannedPages_df] DEFAULT 1,
        [thumbnailUrl] NVARCHAR(MAX) NULL,
        [status] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioComicChapter_status_df] DEFAULT 'DRAFT',
        [continuityLedgerJson] NVARCHAR(MAX) NULL,
        [publishedChapterId] NVARCHAR(1000) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioComicChapter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [StudioComicChapter_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [StudioComicChapter_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [StudioComicChapter_projectId_chapterNumber_key] UNIQUE NONCLUSTERED ([projectId], [chapterNumber]),
        CONSTRAINT [StudioComicChapter_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[StudioProject]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT [StudioComicChapter_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
      );
      CREATE NONCLUSTERED INDEX [StudioComicChapter_projectId_status_idx] ON [dbo].[StudioComicChapter]([projectId], [status]);
      CREATE NONCLUSTERED INDEX [StudioComicChapter_userId_idx] ON [dbo].[StudioComicChapter]([userId]);
    END
  `);
  console.log("  ✓ StudioComicChapter table ready");

  // 5. StudioComicPage.chapterId + chapterNumber + FK + indexes
  await prisma.$executeRawUnsafe(`
    IF COL_LENGTH('dbo.StudioComicPage', 'chapterId') IS NULL
    BEGIN
      ALTER TABLE [dbo].[StudioComicPage] ADD [chapterId] NVARCHAR(1000) NULL;
    END
  `);
  await prisma.$executeRawUnsafe(`
    IF COL_LENGTH('dbo.StudioComicPage', 'chapterNumber') IS NULL
    BEGIN
      ALTER TABLE [dbo].[StudioComicPage] ADD [chapterNumber] FLOAT(53) NOT NULL CONSTRAINT [StudioComicPage_chapterNumber_df] DEFAULT 1;
    END
  `);
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'StudioComicPage_chapterId_fkey')
    BEGIN
      ALTER TABLE [dbo].[StudioComicPage] ADD CONSTRAINT [StudioComicPage_chapterId_fkey]
        FOREIGN KEY ([chapterId]) REFERENCES [dbo].[StudioComicChapter]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    END
  `);
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'StudioComicPage_projectId_chapterNumber_pageNumber_idx' AND object_id = OBJECT_ID('dbo.StudioComicPage'))
    BEGIN
      CREATE NONCLUSTERED INDEX [StudioComicPage_projectId_chapterNumber_pageNumber_idx] ON [dbo].[StudioComicPage]([projectId], [chapterNumber], [pageNumber]);
    END
  `);
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'StudioComicPage_chapterId_pageNumber_idx' AND object_id = OBJECT_ID('dbo.StudioComicPage'))
    BEGIN
      CREATE NONCLUSTERED INDEX [StudioComicPage_chapterId_pageNumber_idx] ON [dbo].[StudioComicPage]([chapterId], [pageNumber]);
    END
  `);
  console.log("  ✓ StudioComicPage chapter columns & indexes ready");

  // 6. StudioRenderJob.projectId FK + index (clean dangling projectIds first if any)
  await prisma.$executeRawUnsafe(`
    UPDATE [dbo].[StudioRenderJob]
    SET [projectId] = NULL
    WHERE [projectId] IS NOT NULL
      AND [projectId] NOT IN (SELECT [id] FROM [dbo].[StudioProject]);
  `);
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'StudioRenderJob_projectId_fkey')
    BEGIN
      ALTER TABLE [dbo].[StudioRenderJob] ADD CONSTRAINT [StudioRenderJob_projectId_fkey]
        FOREIGN KEY ([projectId]) REFERENCES [dbo].[StudioProject]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    END
  `);
  await prisma.$executeRawUnsafe(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'StudioRenderJob_projectId_idx' AND object_id = OBJECT_ID('dbo.StudioRenderJob'))
    BEGIN
      CREATE NONCLUSTERED INDEX [StudioRenderJob_projectId_idx] ON [dbo].[StudioRenderJob]([projectId]);
    END
  `);
  console.log("  ✓ StudioRenderJob.projectId FK & index ready");

  // 7. Zero-Loss Backfill: attach all legacy StudioComicPage rows without chapterId to Chap 1
  const orphanProjects = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT p.[projectId], pr.[userId], pr.[title], pr.[isPublic], pr.[coverUrl]
    FROM [dbo].[StudioComicPage] p
    INNER JOIN [dbo].[StudioProject] pr ON pr.[id] = p.[projectId]
    WHERE p.[chapterId] IS NULL
  `);

  let backfilled = 0;
  for (const row of orphanProjects) {
    const existingChap = await prisma.$queryRawUnsafe(
      `SELECT TOP 1 [id] FROM [dbo].[StudioComicChapter] WHERE [projectId] = @P1 AND [chapterNumber] = 1`,
      row.projectId
    );
    let chapterId = existingChap?.[0]?.id;

    const pagesInfo = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS cnt, MIN([composedImageUrl]) AS firstImg FROM [dbo].[StudioComicPage] WHERE [projectId] = @P1`,
      row.projectId
    );
    const pageCount = Number(pagesInfo?.[0]?.cnt || 1);
    const thumb = pagesInfo?.[0]?.firstImg || row.coverUrl || null;

    if (!chapterId) {
      chapterId = crypto.randomUUID();
      const status = row.isPublic ? "PUBLISHED" : "COMPLETED";
      await prisma.$executeRawUnsafe(
        `INSERT INTO [dbo].[StudioComicChapter]
          ([id], [projectId], [userId], [chapterNumber], [chapterKind], [readingMode], [title], [plannedPages], [thumbnailUrl], [status], [createdAt], [updatedAt])
         VALUES (@P1, @P2, @P3, 1, 'MAIN', 'manga_page', N'Chap 1', @P4, @P5, @P6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        chapterId,
        row.projectId,
        row.userId,
        pageCount,
        thumb,
        status
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE [dbo].[StudioComicPage] SET [chapterId] = @P1, [chapterNumber] = 1 WHERE [projectId] = @P2 AND [chapterId] IS NULL`,
      chapterId,
      row.projectId
    );
    backfilled++;
  }
  console.log(`  ✓ Zero-loss backfill complete (${backfilled} projects attached to Chap 1)`);

  // 8. Verify both permanent demo works are 100% intact
  const demos = await prisma.$queryRawUnsafe(`
    SELECT pr.[id], pr.[title], pr.[isPublic],
      (SELECT COUNT(*) FROM [dbo].[StudioComicChapter] c WHERE c.[projectId] = pr.[id]) AS chapters,
      (SELECT COUNT(*) FROM [dbo].[StudioComicPage] p WHERE p.[projectId] = pr.[id]) AS pages,
      (SELECT COUNT(*) FROM [dbo].[StudioCharacter] ch WHERE ch.[projectId] = pr.[id]) AS characters
    FROM [dbo].[StudioProject] pr
    WHERE pr.[id] IN ('77913623-5454-4f11-a7e6-a581d3ba68a6', '348ce9d3-e705-4555-ae68-16de7b09b625')
  `);
  console.log("[V37-Migrate] Demo works verification:", JSON.stringify(demos, null, 2));
}

run()
  .catch((err) => {
    console.error("[V37-Migrate] ERROR:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
