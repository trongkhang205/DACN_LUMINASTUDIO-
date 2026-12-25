import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { askGroqText } from "@/lib/gemini";
import { unloadLocalComicRenderer } from "./image-gen";
import { extractJsonObject } from "./comic-ai";

const ollama = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434")
  .replace("://localhost", "://127.0.0.1")
  .replace(/\/+$/, "");
const model = process.env.OLLAMA_MODEL || "lumina-story:4b";

export async function releaseChapterModel() {
  const result = await fetch(ollama + "/api/generate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, keep_alive: 0, stream: false }),
    signal: AbortSignal.timeout(30000),
  });
  if (!result.ok) throw new Error("Chưa xả được Ollama.");
}

/** Keep a single local model across the scripting phase. A standalone outline unloads on response. */
export async function chapterJson<T extends z.ZodType>(
  schema: T, prompt: string, localOnly: boolean, keepWarm = false, beforeLocal?: () => void
): Promise<z.output<T>> {
  if (!localOnly && process.env.AI_LOCAL_ONLY !== "1") {
    const cloud = await askGroqText(prompt, [], { maxOutputTokens: 3200 }).catch(()=>null);
    if (cloud) {
      const parsed = schema.safeParse(extractJsonObject(cloud));
      if (parsed.success) return parsed.data;
    }
  }
  beforeLocal?.();
  if (!keepWarm) {
    const busy = await prisma.studioRenderJob.findFirst({
      where:{jobType:"chapter_production",status:{in:["SCRIPTING","RENDERING"]}},select:{id:true},
    });
    if (busy) throw new Error("GPU đang sản xuất Chap.");
    await unloadLocalComicRenderer(true);
  }
  const response = await fetch(ollama + "/api/generate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model, prompt, stream: false, think: false, keep_alive: keepWarm ? "5m" : 0,
      format: z.toJSONSchema(schema, {target: "draft-7"}),
      options: { temperature: 0.4, num_ctx: 6144, num_predict: 3200 },
    }),
    signal: AbortSignal.timeout(240000),
  });
  if (!response.ok) throw new Error("Ollama HTTP " + response.status);
  const rawResponse = String((await response.json()).response || "");
  const extracted = extractJsonObject(rawResponse);
  return schema.parse(extracted ?? JSON.parse(rawResponse));
}
