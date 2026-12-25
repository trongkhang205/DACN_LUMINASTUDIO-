-- Apply as a single batch inside a transaction after verifying the target database.
IF OBJECT_ID(N'dbo.CrawlChapterCommit', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.CrawlChapterCommit (
    chapterId NVARCHAR(1000) NOT NULL CONSTRAINT PK_CrawlChapterCommit PRIMARY KEY,
    jobId NVARCHAR(64) NOT NULL,
    runKey CHAR(64) NOT NULL,
    finished BIT NOT NULL CONSTRAINT DF_CrawlChapterCommit_finished DEFAULT 0,
    committedAt DATETIME2 NOT NULL CONSTRAINT DF_CrawlChapterCommit_committedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_CrawlChapterCommit_Chapter FOREIGN KEY (chapterId) REFERENCES dbo.Chapter(id) ON DELETE CASCADE
  );
  CREATE INDEX IX_CrawlChapterCommit_runKey ON dbo.CrawlChapterCommit(runKey,finished);
END;

IF COL_LENGTH('dbo.Story','glossaryRevision') IS NULL
  ALTER TABLE dbo.Story ADD glossaryRevision INT NOT NULL CONSTRAINT DF_Story_glossaryRevision DEFAULT 1;
IF COL_LENGTH('dbo.Chapter','contentRevision') IS NULL
  ALTER TABLE dbo.Chapter ADD contentRevision INT NOT NULL CONSTRAINT DF_Chapter_contentRevision DEFAULT 1;
IF COL_LENGTH('dbo.Chapter','translatedContentRevision') IS NULL
  ALTER TABLE dbo.Chapter ADD translatedContentRevision INT NULL;
IF COL_LENGTH('dbo.Chapter','translatedGlossaryRevision') IS NULL
  ALTER TABLE dbo.Chapter ADD translatedGlossaryRevision INT NULL;
IF COL_LENGTH('dbo.ChapterTranslation','contentRevision') IS NULL
  ALTER TABLE dbo.ChapterTranslation ADD contentRevision INT NULL;
IF COL_LENGTH('dbo.ChapterTranslation','glossaryRevision') IS NULL
  ALTER TABLE dbo.ChapterTranslation ADD glossaryRevision INT NULL;

-- Compare exact bytes even under an accent/case-insensitive SQL collation.
EXEC(N'CREATE OR ALTER TRIGGER dbo.V39ChapterRevision ON dbo.Chapter AFTER UPDATE AS
BEGIN
  SET NOCOUNT ON;
  IF NOT (UPDATE(title) OR UPDATE(contentOriginal) OR UPDATE(storyId)) RETURN;
  UPDATE c SET contentRevision=c.contentRevision+1
  FROM dbo.Chapter c JOIN inserted i ON c.id=i.id JOIN deleted d ON i.id=d.id
  WHERE CONVERT(varbinary(max),i.title)<>CONVERT(varbinary(max),d.title)
     OR CONVERT(varbinary(max),i.contentOriginal)<>CONVERT(varbinary(max),d.contentOriginal)
     OR i.storyId<>d.storyId;
END');

EXEC(N'CREATE OR ALTER TRIGGER dbo.V39GlossaryRevision ON dbo.StoryGlossary AFTER INSERT,UPDATE,DELETE AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.Story SET glossaryRevision=glossaryRevision+1
  WHERE id IN (SELECT storyId FROM inserted UNION SELECT storyId FROM deleted);
END');

-- An unverified legacy column is retained but never promoted to cache.
-- Studio writes Vietnamese as the original. A translation must never supersede it.
EXEC(N'CREATE OR ALTER VIEW dbo.V39ChapterText AS
  SELECT c.id,c.storyId,c.chapterNumber,c.title,c.contentOriginal,c.contentRevision,s.glossaryRevision,
    c.isVIP,c.price,c.createdAt,c.views,
    CASE WHEN a.authored=1 THEN c.contentOriginal ELSE t.content END AS contentTranslated,
    CASE WHEN a.authored=1 THEN c.title ELSE t.title END AS translatedTitle,
    a.authored
  FROM dbo.Chapter c JOIN dbo.Story s ON s.id=c.storyId
  CROSS APPLY (SELECT CONVERT(bit,CASE WHEN c.translatedAt IS NULL AND
    CONVERT(varbinary(max),c.contentOriginal)=CONVERT(varbinary(max),c.contentTranslated)
    THEN 1 ELSE 0 END) AS authored) a
  OUTER APPLY (
    SELECT TOP(1) tr.content,tr.title FROM dbo.ChapterTranslation tr
    WHERE tr.chapterId=c.id AND tr.lang IN (N''vi'',N''vi:ai'')
      AND tr.contentRevision=c.contentRevision AND tr.glossaryRevision=s.glossaryRevision
    ORDER BY CASE WHEN tr.lang=N''vi:ai'' THEN 0 ELSE 1 END
  ) t');
