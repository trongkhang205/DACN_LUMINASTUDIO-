-- V39 Gói 08 · Đồng bộ tiến độ đọc & nghe đa thiết bị (Idempotent SQL Server migration)
-- Chỉ áp dụng lên DB QA đã xác minh trước khi phát hành.

IF COL_LENGTH('dbo.ReadingHistory', 'progressAnchor') IS NULL
BEGIN
    ALTER TABLE [dbo].[ReadingHistory] ADD [progressAnchor] NVARCHAR(200) NULL;
END;

IF COL_LENGTH('dbo.ReadingHistory', 'audioPositionMs') IS NULL
BEGIN
    ALTER TABLE [dbo].[ReadingHistory] ADD [audioPositionMs] INT NOT NULL CONSTRAINT [DF_ReadingHistory_audioPositionMs] DEFAULT 0;
END;

IF COL_LENGTH('dbo.ReadingHistory', 'contentVersion') IS NULL
BEGIN
    ALTER TABLE [dbo].[ReadingHistory] ADD [contentVersion] INT NOT NULL CONSTRAINT [DF_ReadingHistory_contentVersion] DEFAULT 0;
END;

IF COL_LENGTH('dbo.ReadingHistory', 'progressVersion') IS NULL
BEGIN
    ALTER TABLE [dbo].[ReadingHistory] ADD [progressVersion] INT NOT NULL CONSTRAINT [DF_ReadingHistory_progressVersion] DEFAULT 1;
END;
