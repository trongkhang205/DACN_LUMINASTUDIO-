import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const statements = [
  `IF OBJECT_ID(N'dbo.StudioProject', N'U') IS NULL
   BEGIN
     CREATE TABLE [dbo].[StudioProject] (
       [id] NVARCHAR(1000) NOT NULL,
       [userId] NVARCHAR(1000) NOT NULL,
       [sourceStoryId] NVARCHAR(1000) NULL,
       [title] NVARCHAR(1000) NOT NULL,
       [description] NVARCHAR(MAX) NULL,
       [artStyle] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioProject_artStyle_df] DEFAULT 'manhwa_color',
       [coverUrl] NVARCHAR(MAX) NULL,
       [isPublic] BIT NOT NULL CONSTRAINT [StudioProject_isPublic_df] DEFAULT 0,
       [views] INT NOT NULL CONSTRAINT [StudioProject_views_df] DEFAULT 0,
       [likesCount] INT NOT NULL CONSTRAINT [StudioProject_likesCount_df] DEFAULT 0,
       [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioProject_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
       [updatedAt] DATETIME2 NOT NULL CONSTRAINT [StudioProject_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
       CONSTRAINT [StudioProject_pkey] PRIMARY KEY CLUSTERED ([id]),
       CONSTRAINT [StudioProject_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
       CONSTRAINT [StudioProject_sourceStoryId_fkey] FOREIGN KEY ([sourceStoryId]) REFERENCES [dbo].[Story]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
     );
     CREATE NONCLUSTERED INDEX [StudioProject_userId_updatedAt_idx] ON [dbo].[StudioProject]([userId], [updatedAt]);
     CREATE NONCLUSTERED INDEX [StudioProject_isPublic_likesCount_idx] ON [dbo].[StudioProject]([isPublic], [likesCount]);
     CREATE NONCLUSTERED INDEX [StudioProject_sourceStoryId_isPublic_idx] ON [dbo].[StudioProject]([sourceStoryId], [isPublic]);
   END`,

  `IF OBJECT_ID(N'dbo.StudioCharacter', N'U') IS NULL
   BEGIN
     CREATE TABLE [dbo].[StudioCharacter] (
       [id] NVARCHAR(1000) NOT NULL,
       [projectId] NVARCHAR(1000) NOT NULL,
       [userId] NVARCHAR(1000) NOT NULL,
       [name] NVARCHAR(1000) NOT NULL,
       [alias] NVARCHAR(1000) NULL,
       [role] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioCharacter_role_df] DEFAULT 'Protagonist',
       [userPromptVi] NVARCHAR(MAX) NOT NULL,
       [personality] NVARCHAR(MAX) NULL,
       [catchphrase] NVARCHAR(MAX) NULL,
       [appearancePromptEn] NVARCHAR(MAX) NOT NULL,
       [negativePromptEn] NVARCHAR(MAX) NULL,
       [avatarUrl] NVARCHAR(MAX) NULL,
       [variantsJson] NVARCHAR(MAX) NULL,
       [seed] INT NOT NULL CONSTRAINT [StudioCharacter_seed_df] DEFAULT 42,
       [allowRemix] BIT NOT NULL CONSTRAINT [StudioCharacter_allowRemix_df] DEFAULT 1,
       [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioCharacter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
       [updatedAt] DATETIME2 NOT NULL CONSTRAINT [StudioCharacter_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
       CONSTRAINT [StudioCharacter_pkey] PRIMARY KEY CLUSTERED ([id]),
       CONSTRAINT [StudioCharacter_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[StudioProject]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
       CONSTRAINT [StudioCharacter_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
     );
     CREATE NONCLUSTERED INDEX [StudioCharacter_projectId_createdAt_idx] ON [dbo].[StudioCharacter]([projectId], [createdAt]);
     CREATE NONCLUSTERED INDEX [StudioCharacter_userId_idx] ON [dbo].[StudioCharacter]([userId]);
   END`,

  `IF OBJECT_ID(N'dbo.StudioComicPage', N'U') IS NULL
   BEGIN
     CREATE TABLE [dbo].[StudioComicPage] (
       [id] NVARCHAR(1000) NOT NULL,
       [projectId] NVARCHAR(1000) NOT NULL,
       [userId] NVARCHAR(1000) NOT NULL,
       [pageNumber] INT NOT NULL CONSTRAINT [StudioComicPage_pageNumber_df] DEFAULT 1,
       [title] NVARCHAR(1000) NOT NULL,
       [sourceChapterId] NVARCHAR(1000) NULL,
       [sourceExcerpt] NVARCHAR(MAX) NULL,
       [layoutTemplate] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioComicPage_layoutTemplate_df] DEFAULT 'webtoon_vertical',
       [panelsJson] NVARCHAR(MAX) NOT NULL,
       [composedImageUrl] NVARCHAR(MAX) NULL,
       [status] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioComicPage_status_df] DEFAULT 'DRAFT',
       [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioComicPage_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
       [updatedAt] DATETIME2 NOT NULL CONSTRAINT [StudioComicPage_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
       CONSTRAINT [StudioComicPage_pkey] PRIMARY KEY CLUSTERED ([id]),
       CONSTRAINT [StudioComicPage_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[StudioProject]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
       CONSTRAINT [StudioComicPage_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
     );
     CREATE NONCLUSTERED INDEX [StudioComicPage_projectId_pageNumber_idx] ON [dbo].[StudioComicPage]([projectId], [pageNumber]);
     CREATE NONCLUSTERED INDEX [StudioComicPage_userId_idx] ON [dbo].[StudioComicPage]([userId]);
   END`,

  `IF OBJECT_ID(N'dbo.StudioShowcaseLike', N'U') IS NULL
   BEGIN
     CREATE TABLE [dbo].[StudioShowcaseLike] (
       [id] NVARCHAR(1000) NOT NULL,
       [userId] NVARCHAR(1000) NOT NULL,
       [projectId] NVARCHAR(1000) NOT NULL,
       [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioShowcaseLike_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
       CONSTRAINT [StudioShowcaseLike_pkey] PRIMARY KEY CLUSTERED ([id]),
       CONSTRAINT [StudioShowcaseLike_userId_projectId_key] UNIQUE NONCLUSTERED ([userId], [projectId]),
       CONSTRAINT [StudioShowcaseLike_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
       CONSTRAINT [StudioShowcaseLike_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[StudioProject]([id]) ON DELETE CASCADE ON UPDATE CASCADE
     );
     CREATE NONCLUSTERED INDEX [StudioShowcaseLike_projectId_idx] ON [dbo].[StudioShowcaseLike]([projectId]);
   END`,

  `IF OBJECT_ID(N'dbo.StudioRenderJob', N'U') IS NULL
   BEGIN
     CREATE TABLE [dbo].[StudioRenderJob] (
       [id] NVARCHAR(1000) NOT NULL,
       [userId] NVARCHAR(1000) NOT NULL,
       [projectId] NVARCHAR(1000) NULL,
       [jobType] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioRenderJob_jobType_df] DEFAULT 'one_prompt_comic',
       [status] NVARCHAR(1000) NOT NULL CONSTRAINT [StudioRenderJob_status_df] DEFAULT 'QUEUED',
       [progressPct] INT NOT NULL CONSTRAINT [StudioRenderJob_progressPct_df] DEFAULT 0,
       [stageMessage] NVARCHAR(500) NULL,
       [payloadJson] NVARCHAR(MAX) NOT NULL,
       [resultJson] NVARCHAR(MAX) NULL,
       [errorMessage] NVARCHAR(MAX) NULL,
       [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioRenderJob_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
       [updatedAt] DATETIME2 NOT NULL CONSTRAINT [StudioRenderJob_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
       CONSTRAINT [StudioRenderJob_pkey] PRIMARY KEY CLUSTERED ([id]),
       CONSTRAINT [StudioRenderJob_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE
     );
     CREATE NONCLUSTERED INDEX [StudioRenderJob_userId_createdAt_idx] ON [dbo].[StudioRenderJob]([userId], [createdAt]);
     CREATE NONCLUSTERED INDEX [StudioRenderJob_status_createdAt_idx] ON [dbo].[StudioRenderJob]([status], [createdAt]);
   END`,
  `IF COL_LENGTH(N'dbo.StudioProject', N'workType') IS NULL
   BEGIN
     ALTER TABLE [dbo].[StudioProject] ADD [workType] NVARCHAR(100) NOT NULL CONSTRAINT [StudioProject_workType_df] DEFAULT 'COMIC_ORIGINAL';
   END`,

  `IF COL_LENGTH(N'dbo.StudioProject', N'sourceType') IS NULL
   BEGIN
     ALTER TABLE [dbo].[StudioProject] ADD [sourceType] NVARCHAR(100) NOT NULL CONSTRAINT [StudioProject_sourceType_df] DEFAULT 'PROMPT';
   END`,

  `UPDATE [dbo].[StudioProject] SET [workType] = 'COMIC_ADAPTATION', [sourceType] = 'NOVEL' WHERE [sourceStoryId] IS NOT NULL AND [workType] = 'COMIC_ORIGINAL'`,

  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'StudioProject_workType_isPublic_idx' AND object_id = OBJECT_ID(N'dbo.StudioProject'))
   BEGIN
     CREATE NONCLUSTERED INDEX [StudioProject_workType_isPublic_idx] ON [dbo].[StudioProject]([workType], [isPublic]);
   END`,

  `IF OBJECT_ID(N'dbo.StudioNovelChapter', N'U') IS NULL
   BEGIN
     CREATE TABLE [dbo].[StudioNovelChapter] (
       [id] NVARCHAR(1000) NOT NULL,
       [projectId] NVARCHAR(1000) NOT NULL,
       [userId] NVARCHAR(1000) NOT NULL,
       [chapterNumber] INT NOT NULL CONSTRAINT [StudioNovelChapter_chapterNumber_df] DEFAULT 1,
       [title] NVARCHAR(1000) NOT NULL,
       [promptVi] NVARCHAR(MAX) NULL,
       [content] NVARCHAR(MAX) NOT NULL,
       [summaryVi] NVARCHAR(MAX) NULL,
       [wordCount] INT NOT NULL CONSTRAINT [StudioNovelChapter_wordCount_df] DEFAULT 0,
       [createdAt] DATETIME2 NOT NULL CONSTRAINT [StudioNovelChapter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
       [updatedAt] DATETIME2 NOT NULL CONSTRAINT [StudioNovelChapter_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
       CONSTRAINT [StudioNovelChapter_pkey] PRIMARY KEY CLUSTERED ([id]),
       CONSTRAINT [StudioNovelChapter_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[StudioProject]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
       CONSTRAINT [StudioNovelChapter_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
     );
     CREATE NONCLUSTERED INDEX [StudioNovelChapter_projectId_chapterNumber_idx] ON [dbo].[StudioNovelChapter]([projectId], [chapterNumber]);
     CREATE NONCLUSTERED INDEX [StudioNovelChapter_userId_idx] ON [dbo].[StudioNovelChapter]([userId]);
   END`,
];

async function main() {
  for (const sql of statements) {
    await prisma.$executeRawUnsafe(sql);
  }
  const counts = await Promise.all([
    prisma.studioProject.count(),
    prisma.studioCharacter.count(),
    prisma.studioComicPage.count(),
    prisma.studioNovelChapter.count(),
    prisma.studioShowcaseLike.count(),
    prisma.studioRenderJob.count(),
  ]);
  console.log(
    `[Studio DB Init] OK — StudioProject=${counts[0]}, StudioCharacter=${counts[1]}, StudioComicPage=${counts[2]}, StudioNovelChapter=${counts[3]}, StudioShowcaseLike=${counts[4]}, StudioRenderJob=${counts[5]}`
  );
}

main()
  .catch((e) => {
    console.error("[Studio DB Init] Failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
