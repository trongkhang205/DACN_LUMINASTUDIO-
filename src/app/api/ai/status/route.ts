import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { getAIRouterStatusSnapshot } from "@/lib/gemini";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;

  const routerSnap = getAIRouterStatusSnapshot();
  const ollamaBase = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434")
    .trim()
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");
  const aiServiceBase = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
    .trim()
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");
  const comicRendererBase = (process.env.COMIC_RENDERER_URL || "http://127.0.0.1:8002")
    .trim()
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");

  const [ollamaResult, aiServiceResult, comicRendererResult, dbResult] = await Promise.all([
    (async () => {
      try {
        const [tagsRes, psRes] = await Promise.all([
          fetch(`${ollamaBase}/api/tags`, { signal: AbortSignal.timeout(1500), cache: "no-store" }),
          fetch(`${ollamaBase}/api/ps`, { signal: AbortSignal.timeout(1500), cache: "no-store" }).catch(() => null),
        ]);
        if (!tagsRes.ok) {
          return {
            online: false,
            baseUrl: ollamaBase,
            installedModels: [] as string[],
            loadedModels: [] as Array<{ name: string; vramMb: number; contextLen: number }>,
          };
        }
        const tagsData = await tagsRes.json();
        const installedModels: string[] = Array.isArray(tagsData?.models)
          ? tagsData.models.map((m: any) => String(m?.name || "")).filter(Boolean)
          : [];
        let loadedModels: Array<{ name: string; vramMb: number; contextLen: number }> = [];
        if (psRes && psRes.ok) {
          const psData = await psRes.json().catch(() => null);
          if (Array.isArray(psData?.models)) {
            loadedModels = psData.models.map((m: any) => ({
              name: String(m?.name || ""),
              vramMb: Math.round(Number(m?.size_vram || m?.size || 0) / (1024 * 1024)),
              contextLen: Number(m?.context_length || 4096),
            }));
          }
        }
        return {
          online: true,
          baseUrl: ollamaBase,
          installedModels,
          loadedModels,
        };
      } catch {
        return {
          online: false,
          baseUrl: ollamaBase,
          installedModels: [] as string[],
          loadedModels: [] as Array<{ name: string; vramMb: number; contextLen: number }>,
        };
      }
    })(),
    (async () => {
      try {
        const res = await fetch(`${aiServiceBase}/health`, {
          signal: AbortSignal.timeout(2000),
          cache: "no-store",
        });
        if (!res.ok) return { online: false };
        const data = await res.json();
        return {
          online: true,
          version: data?.version || "2.4.0",
          gpu: data?.gpu || null,
          engines: data?.engines || null,
          bulkheads: data?.bulkheads || null,
        };
      } catch {
        return { online: false };
      }
    })(),
    (async () => {
      try {
        const res = await fetch(`${comicRendererBase}/health`, {
          signal: AbortSignal.timeout(1800),
          cache: "no-store",
        });
        if (!res.ok) return { online: false };
        const data = await res.json().catch(() => ({}));
        return {
          online: true,
          loaded: Boolean(data?.loaded),
          model: data?.model || "Animagine XL 4.0",
          vramUsedMb: typeof data?.vram_used_mb === "number" ? data.vram_used_mb : 0,
        };
      } catch {
        return { online: false };
      }
    })(),
    (async () => {
      const t0 = Date.now();
      try {
        await prisma.$queryRawUnsafe("SELECT 1 AS ok");
        return { online: true, latencyMs: Date.now() - t0 };
      } catch {
        return { online: false, latencyMs: Date.now() - t0 };
      }
    })(),
  ]);

  const pref = routerSnap.preferredLocalModel;
  const isPrimaryInstalled = ollamaResult.installedModels.some(
    (m) => m === pref || m.startsWith(`${pref}:`)
  );
  const loadedPrimary = ollamaResult.loadedModels.find(
    (m) => m.name === pref || m.name.startsWith(`${pref}:`)
  );

  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    ollama: {
      ...ollamaResult,
      preferredModel: pref,
      isPrimaryInstalled,
      isPrimaryLoaded: Boolean(loadedPrimary),
      primaryVramMb: loadedPrimary?.vramMb ?? 0,
    },
    aiService: aiServiceResult,
    comicRenderer: comicRendererResult,
    router: routerSnap,
    database: dbResult,
  });
}
