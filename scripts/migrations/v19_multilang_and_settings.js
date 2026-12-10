/**
 * [V19-DB] Idempotent additive SQL Server migration:
 * 1) Create [dbo].[ChapterTranslation] for permanent multi-language chapter caching (0ms repeat reads)
 * 2) Extend [dbo].[UserSettings] with titleDisplayMode, lineHeight, readerTheme, karaokeEnabled
 * Safe to run multiple times; zero data loss.
 */
const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  try {
    await prisma.$executeRawUnsafe(`
      IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChapterTranslation')
      BEGIN
        CREATE TABLE [dbo].[ChapterTranslation] (
          [id] NVARCHAR(1000) NOT NULL,
          [chapterId] NVARCHAR(1000) NOT NULL,
          [lang] NVARCHAR(16) NOT NULL,
          [title] NVARCHAR(500) NOT NULL,
          [content] NVARCHAR(MAX) NOT NULL,
          [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ChapterTranslation_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT [ChapterTranslation_pkey] PRIMARY KEY CLUSTERED ([id]),
          CONSTRAINT [ChapterTranslation_chapterId_lang_key] UNIQUE NONCLUSTERED ([chapterId], [lang]),
          CONSTRAINT [ChapterTranslation_chapterId_fkey] FOREIGN KEY ([chapterId]) REFERENCES [dbo].[Chapter]([id]) ON DELETE CASCADE ON UPDATE CASCADE
        );
        CREATE NONCLUSTERED INDEX [ChapterTranslation_chapterId_idx] ON [dbo].[ChapterTranslation]([chapterId]);
      END
    `);

    await prisma.$executeRawUnsafe(`
      IF COL_LENGTH('dbo.UserSettings', 'titleDisplayMode') IS NULL
        ALTER TABLE [dbo].[UserSettings] ADD [titleDisplayMode] NVARCHAR(20) NOT NULL CONSTRAINT [UserSettings_titleDisplayMode_df] DEFAULT 'vi';
      IF COL_LENGTH('dbo.UserSettings', 'lineHeight') IS NULL
        ALTER TABLE [dbo].[UserSettings] ADD [lineHeight] FLOAT(53) NOT NULL CONSTRAINT [UserSettings_lineHeight_df] DEFAULT 2.0;
      IF COL_LENGTH('dbo.UserSettings', 'readerTheme') IS NULL
        ALTER TABLE [dbo].[UserSettings] ADD [readerTheme] NVARCHAR(32) NOT NULL CONSTRAINT [UserSettings_readerTheme_df] DEFAULT 'default';
      IF COL_LENGTH('dbo.UserSettings', 'karaokeEnabled') IS NULL
        ALTER TABLE [dbo].[UserSettings] ADD [karaokeEnabled] BIT NOT NULL CONSTRAINT [UserSettings_karaokeEnabled_df] DEFAULT 1;
    `);

    const storyCount = await prisma.story.count();
    const ctCols = await prisma.$queryRawUnsafe(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ChapterTranslation' ORDER BY ORDINAL_POSITION`
    );
    const usCols = await prisma.$queryRawUnsafe(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'UserSettings' ORDER BY ORDINAL_POSITION`
    );

    console.log("V19_MIGRATION_OK");
    console.log("Stories preserved:", storyCount);
    console.log("ChapterTranslation columns:", ctCols.map((c) => c.COLUMN_NAME).join(", "));
    console.log("UserSettings columns:", usCols.map((c) => c.COLUMN_NAME).join(", "));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("V19_MIGRATION_FAILED:", err);
  process.exit(1);
});
