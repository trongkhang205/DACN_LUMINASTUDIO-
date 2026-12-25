import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { adminGuard } from "@/lib/auth-utils";
import { getAIRouterStatusSnapshot, probeOllamaModels } from "@/lib/gemini";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;

  const routerSnapshot = getAIRouterStatusSnapshot();
  const localOllamaModels = await probeOllamaModels(true);

  const apiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";

  if (!apiKey) {
    return NextResponse.json({
      success: localOllamaModels.length > 0,
      primaryLocalModel: routerSnapshot.preferredLocalModel,
      localOllamaModels,
      routerSnapshot,
      message:
        localOllamaModels.length > 0
          ? "Chưa cấu hình GEMINI_API_KEY (Cloud dự phòng), hệ thống đang dùng Ollama Local."
          : "Chưa cấu hình GEMINI_API_KEY và Ollama Local chưa hoạt động.",
      totalModels: 0,
      generateContentModelsCount: 0,
      testResults: {},
      supportedModels: [],
    });
  }

  try {
    // 1. Lấy danh sách models từ Google ListModels API
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    const data = await res.json();

    if (!res.ok) {
      return NextResponse.json({
        success: false,
        message: "Google API trả về lỗi khi gọi ListModels",
        error: data,
      }, { status: res.status });
    }

    const rawModels: any[] = data.models || [];
    const supportedModels = rawModels
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => ({
        name: m.name.replace(/^models\//, ""),
        displayName: m.displayName,
        description: m.description,
        supportedMethods: m.supportedGenerationMethods,
      }));

    // 2. Thử nghiệm gọi thực tế model đầu tiên
    const genAI = new GoogleGenerativeAI(apiKey);
    const testResults: Record<string, string> = {};

    const testCandidates = supportedModels.slice(0, 3).map((m) => m.name);
    for (const mName of testCandidates) {
      try {
        const model = genAI.getGenerativeModel({ model: mName });
        const result = await model.generateContent("Trả lời duy nhất 1 từ: OK");
        testResults[mName] = `✅ Thành công: ${result.response.text().trim()}`;
      } catch (err: any) {
        testResults[mName] = `❌ Thất bại: ${err.message}`;
      }
    }

    return NextResponse.json({
      success: true,
      primaryLocalModel: routerSnapshot.preferredLocalModel,
      localOllamaModels,
      routerSnapshot,
      apiKeyPrefix: apiKey.substring(0, 8) + "...",
      totalModels: rawModels.length,
      generateContentModelsCount: supportedModels.length,
      testResults,
      supportedModels: supportedModels.map((m) => m.name),
    });
  } catch (error: any) {
    return NextResponse.json({
      success: false,
      message: error.message || "Lỗi kiểm tra Gemini",
    }, { status: 500 });
  }
}
