import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// ═══ [V19-Sync] API đồng bộ cài đặt đọc truyện & hiển thị song ngữ xuyên thiết bị (SQL Server) ═══

export interface SyncedUserSettings {
  theme: number;
  fontSize: number;
  fontFamily: string;
  ttsVoiceType: string | null;
  autoPlay: boolean;
  titleDisplayMode: "vi" | "bilingual" | "original";
  lineHeight: number;
  readerTheme: string;
  karaokeEnabled: boolean;
}

const DEFAULT_SETTINGS: SyncedUserSettings = {
  theme: 1,
  fontSize: 18,
  fontFamily: "Lora",
  ttsVoiceType: null,
  autoPlay: false,
  titleDisplayMode: "vi",
  lineHeight: 2.0,
  readerTheme: "default",
  karaokeEnabled: true,
};

const ALLOWED_TITLE_MODES = new Set(["vi", "bilingual", "original"]);
const ALLOWED_FONTS = new Set([
  "Inter",
  "Lora",
  "Merriweather",
  "Newsreader",
  "Noto Serif",
  "Roboto Mono",
  "serif",
  "sans",
  "clean",
  "mono",
]);
const ALLOWED_READER_THEMES = new Set([
  "default",
  "system",
  "light",
  "dark",
  "sepia",
  "paper",
  "cream",
  "white",
  "sage",
  "mint",
  "slate",
  "oled",
  "custom",
]);

function normalizeRow(row: any): SyncedUserSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    theme: typeof row.theme === "number" ? row.theme : DEFAULT_SETTINGS.theme,
    fontSize: typeof row.fontSize === "number" ? row.fontSize : DEFAULT_SETTINGS.fontSize,
    fontFamily: typeof row.fontFamily === "string" && row.fontFamily ? row.fontFamily : DEFAULT_SETTINGS.fontFamily,
    ttsVoiceType: typeof row.ttsVoiceType === "string" ? row.ttsVoiceType : null,
    autoPlay: Boolean(row.autoPlay),
    titleDisplayMode: ALLOWED_TITLE_MODES.has(row.titleDisplayMode)
      ? row.titleDisplayMode
      : DEFAULT_SETTINGS.titleDisplayMode,
    lineHeight: typeof row.lineHeight === "number" ? Number(row.lineHeight.toFixed(2)) : DEFAULT_SETTINGS.lineHeight,
    readerTheme: typeof row.readerTheme === "string" && row.readerTheme ? row.readerTheme : DEFAULT_SETTINGS.readerTheme,
    karaokeEnabled: row.karaokeEnabled === undefined || row.karaokeEnabled === null ? true : Boolean(row.karaokeEnabled),
  };
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rows = await prisma.$queryRaw<any[]>`
      SELECT TOP 1
        [theme], [fontSize], [fontFamily], [ttsVoiceType], [autoPlay],
        [titleDisplayMode], [lineHeight], [readerTheme], [karaokeEnabled]
      FROM [dbo].[UserSettings]
      WHERE [userId] = ${userId}
    `;

    return NextResponse.json({
      success: true,
      settings: normalizeRow(rows?.[0]),
    });
  } catch (error: any) {
    console.error("[GET /api/user/settings] Error:", error?.message);
    return NextResponse.json({ error: "Không thể tải cài đặt người dùng" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Dữ liệu cài đặt không hợp lệ" }, { status: 400 });
    }

    // Đọc hiện trạng để merge partial update an toàn
    const existingRows = await prisma.$queryRaw<any[]>`
      SELECT TOP 1
        [theme], [fontSize], [fontFamily], [ttsVoiceType], [autoPlay],
        [titleDisplayMode], [lineHeight], [readerTheme], [karaokeEnabled]
      FROM [dbo].[UserSettings]
      WHERE [userId] = ${userId}
    `;
    const current = normalizeRow(existingRows?.[0]);
    const next: SyncedUserSettings = { ...current };

    if (body.theme !== undefined) {
      const t = Number(body.theme);
      if (![0, 1, 2].includes(t)) {
        return NextResponse.json({ error: "Giá trị theme phải là 0, 1 hoặc 2" }, { status: 400 });
      }
      next.theme = t;
    }

    if (body.fontSize !== undefined) {
      const fs = Math.round(Number(body.fontSize));
      if (!Number.isFinite(fs) || fs < 12 || fs > 34) {
        return NextResponse.json({ error: "Cỡ chữ phải nằm trong khoảng 12–34px" }, { status: 400 });
      }
      next.fontSize = fs;
    }

    if (body.lineHeight !== undefined) {
      const lh = Number(body.lineHeight);
      if (!Number.isFinite(lh) || lh < 1.2 || lh > 3.0) {
        return NextResponse.json({ error: "Giãn dòng phải nằm trong khoảng 1.2–3.0" }, { status: 400 });
      }
      next.lineHeight = Number(lh.toFixed(2));
    }

    if (body.fontFamily !== undefined) {
      if (typeof body.fontFamily !== "string" || !ALLOWED_FONTS.has(body.fontFamily.trim())) {
        return NextResponse.json({ error: "Font chữ không được hỗ trợ" }, { status: 400 });
      }
      next.fontFamily = body.fontFamily.trim();
    }

    if (body.titleDisplayMode !== undefined) {
      if (typeof body.titleDisplayMode !== "string" || !ALLOWED_TITLE_MODES.has(body.titleDisplayMode)) {
        return NextResponse.json({ error: "Chế độ tên truyện phải là vi, bilingual hoặc original" }, { status: 400 });
      }
      next.titleDisplayMode = body.titleDisplayMode as SyncedUserSettings["titleDisplayMode"];
    }

    if (body.readerTheme !== undefined) {
      if (typeof body.readerTheme !== "string" || !ALLOWED_READER_THEMES.has(body.readerTheme.trim())) {
        return NextResponse.json({ error: "Giao diện đọc không hợp lệ" }, { status: 400 });
      }
      next.readerTheme = body.readerTheme.trim();
    }

    if (body.ttsVoiceType !== undefined) {
      if (body.ttsVoiceType !== null && (typeof body.ttsVoiceType !== "string" || body.ttsVoiceType.length > 64)) {
        return NextResponse.json({ error: "Mã giọng đọc không hợp lệ" }, { status: 400 });
      }
      next.ttsVoiceType = body.ttsVoiceType ? body.ttsVoiceType.trim() : null;
    }

    if (body.autoPlay !== undefined) {
      next.autoPlay = Boolean(body.autoPlay);
    }

    if (body.karaokeEnabled !== undefined) {
      next.karaokeEnabled = Boolean(body.karaokeEnabled);
    }

    const newId = randomUUID();
    await prisma.$executeRaw`
      MERGE [dbo].[UserSettings] WITH (HOLDLOCK) AS target
      USING (SELECT ${userId} AS userId) AS src
      ON target.[userId] = src.userId
      WHEN MATCHED THEN
        UPDATE SET
          [theme] = ${next.theme},
          [fontSize] = ${next.fontSize},
          [fontFamily] = ${next.fontFamily},
          [ttsVoiceType] = ${next.ttsVoiceType},
          [autoPlay] = ${next.autoPlay ? 1 : 0},
          [titleDisplayMode] = ${next.titleDisplayMode},
          [lineHeight] = ${next.lineHeight},
          [readerTheme] = ${next.readerTheme},
          [karaokeEnabled] = ${next.karaokeEnabled ? 1 : 0}
      WHEN NOT MATCHED THEN
        INSERT ([id], [userId], [theme], [fontSize], [fontFamily], [ttsVoiceType], [autoPlay], [titleDisplayMode], [lineHeight], [readerTheme], [karaokeEnabled])
        VALUES (${newId}, ${userId}, ${next.theme}, ${next.fontSize}, ${next.fontFamily}, ${next.ttsVoiceType}, ${next.autoPlay ? 1 : 0}, ${next.titleDisplayMode}, ${next.lineHeight}, ${next.readerTheme}, ${next.karaokeEnabled ? 1 : 0});
    `;

    return NextResponse.json({
      success: true,
      settings: next,
    });
  } catch (error: any) {
    console.error("[PATCH /api/user/settings] Error:", error?.message);
    return NextResponse.json({ error: "Không thể lưu cài đặt người dùng" }, { status: 500 });
  }
}
