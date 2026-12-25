import { describe, expect, it, vi } from "vitest";
import axios from "axios";
import { POST } from "@/app/api/studio/dubbing/route";
import { extractInternetMangaDubbingLines } from "@/lib/studio/dubbing";

vi.mock("axios", () => ({ default: { post: vi.fn().mockResolvedValue({ data: {} }) } }));
vi.mock("fs", () => ({ default: { existsSync: () => false } }));

describe("Lồng tiếng đa ngôn ngữ", () => {
  it.each([
    ["ja", "東京駅", "ja-JP-NanamiNeural", true],
    ["ja-JP", "7!", "ja-JP-NanamiNeural", true],
    ["ko", "OK!", "ko-KR-SunHiNeural", false],
    ["fr", "Salut!", "fr-FR-DeniseNeural", true],
    ["auto", "こんにちは", "ja-JP-NanamiNeural", true],
    ["zh-CN", "東京駅", "zh-CN-XiaoxiaoNeural", false],
  ] as const)("chọn giọng %s cho %s", async (language, text, voice, prefer_local) => {
    await POST(new Request("http://localhost/api/studio/dubbing", {
      method: "POST", body: JSON.stringify({ text, language, gender: "female", isNarrator: false, engine: "kokoro" }),
    }));
    expect(axios.post).toHaveBeenLastCalledWith(expect.any(String),
      expect.objectContaining({ text, voice, prefer_local }), expect.anything());
  });

  it("giữ câu một chữ và bỏ dấu câu đơn lẻ", () => {
    const bubbles = ["誰", "?", "雨", "誰？"].map(translatedText => ({ translatedText }));
    expect(extractInternetMangaDubbingLines([{pageIndex: 0, bubbles}]).map(l => l.text)).toEqual(["誰", "雨", "誰？"]);
  });
});
