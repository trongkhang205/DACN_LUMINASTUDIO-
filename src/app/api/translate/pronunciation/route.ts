import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { askGeminiMultimodal } from "@/lib/gemini";
import { evaluatePronunciation, getLanguageMeta } from "@/lib/translate-utils";

export const dynamic = "force-dynamic";

const MAX_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB

function normalizeAudioMime(raw: string): string {
  const clean = (raw || "").split(";")[0].trim().toLowerCase();
  if (
    clean === "audio/webm" ||
    clean === "audio/mp4" ||
    clean === "audio/mpeg" ||
    clean === "audio/ogg" ||
    clean === "audio/wav" ||
    clean === "audio/x-wav" ||
    clean === "audio/aac"
  ) {
    return clean === "audio/x-wav" ? "audio/wav" : clean;
  }
  return "audio/webm";
}

function parseJsonFromAi(raw: string): any | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

// ═══ [V18-GĐ3] API Chấm điểm Phát âm AI Multimodal (Gemini 2.5 Flash nghe trực tiếp audio mọi trình duyệt) ═══
export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`pronunciation:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { message: `Bạn luyện nói quá nhanh. Vui lòng đợi ${rl.retryAfterSec} giây.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const contentLen = Number(req.headers.get("content-length") || 0);
    if (contentLen > MAX_AUDIO_BYTES + 128 * 1024) {
      return NextResponse.json({ message: "File ghi âm quá lớn (tối đa 6MB)." }, { status: 413 });
    }

    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { message: "Dữ liệu không hợp lệ (cần gửi multipart/form-data kèm tệp ghi âm)." },
        { status: 400 }
      );
    }
    const audioFile = form.get("audio");
    const targetText = String(form.get("targetText") || "").trim().slice(0, 500);
    const langCode = String(form.get("lang") || "en").trim();
    const browserTranscript = String(form.get("browserTranscript") || "").trim().slice(0, 500);

    if (!targetText) {
      return NextResponse.json({ message: "Thiếu câu mẫu cần luyện phát âm." }, { status: 400 });
    }
    if (!(audioFile instanceof Blob) || audioFile.size < 400) {
      return NextResponse.json(
        { message: "Bản ghi âm quá ngắn hoặc không có tiếng. Hãy giữ Micro ít nhất 1 giây và đọc rõ hơn." },
        { status: 400 }
      );
    }
    if (audioFile.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ message: "File ghi âm vượt quá 6MB." }, { status: 413 });
    }

    const langMeta = getLanguageMeta(langCode);
    const bytes = Buffer.from(await audioFile.arrayBuffer());
    const mimeType = normalizeAudioMime(audioFile.type);
    const base64Audio = bytes.toString("base64");

    const prompt = `Bạn là giám khảo luyện phát âm ngoại ngữ chuyên nghiệp.
Người học vừa đọc to câu mẫu sau bằng ngôn ngữ ${langMeta.label} (${langMeta.speechLocale}):
CÂU MẪU: "${targetText}"

Hãy NGHE KỸ file âm thanh đính kèm và đánh giá trung thực:
1. Ghi lại chính xác những gì bạn nghe được người học thực sự nói vào trường "heardTranscript" (nếu chỉ có tiếng ồn/im lặng không có giọng nói, trả về chuỗi rỗng "").
2. Chấm điểm phát âm khách quan từ 0 đến 100 vào "aiScore" (dựa trên độ rõ âm, trọng âm/thanh điệu, âm cuối và độ khớp câu mẫu; nếu không nghe thấy giọng nói thì 0).
3. Viết 1–2 câu nhận xét ngắn gọn, dễ hiểu bằng Tiếng Việt vào "feedback" để hướng dẫn người học sửa lỗi cụ thể (hoặc khen nếu phát âm tốt).

Trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không bọc markdown):
{
  "hasSpeech": true,
  "heardTranscript": "những gì bạn nghe được bằng ngôn ngữ ${langMeta.label}",
  "aiScore": 85,
  "feedback": "Nhận xét cụ thể bằng tiếng Việt"
}`;

    try {
      const rawAi = await askGeminiMultimodal(
        prompt,
        [{ mimeType, data: base64Audio }],
        { temperature: 0.15, maxOutputTokens: 512 }
      );
      const parsed = parseJsonFromAi(rawAi);

      const hasSpeech = parsed?.hasSpeech !== false;
      const heard =
        (typeof parsed?.heardTranscript === "string" ? parsed.heardTranscript.trim() : "") ||
        browserTranscript;

      if (!hasSpeech || !heard) {
        return NextResponse.json({
          ok: false,
          noSpeech: true,
          message:
            "Chưa nghe rõ giọng nói trong bản ghi âm. Hãy kiểm tra Micro đã bật chưa, đưa gần miệng hơn và đọc rõ câu mẫu nhé!",
        });
      }

      const tokenEval = evaluatePronunciation(targetText, heard, langMeta.code);
      const aiScoreNum = Number(parsed?.aiScore);
      const blendedScore = Number.isFinite(aiScoreNum)
        ? Math.max(0, Math.min(100, Math.round(aiScoreNum * 0.65 + tokenEval.score * 0.35)))
        : tokenEval.score;

      const level =
        blendedScore >= 88
          ? "Xuất sắc (Gần như người bản xứ)"
          : blendedScore >= 72
          ? "Khá tốt (Rõ ràng, dễ hiểu)"
          : blendedScore >= 50
          ? "Trung bình (Cần luyện thêm vài âm)"
          : "Cần luyện lại (Nghe chậm 0.7x và đọc theo)";

      const feedback =
        typeof parsed?.feedback === "string" && parsed.feedback.trim()
          ? parsed.feedback.trim()
          : "Hãy nghe lại bản thu của bạn so sánh với giọng chuẩn 0.7x để chỉnh nhấn âm chuẩn hơn.";

      return NextResponse.json({
        ok: true,
        transcript: heard,
        evaluation: {
          ...tokenEval,
          score: blendedScore,
          level,
        },
        feedback,
        gradedBy: "gemini-audio",
      });
    } catch (aiErr: any) {
      // Fallback an toàn sang Web Speech transcript nếu Gemini tạm bận
      if (browserTranscript) {
        const tokenEval = evaluatePronunciation(targetText, browserTranscript, langMeta.code);
        return NextResponse.json({
          ok: true,
          transcript: browserTranscript,
          evaluation: tokenEval,
          feedback: "Đã chấm điểm nhanh bằng bộ đối chiếu âm tiết (AI âm thanh tạm bận).",
          gradedBy: "browser-fallback",
        });
      }
      console.warn("[Pronunciation API] AI error:", aiErr?.message || aiErr);
      return NextResponse.json(
        { message: "AI chấm điểm phát âm tạm bận, bạn vẫn có thể nghe lại bản thu của mình và thử lại sau vài giây." },
        { status: 503 }
      );
    }
  } catch (err: any) {
    console.error("[Pronunciation API Error]:", err);
    return NextResponse.json({ message: "Không thể xử lý bản ghi âm lúc này." }, { status: 500 });
  }
}
