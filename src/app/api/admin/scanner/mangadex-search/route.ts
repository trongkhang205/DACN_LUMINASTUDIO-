import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { adminGuard } from "@/lib/auth-utils";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  const lang = (searchParams.get("lang") || "vi").trim();
  const limit = Math.max(1, Math.min(20, Number(searchParams.get("limit") || 10)));

  if (!q) {
    return NextResponse.json({ success: true, items: [] });
  }

  const aiServiceUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001").replace(/\/+$/, "");
  const headers: Record<string, string> = {};
  if (process.env.AI_SERVICE_SECRET) {
    headers["X-Internal-API-Key"] = process.env.AI_SERVICE_SECRET;
  }

  try {
    const res = await axios.get(`${aiServiceUrl}/api/v1/crawl/mangadex/search`, {
      params: { q, lang, limit },
      headers,
      timeout: 20000,
    });
    return NextResponse.json({
      success: true,
      items: Array.isArray(res.data?.items) ? res.data.items : [],
    });
  } catch (err: any) {
    console.error("[MangaDex Search API] Error:", err?.message || err);
    return NextResponse.json(
      {
        success: false,
        message: "Không thể kết nối MangaDex API (hãy kiểm tra AI Service :8001 đang chạy).",
        items: [],
      },
      { status: 502 }
    );
  }
}
