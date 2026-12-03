USE [LuminaNovel];
GO

-- 1. Bang StoryGlossary: Tu dien thuat ngu & quy tac xung ho theo bo truyen
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'StoryGlossary')
BEGIN
    CREATE TABLE [dbo].[StoryGlossary] (
        [id] NVARCHAR(450) NOT NULL PRIMARY KEY,
        [storyId] NVARCHAR(1000) NOT NULL,
        [sourceTerm] NVARCHAR(255) NOT NULL,
        [targetTerm] NVARCHAR(255) NOT NULL,
        [pronounRule] NVARCHAR(255) NULL,
        [note] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL DEFAULT GETDATE(),
        [updatedAt] DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [FK_StoryGlossary_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE CASCADE
    );
    PRINT 'Da tao bang StoryGlossary thanh cong.';
END
GO

-- 2. Bang AITranslationLog: Theo doi thoi gian xu ly & nha cung cap AI cho bao cao benchmark
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AITranslationLog')
BEGIN
    CREATE TABLE [dbo].[AITranslationLog] (
        [id] NVARCHAR(450) NOT NULL PRIMARY KEY,
        [jobId] NVARCHAR(450) NULL,
        [chapterId] NVARCHAR(1000) NULL,
        [provider] NVARCHAR(100) NOT NULL,
        [model] NVARCHAR(100) NOT NULL,
        [bubbleCount] INT NOT NULL DEFAULT 0,
        [latencyMs] INT NOT NULL DEFAULT 0,
        [status] NVARCHAR(50) NOT NULL DEFAULT 'SUCCESS',
        [errorMessage] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    PRINT 'Da tao bang AITranslationLog thanh cong.';
END
GO
