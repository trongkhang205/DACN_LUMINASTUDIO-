import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { isSafeExternalUrl } from "@/lib/url-security";
import { CrawlJobManager } from "@/services/CrawlJobManager";

export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;

  const jobs = CrawlJobManager.list();
  return NextResponse.json({
    success: true,
    runningCount: jobs.filter((j) => j.status === "RUNNING").length,
    queuedCount: jobs.filter((j) => j.status === "QUEUED").length,
    jobs,
  });
}

export async function POST(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const body = await req.json();
    const {
      url,
      urls,
      rebuild = false,
      customCookie = "",
      storyType = 0,
      customChapterSelector = "",
      customContentSelector = "",
      requireApproval = false,
      aiEnrich = true,
      filterBanners = true,
      crawlEngine = "auto",
      mangaLang = "vi",
      maxChapters = 0,
    } = body;

    const validEngines = ["auto", "mangadex", "lncrawl", "html_turbo"] as const;
    const safeEngine = (validEngines as readonly string[]).includes(String(crawlEngine))
      ? (String(crawlEngine) as (typeof validEngines)[number])
      : "auto";
    const safeLang = ["vi", "en", "ja", "ko", "all"].includes(String(mangaLang))
      ? String(mangaLang)
      : "vi";
    const safeMaxChapters = Math.max(0, Math.min(2000, Number(maxChapters) || 0));

    // Hỗ trợ cả 1 URL hoặc mảng nhiều URL (tự động tách theo xuống dòng, khoảng trắng, dấu phẩy, chấm phẩy hoặc dán dính nhau — tối đa 20 bộ!)
    const extractUrlsFromText = (input: string): string[] => {
      const normalized = input.replace(/(https?:\/\/)/gi, " $1");
      const matches = normalized.match(/https?:\/\/[^\s,;"'<>()]+/gi) || [];
      return matches.map((u) => u.trim()).filter(Boolean);
    };

    const rawList: string[] = [];
    if (Array.isArray(urls)) {
      for (const item of urls) {
        if (typeof item === "string" && item.trim()) {
          rawList.push(...extractUrlsFromText(item));
        }
      }
    } else if (typeof url === "string" && url.trim()) {
      rawList.push(...extractUrlsFromText(url));
    }

    const uniqueUrls = Array.from(new Set(rawList)).slice(0, 20);
    if (uniqueUrls.length === 0) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập ít nhất 1 đường dẫn truyện hợp lệ." },
        { status: 400 }
      );
    }

    const acceptedJobs = [];
    const rejected: Array<{ url: string; reason: string }> = [];

    for (const targetUrl of uniqueUrls) {
      const urlCheck = await isSafeExternalUrl(targetUrl);
      if (!urlCheck.safe) {
        rejected.push({ url: targetUrl, reason: urlCheck.reason || "URL không hợp lệ" });
        continue;
      }

      const job = CrawlJobManager.enqueue({
        url: targetUrl,
        rebuild: Boolean(rebuild),
        customCookie: String(customCookie || ""),
        storyType: Number(storyType) === 1 ? 1 : 0,
        customChapterSelector: String(customChapterSelector || ""),
        customContentSelector: String(customContentSelector || ""),
        requireApproval: Boolean(requireApproval),
        aiEnrich: Boolean(aiEnrich),
        filterBanners: Boolean(filterBanners),
        crawlEngine: safeEngine,
        mangaLang: safeLang,
        maxChapters: safeMaxChapters,
        userAgent: req.headers.get("user-agent") || undefined,
      });
      acceptedJobs.push(job);
    }

    if (acceptedJobs.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: `Không có URL nào hợp lệ: ${rejected[0]?.reason || "Vui lòng kiểm tra lại link."}`,
          rejected,
        },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        acceptedJobs.length === 1
          ? "Đã đưa 1 truyện vào hàng đợi cào đa luồng!"
          : `Đã đưa ${acceptedJobs.length} truyện vào hàng đợi cào song song (tối đa 4 truyện cùng lúc)!`,
      job: acceptedJobs[0],
      jobs: acceptedJobs,
      rejected,
    });
  } catch (error) {
    console.error("[Scanner Jobs POST] Error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể khởi tạo tác vụ cào nền" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const clearFinished = searchParams.get("clearFinished");

  if (clearFinished === "1") {
    const removed = CrawlJobManager.clearFinished();
    return NextResponse.json({ success: true, removed });
  }

  if (!id) {
    return NextResponse.json({ success: false, message: "Thiếu id tác vụ" }, { status: 400 });
  }

  const ok = CrawlJobManager.cancel(id);
  return NextResponse.json({ success: ok });
}
