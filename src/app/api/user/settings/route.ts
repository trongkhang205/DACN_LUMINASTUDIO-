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

    // [V37-M02] Bọc read + merge + upsert nguyên tử trong $transaction chống mất trường khi PATCH đồng thời
    const saved = await prisma.$transaction(async (tx) => {
      const existingRows = await tx.$queryRaw<any[]>`
        SELECT TOP 1
          [theme], [fontSize], [fontFamily], [ttsVoiceType], [autoPlay],
          [titleDisplayMode], [lineHeight], [readerTheme], [karaokeEnabled]
        FROM [dbo].[UserSettings] WITH (UPDLOCK, HOLDLOCK)
        WHERE [userId] = ${userId}
      `;
      const current = normalizeRow(existingRows?.[0]);
      const next: SyncedUserSettings = { ...current };

      if (body.theme !== undefined) {
        const t = Number(body.theme);
        if (![0, 1, 2].includes(t)) {
          throw new Error("VALIDATION:Giá trị theme phải là 0, 1 hoặc 2");
        }
        next.theme = t;
      }

      if (body.fontSize !== undefined) {
        const fs = Math.round(Number(body.fontSize));
        if (!Number.isFinite(fs) || fs < 12 || fs > 34) {
          throw new Error("VALIDATION:Cỡ chữ phải nằm trong khoảng 12–34px");
        }
        next.fontSize = fs;
      }

      if (body.lineHeight !== undefined) {
        const lh = Number(body.lineHeight);
        if (!Number.isFinite(lh) || lh < 1.2 || lh > 3.0) {
          throw new Error("VALIDATION:Giãn dòng phải nằm trong khoảng 1.2–3.0");
        }
        next.lineHeight = Number(lh.toFixed(2));
      }

      if (body.fontFamily !== undefined) {
        if (typeof body.fontFamily !== "string" || !ALLOWED_FONTS.has(body.fontFamily.trim())) {
          throw new Error("VALIDATION:Font chữ không được hỗ trợ");
        }
        next.fontFamily = body.fontFamily.trim();
      }

      if (body.titleDisplayMode !== undefined) {
        if (typeof body.titleDisplayMode !== "string" || !ALLOWED_TITLE_MODES.has(body.titleDisplayMode)) {
          throw new Error("VALIDATION:Chế độ tên truyện phải là vi, bilingual hoặc original");
        }
        next.titleDisplayMode = body.titleDisplayMode as SyncedUserSettings["titleDisplayMode"];
      }

      if (body.readerTheme !== undefined) {
        if (typeof body.readerTheme !== "string" || !ALLOWED_READER_THEMES.has(body.readerTheme.trim())) {
          throw new Error("VALIDATION:Giao diện đọc không hợp lệ");
        }
        next.readerTheme = body.readerTheme.trim();
      }

      if (body.ttsVoiceType !== undefined) {
        if (body.ttsVoiceType !== null && (typeof body.ttsVoiceType !== "string" || body.ttsVoiceType.length > 64)) {
          throw new Error("VALIDATION:Mã giọng đọc không hợp lệ");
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
      await tx.$executeRaw`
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
      return next;
    });

    return NextResponse.json({
      success: true,
      settings: saved,
    });
  } catch (error: any) {
    if (typeof error?.message === "string" && error.message.startsWith("VALIDATION:")) {
      return NextResponse.json({ error: error.message.slice("VALIDATION:".length) }, { status: 400 });
    }
    console.error("[PATCH /api/user/settings] Error:", error?.message);
    return NextResponse.json({ error: "Không thể lưu cài đặt người dùng" }, { status: 500 });
  }
}
