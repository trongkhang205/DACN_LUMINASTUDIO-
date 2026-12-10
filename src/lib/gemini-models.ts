let cachedModels: string[] | null = null;
let lastFetchTime = 0;

/**
 * Tự động truy vấn danh sách Model text/vision thực tế đang khả dụng cho API Key từ Google ListModels API.
 * Lọc bỏ model embedding/imagen/tts/audio để không gọi nhầm model.
 */
export async function getActiveGeminiModels(apiKey: string): Promise<string[]> {
  const now = Date.now();
  if (cachedModels && cachedModels.length > 0 && now - lastFetchTime < 10 * 60 * 1000) {
    return cachedModels;
  }

  if (apiKey) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.models)) {
          const models = data.models
            .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
            .map((m: any) => m.name.replace(/^models\//, ""))
            .filter(
              (name: string) =>
                !name.includes("embedding") &&
                !name.includes("aqa") &&
                !name.includes("imagen") &&
                !name.includes("-tts") &&
                !name.includes("-image") &&
                !name.includes("audio") &&
                !name.startsWith("gemini-3.1")
            );

          if (models.length > 0) {
            models.sort((a: string, b: string) => {
              const getScore = (m: string) => {
                if (m === "gemini-2.5-flash") return 100;
                if (m === "gemini-2.5-flash-lite") return 95;
                if (m === "gemini-3.5-flash-lite") return 90;
                if (m === "gemini-flash-latest") return 85;
                if (m.includes("2.5-flash")) return 80;
                if (m.includes("flash-lite")) return 75;
                if (m.includes("flash")) return 70;
                if (m.includes("2.5-pro")) return 60;
                return 10;
              };
              return getScore(b) - getScore(a);
            });

            cachedModels = models;
            lastFetchTime = now;
            return models;
          }
        }
      }
    } catch (err: any) {
      console.warn("[Gemini Discovery] Không thể gọi ListModels, dùng danh sách dự phòng:", err.message);
    }
  }

  return [
    "gemini-2.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
  ];
}
