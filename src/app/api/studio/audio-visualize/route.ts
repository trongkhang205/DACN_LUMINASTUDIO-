import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { askGemini } from "@/lib/gemini";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateStudioImage } from "@/lib/studio/image-gen";
import { extractJsonObject } from "@/lib/studio/comic-ai";
import {
  buildNegativePrompt,
  checkPromptSafety,
  compileAnimePrompt,
  detectGenderHint,
} from "@/lib/studio/styles";
import { z } from "zod";

const AudioVisualizeSchema = z.object({
  chapterId: z.string().min(1),
  novelTitle: z.string().max(160).optional(),
  excerpt: z.string().trim().min(12).max(1600),
  artStyle: z.string().default("manhua_xianxia"),
});

/**
 * HÌNH DUNG NHANH CẢNH ĐANG NGHE TRÊN AUDIO PLAYER (~5 giây với Hyper-SD 8-step):
 * Cắt đúng đoạn đang đọc -> trích 1 khung minh họa đắt giá nhất -> vẽ siêu tốc không ngắt audio!
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; role?: number } | undefined;
    if (!user?.id) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để dùng tính năng Hình dung Truyện tranh khi nghe Audio." },
        { status: 401 }
      );
    }

    if ((user.role || 0) < 1) {
      const rl = checkRateLimit(`studio-audio-vis:${user.id}`, 30, 3_600_000);
      if (!rl.allowed) {
        return NextResponse.json(
          { success: false, message: `Bạn hình dung quá nhanh, vui lòng thử lại sau ${Math.ceil(rl.retryAfterSec / 60)} phút.` },
          { status: 429 }
        );
      }
    }

    const parsed = AudioVisualizeSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Đoạn văn đang nghe quá ngắn để minh họa." },
        { status: 400 }
      );
    }

    const { chapterId, novelTitle, excerpt, artStyle } = parsed.data;
    const safety = checkPromptSafety(excerpt);
    if (!safety.safe) {
      return NextResponse.json({ success: false, message: safety.reason }, { status: 400 });
    }

    // 1. Dùng lumina-story:4b trích nhanh 1 khung Key Visual + 1 câu trích dẫn đắt giá
    const prompt = [
      `Bạn là họa sĩ minh họa truyện tranh Anime/Manhwa.`,
      `Từ đoạn tiểu thuyết đang được đọc audio dưới đây, hãy trích ra 1 cảnh đắt giá nhất dưới dạng JSON thuần (KHÔNG giải thích):`,
      novelTitle ? `Tên truyện: "${novelTitle}"` : "",
      `Đoạn đang nghe: """${excerpt.slice(0, 900)}"""`,
      `Trả về JSON:`,
      `{`,
      `  "sceneTitleVi": "Tiêu đề ngắn 4-8 từ",`,
      `  "quoteVi": "1 câu trích dẫn hay nhất trong đoạn (dưới 90 ký tự)",`,
      `  "gender": "male" | "female" | "neutral",`,
      `  "imagePromptEn": "Concise 25-35 word Danbooru anime tag prompt describing the key scene, character appearance, action, lighting, camera angle"`,
      `}`,
    ]
      .filter(Boolean)
      .join("\n");

    let sceneTitleVi = novelTitle || "Cảnh đang nghe";
    let quoteVi = excerpt.slice(0, 90);
    let gender = detectGenderHint(excerpt);
    let rawSceneEn = "dramatic east asian fantasy anime scene, cinematic moonlight, atmospheric depth";

    try {
      const llmRaw = await askGemini(prompt, [], {
        temperature: 0.35,
        maxOutputTokens: 320,
        targetLang: "vi",
      });
      const obj = extractJsonObject(llmRaw);
      if (obj) {
        if (typeof obj.sceneTitleVi === "string" && obj.sceneTitleVi.trim()) {
          sceneTitleVi = obj.sceneTitleVi.trim().slice(0, 90);
        }
        if (typeof obj.quoteVi === "string" && obj.quoteVi.trim()) {
          quoteVi = obj.quoteVi.trim().slice(0, 120);
        }
        if (obj.gender === "male" || obj.gender === "female") {
          gender = obj.gender;
        }
        if (typeof obj.imagePromptEn === "string" && obj.imagePromptEn.trim().length > 8) {
          rawSceneEn = obj.imagePromptEn.trim();
        }
      }
    } catch {
      // Fallback sang mô tả cơ bản
    }

    // Seed ổn định theo hash(chapterId + excerpt) để bật lại đúng đoạn sẽ hit Prompt Cache trong 10ms!
    const digest = crypto.createHash("md5").update(`${chapterId}|${artStyle}|${excerpt.slice(0, 200)}`).digest();
    const deterministicSeed = (digest.readUInt32BE(0) % 1_900_000_000) + 1;

    const compiledPrompt = compileAnimePrompt(rawSceneEn, artStyle, undefined, gender);
    const negPrompt = buildNegativePrompt(artStyle, gender);

    const img = await generateStudioImage({
      prompt: compiledPrompt,
      negativePrompt: negPrompt,
      width: 768,
      height: 1024,
      quality: "fast", // Hyper-SD 8-step ~5s cho trải nghiệm nghe audio liền mạch!
      seed: deterministicSeed,
      userId: user.id,
      prefix: "audio_vis",
      unloadAfter: true,
    });

    return NextResponse.json({
      success: true,
      sceneTitleVi,
      quoteVi,
      imageUrl: img.imageUrl,
      provider: img.provider,
      model: img.model,
      latencyMs: img.latencyMs,
      cached: Boolean(img.cached),
    });
  } catch (err) {
    console.error("[API Studio Audio Visualize] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Không thể minh họa cảnh đang nghe lúc này.",
      },
      { status: 500 }
    );
  }
}
