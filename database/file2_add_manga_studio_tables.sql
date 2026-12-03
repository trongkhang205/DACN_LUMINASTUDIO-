USE [LuminaNovel];
GO

-- 1. Tao bang MangaTranslationJob quan ly tien trinh dich
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MangaTranslationJob')
BEGIN
    CREATE TABLE [dbo].[MangaTranslationJob] (
        [id] NVARCHAR(450) NOT NULL PRIMARY KEY,
        [chapterId] NVARCHAR(1000) NOT NULL,
        [status] NVARCHAR(50) NOT NULL DEFAULT 'PENDING',
        [totalPages] INT NOT NULL DEFAULT 0,
        [donePages] INT NOT NULL DEFAULT 0,
        [sourceLang] NVARCHAR(10) NOT NULL DEFAULT 'ja',
        [targetLang] NVARCHAR(10) NOT NULL DEFAULT 'vi',
        [errorMessage] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL DEFAULT GETDATE(),
        [updatedAt] DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [FK_MangaTranslationJob_Chapter] FOREIGN KEY ([chapterId]) REFERENCES [dbo].[Chapter]([id]) ON DELETE CASCADE
    );
    CREATE INDEX [IX_MangaTranslationJob_chapterId] ON [dbo].[MangaTranslationJob]([chapterId]);
    PRINT 'Da tao bang MangaTranslationJob thanh cong.';
END
ELSE
BEGIN
    PRINT 'Bang MangaTranslationJob da ton tai.';
END
GO

-- 2. Tao bang MangaPageResult luu ket qua tung trang truyen va toa do bong thoai
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MangaPageResult')
BEGIN
    CREATE TABLE [dbo].[MangaPageResult] (
        [id] NVARCHAR(450) NOT NULL PRIMARY KEY,
        [jobId] NVARCHAR(450) NOT NULL,
        [pageIndex] INT NOT NULL,
        [originalUrl] NVARCHAR(MAX) NOT NULL,
        [inpaintedUrl] NVARCHAR(MAX) NULL,
        [finalUrl] NVARCHAR(MAX) NULL,
        [bubblesData] NVARCHAR(MAX) NULL,
        [status] NVARCHAR(50) NOT NULL DEFAULT 'PENDING',
        [createdAt] DATETIME2 NOT NULL DEFAULT GETDATE(),
        [updatedAt] DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [FK_MangaPageResult_MangaTranslationJob] FOREIGN KEY ([jobId]) REFERENCES [dbo].[MangaTranslationJob]([id]) ON DELETE CASCADE
    );
    CREATE INDEX [IX_MangaPageResult_jobId] ON [dbo].[MangaPageResult]([jobId]);
    PRINT 'Da tao bang MangaPageResult thanh cong.';
END
ELSE
BEGIN
    PRINT 'Bang MangaPageResult da ton tai.';
END
GO
