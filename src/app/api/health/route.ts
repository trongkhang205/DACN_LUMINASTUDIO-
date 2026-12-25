import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function probeHttp(url: string, timeoutMs = 1500): Promise<{ online: boolean; latencyMs: number; ready?:boolean; blocked?:boolean }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const info = await res.json().catch(()=>null);
    const ready = url.endsWith("/api/tags") ? Array.isArray(info?.models) && info.models.some(
      (item:{name?:string})=>item?.name===(process.env.OLLAMA_MODEL || "lumina-story:4b"))
      : info?.model_ready === true && info?.cuda !== false;
    return { online: res.ok, blocked:info?.gpu_blocked===true, ready: res.ok && ready, latencyMs: Date.now() - t0 };
  } catch {
    return { online: false, latencyMs: Date.now() - t0 };
  }
}

export async function GET() {
  const aiServiceBase = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
    .trim()
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");
  const comicRendererBase = (process.env.COMIC_RENDERER_URL || process.env.LOCAL_COMIC_RENDERER_URL || "http://127.0.0.1:8002")
    .trim()
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");
  const ollamaBase = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434")
    .trim()
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");

  const [database, aiService, comicRenderer, ollama] = await Promise.all([
    (async () => {
      const t0 = Date.now();
      try {
        await prisma.$queryRawUnsafe("SELECT 1 AS ok");
        return { online: true, latencyMs: Date.now() - t0 };
      } catch {
        return { online: false, latencyMs: Date.now() - t0 };
      }
    })(),
    probeHttp(`${aiServiceBase}/health`, 1500),
    probeHttp(`${comicRendererBase}/health`, 1500),
    probeHttp(`${ollamaBase}/api/tags`, 1200),
  ]);

  const status = database.online ? "ok" : "degraded";
  return NextResponse.json(
    {
      status,
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      capabilities: {
        read: database.online,
        translate: aiService.online && !ollama.blocked,
        render: Boolean(comicRenderer.ready && !ollama.blocked),
        localAI: Boolean(ollama.ready),
      },
      services: {
        database,
        aiService,
        comicRenderer,
        ollama,
      },
    },
    { status: database.online ? 200 : 503 }
  );
}
