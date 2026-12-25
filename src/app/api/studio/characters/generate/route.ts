import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateStudioImage } from "@/lib/studio/image-gen";
import { expandCharacterFromPrompt } from "@/lib/studio/comic-ai";
import { deleteStudioUploadSafely } from "@/lib/studio/page-composer";
import {
  buildNegativePrompt,
  CHARACTER_EXPRESSION_PRESETS,
  compileAnimePrompt,
  detectGenderHint,
  extractCharacterTraitsForScene,
  getArtStyleById,
} from "@/lib/studio/styles";
import { z } from "zod";

const GenerateCharacterSchema = z.object({
  mode: z.enum(["create", "reroll", "variant", "multiview"]).default("create"),
  projectId: z.string().min(1),
  characterId: z.string().optional(),
  userPromptVi: z.string().trim().max(50_000).optional(),
  name: z.string().trim().max(160).optional(),
  alias: z.string().trim().max(200).optional(),
  role: z.string().trim().max(80).optional(),
  personality: z.string().trim().max(10_000).optional(),
  catchphrase: z.string().trim().max(2_000).optional(),
  appearancePromptEn: z.string().trim().max(8_000).optional(),
  negativePromptEn: z.string().trim().max(2_000).optional(),
  variantId: z.string().optional(),
  customVariantPrompt: z.string().max(2_000).optional(),
  artStyle: z.string().trim().max(40).optional(),
  quality: z.enum(["draft", "fast", "ultra"]).default("fast"),
  seed: z.number().int().min(1).max(2_147_000_000).optional(),
  unloadAfter: z.boolean().optional().default(true),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; role?: number } | undefined;
    if (!user?.id) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để tạo hình nhân vật." },
        { status: 401 }
      );
    }

    // Quota công bằng cho người đọc thường (25 ảnh/giờ); Admin không giới hạn
    if ((user.role || 0) < 1) {
      const rl = checkRateLimit(`studio-img:${user.id}`, 25, 3_600_000);
      if (!rl.allowed) {
        return NextResponse.json(
          {
            success: false,
            message: `Bạn đã dùng hết hạn mức vẽ ảnh giờ này. Vui lòng thử lại sau ${Math.ceil(rl.retryAfterSec / 60)} phút.`,
          },
          { status: 429 }
        );
      }
    }

    const parsed = GenerateCharacterSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Thiếu thông tin tạo nhân vật." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const project = await prisma.studioProject.findUnique({ where: { id: body.projectId } });
    if (!project) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (project.userId !== user.id) {
      return NextResponse.json({ success: false, message: "Bạn không sở hữu bộ truyện này." }, { status: 403 });
    }

    const effectiveArtStyle = body.artStyle || project.artStyle;
    const style = getArtStyleById(effectiveArtStyle);

    // Chế độ 1: Tạo biểu cảm / tư thế mới từ nhân vật đã khóa ngoại hình
    if (body.mode === "variant" && body.characterId) {
      const existing = await prisma.studioCharacter.findUnique({ where: { id: body.characterId } });
      if (!existing || existing.projectId !== project.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy nhân vật." }, { status: 404 });
      }
      const preset = CHARACTER_EXPRESSION_PRESETS.find((p) => p.id === body.variantId);
      const label = preset?.label || "Biến thể mới";
      const exprPrompt = body.customVariantPrompt?.trim() || preset?.promptEn || "dynamic portrait";
      const gender = detectGenderHint(`${existing.name} ${existing.userPromptVi || ""} ${existing.appearancePromptEn}`);
      const cleanTraits = extractCharacterTraitsForScene(existing.appearancePromptEn) || existing.appearancePromptEn;
      const fullPrompt = compileAnimePrompt(
        `${exprPrompt}, ${cleanTraits}`,
        project.artStyle,
        "solo, upper body portrait",
        gender
      );

      const img = await generateStudioImage({
        prompt: fullPrompt,
        negativePrompt: existing.negativePromptEn || buildNegativePrompt(project.artStyle, gender),
        width: 768,
        height: 1024,
        quality: body.quality,
        seed: body.seed ?? existing.seed + Math.floor(Math.random() * 500 + 1),
        userId: user.id,
        prefix: "char_var",
        referenceImageUrl: existing.avatarUrl,
        ipAdapterScale: 0.52,
        unloadAfter: body.unloadAfter,
      });

      let variants: Array<{ label: string; prompt: string; imageUrl: string; seed: number; provider: string }> = [];
      try {
        variants = existing.variantsJson ? JSON.parse(existing.variantsJson) : [];
      } catch {
        variants = [];
      }
      variants.unshift({
        label,
        prompt: exprPrompt,
        imageUrl: img.imageUrl,
        seed: img.seed,
        provider: img.provider,
      });

      const kept = variants.slice(0, 8);
      const evicted = variants.slice(8);
      const updated = await prisma.studioCharacter.update({
        where: { id: existing.id },
        data: { variantsJson: JSON.stringify(kept) },
      });
      for (const oldVar of evicted) {
        if (oldVar?.imageUrl && oldVar.imageUrl !== existing.avatarUrl) {
          deleteStudioUploadSafely(oldVar.imageUrl, user.id);
        }
      }

      return NextResponse.json({ success: true, character: updated, generation: img });
    }

    // [V35-G4] Chế độ 1B: Khóa Sâu 3 Góc tùy chọn (tạo thêm góc nghiêng 3/4 + toàn thân trang phục lưu vào variantsJson)
    if (body.mode === "multiview" && body.characterId) {
      const existing = await prisma.studioCharacter.findUnique({ where: { id: body.characterId } });
      if (!existing || existing.projectId !== project.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy nhân vật." }, { status: 404 });
      }
      const gender = detectGenderHint(`${existing.name} ${existing.userPromptVi || ""} ${existing.appearancePromptEn}`);
      const cleanTraits = extractCharacterTraitsForScene(existing.appearancePromptEn) || existing.appearancePromptEn;
      const neg = existing.negativePromptEn || buildNegativePrompt(effectiveArtStyle, gender);

      const angleSpecs = [
        {
          angle: "three_quarter",
          label: "Góc nghiêng 3/4 (Khóa sâu)",
          promptEn: "three-quarter side profile view, dynamic head turn, sharp anime eyes, looking right",
          width: 768,
          height: 1024,
        },
        {
          angle: "full_body",
          label: "Toàn thân trang phục (Khóa sâu)",
          promptEn: "full body standing combat ready pose, clear outfit and weapon details, clean neutral background",
          width: 768,
          height: 1024,
        },
      ];

      let variants: Array<{
        angle?: string;
        label: string;
        prompt: string;
        imageUrl: string;
        seed: number;
        provider: string;
      }> = [];
      try {
        variants = existing.variantsJson ? JSON.parse(existing.variantsJson) : [];
      } catch {
        variants = [];
      }

      const generatedAngles: typeof variants = [];
      for (let i = 0; i < angleSpecs.length; i++) {
        const spec = angleSpecs[i];
        const fullPrompt = compileAnimePrompt(
          `${spec.promptEn}, ${cleanTraits}`,
          effectiveArtStyle,
          "solo",
          gender
        );
        const img = await generateStudioImage({
          prompt: fullPrompt,
          negativePrompt: neg,
          width: spec.width,
          height: spec.height,
          quality: body.quality,
          seed: (existing.seed + (i + 1) * 101) % 2_000_000_000,
          userId: user.id,
          prefix: `char_${spec.angle}`,
          referenceImageUrl: existing.avatarUrl,
          ipAdapterScale: 0.54,
          unloadAfter: i === angleSpecs.length - 1 ? body.unloadAfter : false,
        });
        generatedAngles.push({
          angle: spec.angle,
          label: spec.label,
          prompt: spec.promptEn,
          imageUrl: img.imageUrl,
          seed: img.seed,
          provider: img.provider,
        });
      }

      const merged = [
        ...generatedAngles,
        ...variants.filter((v) => v.angle !== "three_quarter" && v.angle !== "full_body"),
      ].slice(0, 8);

      const updated = await prisma.studioCharacter.update({
        where: { id: existing.id },
        data: { variantsJson: JSON.stringify(merged) },
      });

      return NextResponse.json({
        success: true,
        character: updated,
        generatedAngles,
      });
    }

    // Chế độ 2: Vẽ lại nhân vật hiện có (giữ hồ sơ, đổi seed hoặc prompt đã chỉnh)
    if (body.mode === "reroll" && body.characterId) {
      const existing = await prisma.studioCharacter.findUnique({ where: { id: body.characterId } });
      if (!existing || existing.projectId !== project.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy nhân vật." }, { status: 404 });
      }

      const rawFinalPrompt = (body.appearancePromptEn || existing.appearancePromptEn).trim();
      const gender = detectGenderHint(`${existing.name} ${existing.userPromptVi || ""} ${rawFinalPrompt}`);
      const cleanTraits = extractCharacterTraitsForScene(rawFinalPrompt) || rawFinalPrompt;
      const finalNeg = (body.negativePromptEn || existing.negativePromptEn || buildNegativePrompt(project.artStyle, gender)).trim();
      const compiled = compileAnimePrompt(cleanTraits, project.artStyle, "solo, upper body portrait", gender);
      const img = await generateStudioImage({
        prompt: compiled,
        negativePrompt: finalNeg,
        width: 768,
        height: 1024,
        quality: body.quality,
        seed: body.seed,
        userId: user.id,
        prefix: "char",
        unloadAfter: body.unloadAfter,
      });

      const updated = await prisma.studioCharacter.update({
        where: { id: existing.id },
        data: {
          appearancePromptEn: cleanTraits,
          negativePromptEn: finalNeg,
          avatarUrl: img.imageUrl,
          seed: img.seed,
        },
      });

      // [V37-H35] Dọn ảnh avatar cũ sau khi reroll nếu không còn làm bìa dự án và thuộc đúng user
      if (existing.avatarUrl && existing.avatarUrl !== img.imageUrl && existing.avatarUrl !== project.coverUrl) {
        deleteStudioUploadSafely(existing.avatarUrl, user.id);
      }

      return NextResponse.json({ success: true, character: updated, generation: img });
    }

    // Chế độ 3: Tạo nhân vật mới hoàn toàn từ 1 câu prompt tiếng Việt (hoặc hồ sơ đã mở rộng)
    const promptVi = (body.userPromptVi || body.name || "").trim();
    if (!promptVi && !body.appearancePromptEn) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập mô tả nhân vật trước khi tạo hình." },
        { status: 400 }
      );
    }

    let name = body.name?.trim() || "";
    let alias = body.alias?.trim() || "";
    let role = body.role?.trim() || "Protagonist";
    let personality = body.personality?.trim() || "";
    let catchphrase = body.catchphrase?.trim() || "";
    let appearancePromptEn = body.appearancePromptEn?.trim() || "";
    let negativePromptEn = body.negativePromptEn?.trim() || style.negativeSuffix;

    if (!appearancePromptEn || !name) {
      const expanded = await expandCharacterFromPrompt({
        userPromptVi: promptVi || appearancePromptEn,
        artStyleId: effectiveArtStyle,
        storyTitle: project.title,
      });
      name = name || expanded.name;
      alias = alias || expanded.alias;
      role = body.role || expanded.role;
      personality = personality || expanded.personality;
      catchphrase = catchphrase || expanded.catchphrase;
      appearancePromptEn = appearancePromptEn || expanded.appearancePromptEn;
      negativePromptEn = negativePromptEn || expanded.negativePromptEn;
    }

    const inferredGender = detectGenderHint(`${promptVi} ${appearancePromptEn}`);
    const cleanTraits = extractCharacterTraitsForScene(appearancePromptEn) || appearancePromptEn;
    const finalNeg = negativePromptEn || buildNegativePrompt(effectiveArtStyle, inferredGender);
    const fullPrompt = compileAnimePrompt(
      cleanTraits,
      effectiveArtStyle,
      "solo, upper body portrait",
      inferredGender
    );

    const img = await generateStudioImage({
      prompt: fullPrompt,
      negativePrompt: finalNeg,
      width: 768,
      height: 1024,
      quality: body.quality,
      seed: body.seed,
      userId: user.id,
      prefix: "char",
      unloadAfter: body.unloadAfter,
    });

    const character = await prisma.studioCharacter.create({
      data: {
        projectId: project.id,
        userId: user.id,
        name,
        alias: alias || null,
        role,
        userPromptVi: promptVi || name,
        personality: personality || null,
        catchphrase: catchphrase || null,
        appearancePromptEn: cleanTraits,
        negativePromptEn: finalNeg,
        avatarUrl: img.imageUrl,
        seed: img.seed,
        allowRemix: true,
      },
    });

    // Tự đặt ảnh bìa dự án nếu chưa có
    if (!project.coverUrl) {
      await prisma.studioProject
        .update({ where: { id: project.id }, data: { coverUrl: img.imageUrl } })
        .catch(() => {});
    }

    return NextResponse.json({ success: true, character, generation: img }, { status: 201 });
  } catch (err) {
    console.error("[API Studio Character Generate] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Không thể tạo hình nhân vật lúc này.",
      },
      { status: 500 }
    );
  }
}
