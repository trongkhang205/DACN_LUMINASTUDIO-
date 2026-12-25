import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  askGemini,
  askGeminiMultimodal,
  hasUnexpectedHanziLeak,
  probeOllamaModels,
  resetHybridAICachesForTests,
} from "@/lib/gemini";

describe("[V24-LuminaFirst] Local-First AI Priority (lumina-story:4b -> Gemini -> Groq) + Overflow Guard", () => {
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
    delete process.env.AI_PRIORITY_MODE;
    delete process.env.AI_LOCAL_ONLY;
    delete process.env.OLLAMA_MAX_CONCURRENCY;
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
    resetHybridAICachesForTests();
    vi.restoreAllMocks();
  });

  it("uses fine-tuned lumina-story:4b as Priority #1 and strips leading header tags without touching Cloud APIs", async () => {
    process.env.GROQ_API_KEY = "gsk_should_not_be_called";
    let groqCalls = 0;
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("api.groq.com")) {
        groqCalls++;
        return new Response("Should not be called", { status: 500 });
      }
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5:3b" }, { name: "lumina-story:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        const body = JSON.parse(String(init?.body || "{}"));
        expect(body.model).toBe("lumina-story:4b");
        return new Response(
          JSON.stringify({
            message: { content: "</tool_call>\n\n<tool_call>\n\nĐạo hữu xin lưu bước, Mục Trần đã tới!" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await askGemini("Dịch câu tu tiên");
    expect(result).toBe("Đạo hữu xin lưu bước, Mục Trần đã tới!");
    expect(groqCalls).toBe(0);
  });

  it("overflows immediately to Cloud fallback when local concurrency slots are full (anti-contention)", async () => {
    process.env.GROQ_API_KEY = "gsk_overflow_backup";
    process.env.OLLAMA_MAX_CONCURRENCY = "1";
    let releaseFirstLocal!: () => void;
    const firstLocalGate = new Promise<void>((resolve) => {
      releaseFirstLocal = resolve;
    });
    let localChatCalls = 0;

    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "lumina-story:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        localChatCalls++;
        await firstLocalGate;
        return new Response(
          JSON.stringify({ message: { content: "Kết quả từ lumina-story:4b (Luồng #1)" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.includes("api.groq.com/openai/v1/chat/completions")) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "Kết quả tràn luồng từ Groq Dự Phòng (Luồng #2)" } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const p1 = askGemini("Yêu cầu 1 chiếm slot GPU");
    // Chờ p1 vượt qua probe /api/tags và vào đúng /api/chat
    await new Promise((r) => setTimeout(r, 20));
    const p2 = askGemini("Yêu cầu 2 tràn slot phải rẽ ngay sang Groq");

    const res2 = await p2;
    expect(res2).toBe("Kết quả tràn luồng từ Groq Dự Phòng (Luồng #2)");
    expect(localChatCalls).toBe(1);

    releaseFirstLocal();
    const res1 = await p1;
    expect(res1).toBe("Kết quả từ lumina-story:4b (Luồng #1)");
  });

  it("falls back to Groq Cloud seamlessly when Ollama local is offline", async () => {
    process.env.GROQ_API_KEY = "gsk_test_mock_key_123456";
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith("/api/tags")) {
        throw new Error("ECONNREFUSED");
      }
      if (u.includes("api.groq.com/openai/v1/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Xin chào từ Groq dự phòng!" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await askGemini("Hãy chào độc giả");
    expect(result).toBe("Xin chào từ Groq dự phòng!");
  });

  it("supports cloud_first mode falling back from Groq 429 to Ollama Local", async () => {
    process.env.AI_PRIORITY_MODE = "cloud_first";
    process.env.GROQ_API_KEY = "gsk_test_exhausted_key";
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes("api.groq.com")) {
        return new Response("Rate limit exceeded", { status: 429 });
      }
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "lumina-story:4b" }, { name: "gemma3:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        return new Response(
          JSON.stringify({ message: { content: "Trả lời từ Ollama cục bộ!" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await askGemini("Tóm tắt chương 1");
    expect(result).toBe("Trả lời từ Ollama cục bộ!");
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
        const userMsg = (body.messages || []).find((m: any) => m.role === "user");
        expect(userMsg?.images).toEqual(["AQID"]);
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

  it("recovers JSON trapped in Ollama message.thinking when content is empty and sends think:false", async () => {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "lumina-story:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        const body = JSON.parse(String(init?.body || "{}"));
        expect(body.think).toBe(false);
        return new Response(
          JSON.stringify({
            message: {
              content: "",
              thinking: '\n</tool_call>\n\n{"reply":"Gợi ý Phàm Nhân Tu Tiên","recommendedStoryIds":["st-1"]}',
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const out = await askGemini("Gợi ý truyện tu tiên");
    expect(JSON.parse(out).recommendedStoryIds).toEqual(["st-1"]);
  });

  it("blocks Hanzi-leaked local Vietnamese output via QualityGate and falls over to clean backup", async () => {
    expect(hasUnexpectedHanziLeak("Tiểu tử,既然 ngươi dám xông vào đây", "vi")).toBe(true);
    expect(hasUnexpectedHanziLeak("牧尘眼神微凝", "zh-CN")).toBe(false);

    process.env.GROQ_API_KEY = "gsk_clean_backup";
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "lumina-story:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        return new Response(
          JSON.stringify({
            message: { content: "Tiểu tử,既然 ngươi dám xông vào đây!" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.includes("api.groq.com/openai/v1/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Tiểu tử, đã vậy ngươi dám xông vào đây!" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const out = await askGemini("小子，既然你敢闯入此地！", [], { targetLang: "vi" });
    expect(out).toBe("Tiểu tử, đã vậy ngươi dám xông vào đây!");
  });

  it.each(["1","true"])("passes AbortSignal to Ollama fetch and retries locally once under AI_LOCAL_ONLY=%s without calling Cloud", async flag => {
    process.env.AI_LOCAL_ONLY = flag;
    process.env.GROQ_API_KEY = "gsk_must_not_be_called";
    let groqCalls = 0;
    let chatAttempt = 0;
    let sawAbortSignal = false;

    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("api.groq.com")) {
        groqCalls++;
        return new Response("Forbidden in local only", { status: 500 });
      }
      if (u.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "lumina-story:4b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.endsWith("/api/chat")) {
        if (init?.signal instanceof AbortSignal) sawAbortSignal = true;
        chatAttempt++;
        return new Response(
          JSON.stringify({
            message: {
              content:
                chatAttempt === 1
                  ? "Tiểu tử,既然 dám xông vào!"
                  : "Tiểu tử, đã dám xông vào đây!",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Err", { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const out = await askGemini("小子，既然敢闯入！", [], { targetLang: "vi" });
    expect(out).toBe("Tiểu tử, đã dám xông vào đây!");
    expect(sawAbortSignal).toBe(true);
    expect(chatAttempt).toBe(2);
    expect(groqCalls).toBe(0);
  });
});
