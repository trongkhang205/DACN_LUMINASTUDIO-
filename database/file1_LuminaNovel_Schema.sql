-- =====================================================================================
-- KỊCH BẢN TẠO VÀ CẤU TRÚC TOÀN DIỆN CƠ SỞ DỮ LIỆU LUMINA NOVEL CHO MICROSOFT SQL SERVER
-- Máy chủ: THUPHAMREX\SQLEXPRESS
-- Tên cơ sở dữ liệu: LuminaNovel
-- =====================================================================================

-- 1. TẠO CƠ SỞ DỮ LIỆU NẾU CHƯA CÓ
IF NOT EXISTS (SELECT name FROM sys.databases WHERE name = N'LuminaNovel')
BEGIN
    CREATE DATABASE LuminaNovel COLLATE Latin1_General_100_CI_AS_SC_UTF8;
    PRINT N'[1/14] Đã tạo thành công cơ sở dữ liệu LuminaNovel.';
END
ELSE
BEGIN
    PRINT N'[1/14] Cơ sở dữ liệu LuminaNovel đã tồn tại, tiến hành cập nhật bảng...';
END
GO

USE LuminaNovel;
GO

-- 2. TẠO BẢNG NGƯỜI DÙNG (User)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'User')
BEGIN
    CREATE TABLE [dbo].[User] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_User] PRIMARY KEY CLUSTERED,
        [username] NVARCHAR(255) NOT NULL CONSTRAINT [UQ_User_username] UNIQUE,
        [email] NVARCHAR(255) NOT NULL CONSTRAINT [UQ_User_email] UNIQUE,
        [passwordHash] NVARCHAR(1000) NULL,
        [provider] INT NOT NULL CONSTRAINT [DF_User_provider] DEFAULT 0, -- 0: Local, 1: Google
        [providerId] NVARCHAR(1000) NULL,
        [avatar] NVARCHAR(1000) NULL,
        [role] INT NOT NULL CONSTRAINT [DF_User_role] DEFAULT 0, -- 0: User, 1: Moderator, 2: Admin/Owner
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_User_createdAt] DEFAULT CURRENT_TIMESTAMP
    );
    PRINT N'[2/14] Đã tạo bảng [User].';
END
GO

-- 3. TẠO BẢNG BỘ TRUYỆN (Story)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Story')
BEGIN
    CREATE TABLE [dbo].[Story] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Story] PRIMARY KEY CLUSTERED,
        [title] NVARCHAR(1000) NOT NULL,
        [author] NVARCHAR(1000) NULL,
        [description] NVARCHAR(MAX) NULL,
        [coverImage] NVARCHAR(1000) NULL,
        [category] NVARCHAR(1000) NULL,
        [mainCharacter] NVARCHAR(1000) NULL,
        [tags] NVARCHAR(MAX) NULL,
        [status] INT NOT NULL CONSTRAINT [DF_Story_status] DEFAULT 0, -- 0: Ongoing, 1: Completed
        [type] INT NOT NULL CONSTRAINT [DF_Story_type] DEFAULT 0, -- 0: Novel, 1: Manga
        [rating] FLOAT(53) NOT NULL CONSTRAINT [DF_Story_rating] DEFAULT 4.5,
        [ratingCount] INT NOT NULL CONSTRAINT [DF_Story_ratingCount] DEFAULT 0,
        [views] INT NOT NULL CONSTRAINT [DF_Story_views] DEFAULT 0,
        [isVIP] BIT NOT NULL CONSTRAINT [DF_Story_isVIP] DEFAULT 0,
        [isApproved] BIT NOT NULL CONSTRAINT [DF_Story_isApproved] DEFAULT 1,
        [sourceUrl] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Story_createdAt] DEFAULT CURRENT_TIMESTAMP
    );

    CREATE NONCLUSTERED INDEX [IX_Story_title] ON [dbo].[Story]([title]);
    CREATE NONCLUSTERED INDEX [IX_Story_author] ON [dbo].[Story]([author]);
    CREATE NONCLUSTERED INDEX [IX_Story_category] ON [dbo].[Story]([category]);
    PRINT N'[3/14] Đã tạo bảng [Story].';
END
GO

-- 4. TẠO BẢNG CHƯƠNG TRUYỆN (Chapter)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Chapter')
BEGIN
    CREATE TABLE [dbo].[Chapter] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Chapter] PRIMARY KEY CLUSTERED,
        [storyId] NVARCHAR(1000) NOT NULL,
        [chapterNumber] INT NOT NULL,
        [title] NVARCHAR(1000) NOT NULL,
        [contentOriginal] NVARCHAR(MAX) NOT NULL,
        [contentTranslated] NVARCHAR(MAX) NULL,
        [translatedAt] DATETIME2 NULL,
        [isVIP] BIT NOT NULL CONSTRAINT [DF_Chapter_isVIP] DEFAULT 0,
        [views] INT NOT NULL CONSTRAINT [DF_Chapter_views] DEFAULT 0,
        [price] INT NOT NULL CONSTRAINT [DF_Chapter_price] DEFAULT 0,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Chapter_createdAt] DEFAULT CURRENT_TIMESTAMP,
        [audioUrl] NVARCHAR(MAX) NULL,
        CONSTRAINT [UQ_Chapter_story_number] UNIQUE NONCLUSTERED ([storyId], [chapterNumber]),
        CONSTRAINT [FK_Chapter_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE NONCLUSTERED INDEX [IX_Chapter_storyId] ON [dbo].[Chapter]([storyId]);
    PRINT N'[4/14] Đã tạo bảng [Chapter].';
END
GO

-- 5. TẠO BẢNG HÌNH ẢNH TRUYỆN TRANH (ChapterImage)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'ChapterImage')
BEGIN
    CREATE TABLE [dbo].[ChapterImage] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_ChapterImage] PRIMARY KEY CLUSTERED,
        [chapterId] NVARCHAR(1000) NOT NULL,
        [url] NVARCHAR(MAX) NOT NULL,
        [order] INT NOT NULL CONSTRAINT [DF_ChapterImage_order] DEFAULT 0,
        CONSTRAINT [FK_ChapterImage_Chapter] FOREIGN KEY ([chapterId]) REFERENCES [dbo].[Chapter]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[5/14] Đã tạo bảng [ChapterImage].';
END
GO

-- 6. TẠO BẢNG VÍ LINH THẠCH (Wallet)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Wallet')
BEGIN
    CREATE TABLE [dbo].[Wallet] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Wallet] PRIMARY KEY CLUSTERED,
        [userId] NVARCHAR(1000) NOT NULL CONSTRAINT [UQ_Wallet_userId] UNIQUE,
        [balance] INT NOT NULL CONSTRAINT [DF_Wallet_balance] DEFAULT 0,
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_Wallet_updatedAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [FK_Wallet_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[6/14] Đã tạo bảng [Wallet].';
END
GO

-- 7. TẠO BẢNG LỊCH SỬ GIAO DỊCH (Transaction)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Transaction')
BEGIN
    CREATE TABLE [dbo].[Transaction] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Transaction] PRIMARY KEY CLUSTERED,
        [walletId] NVARCHAR(1000) NOT NULL,
        [storyId] NVARCHAR(1000) NULL,
        [chapterId] NVARCHAR(1000) NULL,
        [amount] INT NOT NULL,
        [type] INT NOT NULL, -- 0: DEPOSIT, 1: PURCHASE, 2: REFUND
        [status] INT NOT NULL CONSTRAINT [DF_Transaction_status] DEFAULT 1, -- 0: FAILED, 1: SUCCESS, 2: PENDING, 3: REFUNDED
        [note] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Transaction_createdAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [FK_Transaction_Wallet] FOREIGN KEY ([walletId]) REFERENCES [dbo].[Wallet]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT [FK_Transaction_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [FK_Transaction_Chapter] FOREIGN KEY ([chapterId]) REFERENCES [dbo].[Chapter]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    PRINT N'[7/14] Đã tạo bảng [Transaction].';
END
GO

-- 8. TẠO BẢNG BÌNH LUẬN (Comment)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Comment')
BEGIN
    CREATE TABLE [dbo].[Comment] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Comment] PRIMARY KEY CLUSTERED,
        [content] NVARCHAR(MAX) NOT NULL,
        [userId] NVARCHAR(1000) NOT NULL,
        [storyId] NVARCHAR(1000) NOT NULL,
        [chapterId] NVARCHAR(1000) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Comment_createdAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [FK_Comment_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT [FK_Comment_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [FK_Comment_Chapter] FOREIGN KEY ([chapterId]) REFERENCES [dbo].[Chapter]([id]) ON DELETE CASCADE ON UPDATE NO ACTION
    );
    PRINT N'[8/14] Đã tạo bảng [Comment].';
END
GO

-- 9. TẠO BẢNG DẤU TRANG / TỦ SÁCH (Bookmark)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Bookmark')
BEGIN
    CREATE TABLE [dbo].[Bookmark] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Bookmark] PRIMARY KEY CLUSTERED,
        [userId] NVARCHAR(1000) NOT NULL,
        [storyId] NVARCHAR(1000) NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Bookmark_createdAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [UQ_Bookmark_user_story] UNIQUE NONCLUSTERED ([userId], [storyId]),
        CONSTRAINT [FK_Bookmark_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT [FK_Bookmark_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[9/14] Đã tạo bảng [Bookmark].';
END
GO

-- 10. TẠO BẢNG YÊU THÍCH (Like)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Like')
BEGIN
    CREATE TABLE [dbo].[Like] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Like] PRIMARY KEY CLUSTERED,
        [userId] NVARCHAR(1000) NOT NULL,
        [storyId] NVARCHAR(1000) NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Like_createdAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [UQ_Like_user_story] UNIQUE NONCLUSTERED ([userId], [storyId]),
        CONSTRAINT [FK_Like_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT [FK_Like_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[10/14] Đã tạo bảng [Like].';
END
GO

-- 11. TẠO BẢNG LỊCH SỬ ĐỌC (ReadingHistory)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'ReadingHistory')
BEGIN
    CREATE TABLE [dbo].[ReadingHistory] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_ReadingHistory] PRIMARY KEY CLUSTERED,
        [userId] NVARCHAR(1000) NOT NULL,
        [storyId] NVARCHAR(1000) NOT NULL,
        [chapterId] NVARCHAR(1000) NOT NULL,
        [scrollPosition] FLOAT(53) NOT NULL CONSTRAINT [DF_ReadingHistory_scroll] DEFAULT 0,
        [lastReadAt] DATETIME2 NOT NULL CONSTRAINT [DF_ReadingHistory_lastReadAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [UQ_ReadingHistory_user_story] UNIQUE NONCLUSTERED ([userId], [storyId]),
        CONSTRAINT [FK_ReadingHistory_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT [FK_ReadingHistory_Story] FOREIGN KEY ([storyId]) REFERENCES [dbo].[Story]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [FK_ReadingHistory_Chapter] FOREIGN KEY ([chapterId]) REFERENCES [dbo].[Chapter]([id]) ON DELETE CASCADE ON UPDATE NO ACTION
    );
    PRINT N'[11/14] Đã tạo bảng [ReadingHistory].';
END
GO

-- 12. TẠO BẢNG THÔNG BÁO (Notification)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'Notification')
BEGIN
    CREATE TABLE [dbo].[Notification] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_Notification] PRIMARY KEY CLUSTERED,
        [userId] NVARCHAR(1000) NOT NULL,
        [type] INT NOT NULL, -- 0: SYSTEM, 1: NEW_CHAPTER, 2: PROMOTION
        [title] NVARCHAR(1000) NOT NULL,
        [content] NVARCHAR(MAX) NOT NULL,
        [isRead] BIT NOT NULL CONSTRAINT [DF_Notification_isRead] DEFAULT 0,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Notification_createdAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [FK_Notification_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[12/14] Đã tạo bảng [Notification].';
END
GO

-- 13. TẠO BẢNG CẤU HÌNH NGƯỜI DÙNG (UserSettings)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'UserSettings')
BEGIN
    CREATE TABLE [dbo].[UserSettings] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_UserSettings] PRIMARY KEY CLUSTERED,
        [userId] NVARCHAR(1000) NOT NULL CONSTRAINT [UQ_UserSettings_userId] UNIQUE,
        [theme] INT NOT NULL CONSTRAINT [DF_UserSettings_theme] DEFAULT 1, -- 0: Light, 1: Dark, 2: System
        [fontSize] INT NOT NULL CONSTRAINT [DF_UserSettings_fontSize] DEFAULT 16,
        [fontFamily] NVARCHAR(100) NOT NULL CONSTRAINT [DF_UserSettings_fontFamily] DEFAULT N'Inter',
        [ttsVoiceType] NVARCHAR(255) NULL,
        [autoPlay] BIT NOT NULL CONSTRAINT [DF_UserSettings_autoPlay] DEFAULT 0,
        CONSTRAINT [FK_UserSettings_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[13/14] Đã tạo bảng [UserSettings].';
END
GO

-- 14. TẠO BẢNG PHIÊN ĐĂNG NHẬP (RefreshToken)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = N'RefreshToken')
BEGIN
    CREATE TABLE [dbo].[RefreshToken] (
        [id] NVARCHAR(1000) NOT NULL CONSTRAINT [PK_RefreshToken] PRIMARY KEY CLUSTERED,
        [token] NVARCHAR(1000) NOT NULL CONSTRAINT [UQ_RefreshToken_token] UNIQUE,
        [userId] NVARCHAR(1000) NOT NULL,
        [expiryDate] DATETIME2 NOT NULL,
        [isRevoked] BIT NOT NULL CONSTRAINT [DF_RefreshToken_isRevoked] DEFAULT 0,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_RefreshToken_createdAt] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [FK_RefreshToken_User] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
    PRINT N'[14/14] Đã tạo bảng [RefreshToken].';
END
GO

-- =====================================================================================
-- NẠP DỮ LIỆU MẪU BAN ĐẦU (SEED DATA: TÀI KHOẢN ADMIN VÀ TRUYỆN MẪU)
-- =====================================================================================


-- 2. Tạo một bộ truyện mẫu ban đầu để giao diện web hiển thị ngay lập tức
IF NOT EXISTS (SELECT * FROM [dbo].[Story] WHERE [id] = N'sample-story-001')
BEGIN
    DECLARE @StoryId NVARCHAR(100) = N'sample-story-001';

    INSERT INTO [dbo].[Story] (
        [id], [title], [author], [description], [coverImage], 
        [category], [mainCharacter], [tags], [status], [type], 
        [rating], [ratingCount], [views], [isVIP], [isApproved]
    )
    VALUES (
        @StoryId,
        N'Tinh Không Tối Cường Thần Thoại',
        N'Cửu Đương Gia',
        N'Thiếu niên xuyên không vào vũ trụ tinh không vô tận, thức tỉnh hệ thống mô phỏng chư thiên vạn giới, từng bước leo lên đỉnh cao thần thoại!',
        N'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=600&auto=format&fit=crop',
        N'Huyền Huyễn, Tiên Hiệp, Khoa Huyễn',
        N'Lâm Phong',
        N'Tu Tiên, Hệ Thống, Xuyên Không, Bá Đạo',
        0, -- Ongoing
        0, -- Novel
        4.9,
        128,
        1520,
        0,
        1  -- Đã duyệt
    );

    -- Tạo Chương 1
    INSERT INTO [dbo].[Chapter] (
        [id], [storyId], [chapterNumber], [title], [contentOriginal], [views], [price], [isVIP]
    )
    VALUES (
        N'sample-chap-001',
        @StoryId,
        1,
        N'Chương 1: Tinh Thần Thức Tỉnh',
        N'Đêm tĩnh lặng, ánh sao từ dải ngân hà rủ xuống qua khung cửa sổ kính mờ. Lâm Phong mở mắt, cảm giác toàn thân như bị ngàn vạn dòng điện lưu chuyển. Âm thanh máy móc băng lãnh vang lên trong đầu: [Hệ thống Tinh Không Thần Thoại đã kích hoạt...]',
        1500,
        0,
        0
    );

    -- Tạo Chương 2 (VIP mẫu)
    INSERT INTO [dbo].[Chapter] (
        [id], [storyId], [chapterNumber], [title], [contentOriginal], [views], [price], [isVIP]
    )
    VALUES (
        N'sample-chap-002',
        @StoryId,
        2,
        N'Chương 2: Quyết Đấu Thần Vực (VIP)',
        N'Trước mắt Lâm Phong là chiến trường tinh vân bao la ngút ngàn. Những cỗ chiến hạm khổng lồ vỡ vụn trôi dạt giữa hư không...',
        850,
        50,
        1 -- VIP
    );

    PRINT N'[SEED] Đã tạo bộ truyện mẫu: Tinh Không Tối Cường Thần Thoại kèm 2 chương!';
END
GO

PRINT N'=====================================================================================';
PRINT N'[HOÀN TẤT] CƠ SỞ DỮ LIỆU LUMINA NOVEL ĐÃ ĐƯỢC THIẾT LẬP THÀNH CÔNG TRÊN SQL SERVER!';
PRINT N'=====================================================================================';
GO
