import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  askGemini,
  askGeminiMultimodal,
  probeOllamaModels,
  resetHybridAICachesForTests,
} from "@/lib/gemini";

describe("[V23-HybridGroqOllama] 3-Tier AI Fallback (Gemini -> Groq -> Ollama)", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetHybridAICachesForTests();
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GROQ_API_KEYS;
    delete process.env.GROQ_API_KEY;
    delete process.env.OLLAMA_MODEL;
    delete process.env.OLLAMA_VISION_MODEL;
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
    resetHybridAICachesForTests();
    vi.restoreAllMocks();
  });

  it("falls back to Groq Cloud when Gemini keys are unavailable", async () => {
    process.env.GROQ_API_KEY = "gsk_test_mock_key_123456";
    const fetchMock = vi.fn(async (url: string | URL) => {
      if (String(url).includes("api.groq.com/openai/v1/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Xin chào từ Groq Llama 3.3!" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await askGemini("Hãy chào độc giả");
    expect(result).toBe("Xin chào từ Groq Llama 3.3!");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back from Groq 429 to Ollama Local unlimited model", async () => {
    process.env.GROQ_API_KEY = "gsk_test_exhausted_key";
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes("api.groq.com")) {
        return new Response("Rate limit exceeded", { status: 429 });
      }
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5:3b" }, { name: "gemma3:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        return new Response(
          JSON.stringify({ message: { content: "Trả lời từ Ollama Qwen2.5 cục bộ!" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await askGemini("Tóm tắt chương 1");
    expect(result).toBe("Trả lời từ Ollama Qwen2.5 cục bộ!");
  });

  it("cascades multimodal image requests through Groq Vision -> Ollama Vision", async () => {
    process.env.GROQ_API_KEY = "gsk_test_vision_key";
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("api.groq.com")) {
        return new Response("Service unavailable", { status: 503 });
      }
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5:3b" }, { name: "gemma3:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        const body = JSON.parse(String(init?.body || "{}"));
        expect(body.model).toBe("gemma3:4b");
        expect(body.messages[0].images).toEqual(["AQID"]);
        return new Response(
          JSON.stringify({ message: { content: '[{"id":"b1","translated":"Xin chào"}]' } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const out = await askGeminiMultimodal("Dịch ảnh", [{ mimeType: "image/jpeg", data: "AQID" }]);
    expect(out).toContain("Xin chào");
  });

  it("returns empty array cleanly when Ollama local server is offline", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const models = await probeOllamaModels(true);
    expect(models).toEqual([]);
  });
});
