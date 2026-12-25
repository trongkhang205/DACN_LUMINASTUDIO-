import { castMember, castKey as normalizeName, panelCast as selectPanelCast, type CastEntry } from "./panel-cast";
import { trimVietnameseCleanly } from "./comic-ai";
import { z } from "zod";
import type { StudioCharacter } from "@prisma/client";
import { ChapterBeatSheet, FormatSchema, lockLocation, sceneContext } from "./chapter-beat-planner";
import { CHAPTER_FORMAT_PRESETS as formats } from "./chapter-rules";
import { buildPlan, MAX_APPEND_BATCH_PAGES, PageSpec, planFits, totalPanels } from "./page-plan";
import { repairInvalidItemsBounded } from "./story-coverage";
import { fitsPageBudget, pageSource, reviewedSource, storyInstructions } from "./story-review";
import { chapterJson } from "./chapter-ai";
import { compileAnimePrompt, buildNegativePrompt, checkPromptSafety, type SceneCategory } from "./styles";
import type { BubbleShape as CanvasBubbleShape } from "@/models/mangaStudio";
import { generateStudioImage, preencodeComicBatchPrompts } from "./image-gen";
import { computePanelLayout, getRecommendedRenderSizeForPanel } from "./layout-geometry";
import { mapPanelsToCanvasBubbles, serializeStudioPagePayload, type StoredPanelDraft } from "./page-payload";
import { composeComicPageImage } from "./page-composer";
import { renderRange } from "./production-timing";
import { placeBubblesAvoidingFaces } from "./bubble-placer";
import { enforceSdxlFloor } from "./panel-quality";
import { planShot, type ShotSceneType } from "./panel-direction";
import { inspectPanel } from "./panel-review";
import { buildFramePlan } from "./frame-plan";
import { resolveSceneContinuity, type ServerProjectLedgerData } from "./scene-continuity";
import type { Checkpoint, Script } from "./chapter-execution";

export const Production = z.object({
  projectId:z.string().uuid(), chapterId:z.string().uuid(), approved:z.literal(true),
  intent:z.enum(["create","append"]).default("create"),
  append:z.object({
    requestId:z.string().uuid(),
    baseRevision:z.string().regex(/^[a-f0-9]{64}$/),
    baseCount:z.number().int().positive(),
    pages:z.array(PageSpec).min(1).max(MAX_APPEND_BATCH_PAGES).optional(),
    instruction:z.string().trim().min(6).max(120000),
  }).optional(),
  formatPreset:FormatSchema, beatSheet:ChapterBeatSheet,
  renderMode:z.enum(["draft_all","fast_all","hybrid_draft_hero"]),
  adaptiveResolution:z.boolean(), artStyle:z.string().trim().min(1).max(60),
  lockedCharacterIds:z.array(z.string().uuid()).max(12), localOnly:z.boolean().default(false),
}).refine(d => {
  const f = formats[d.formatPreset];
  const b = d.beatSheet;
  if (b.review && (!fitsPageBudget(b.review,b.review.source,b.totalPlannedPages) || !reviewedSource(b.review.source,b.review).trim() ||
      (d.append && b.review.source.trim()!==d.append.instruction))) return false;
  const plan = b.pagePlan ?? buildPlan(d.formatPreset,b);
  if ((d.intent==="append")!==Boolean(d.append)) return false;
  if (d.append) {
    if (!b.pagePlan || !checkPromptSafety(d.append.instruction).safe) return false;
    if (b.totalPlannedPages < 1 || b.totalPlannedPages > MAX_APPEND_BATCH_PAGES) return false;
    if (d.append.pages && JSON.stringify(d.append.pages) !== JSON.stringify(plan.pages)) return false;
  } else if (b.totalPlannedPages < f.min || b.totalPlannedPages > f.max) {
    return false;
  }
  return b.scenes.length===f.scenes &&
    planFits(d.formatPreset,b,plan) && b.estimatedPanels===totalPanels(plan) &&
    checkPromptSafety(JSON.stringify({...b,pagePlan:undefined})).safe;
});
export type Production = z.infer<typeof Production>;

type BubbleShape = "oval" | "shout" | "thought" | "box" | "whisper";
type PanelCategory = "character" | "action" | "scenery" | "object";

function toSceneCategory(cat: PanelCategory): SceneCategory {
  return cat === "action" ? "combat" : cat;
}

function toCanvasBubbleShape(shape?: BubbleShape): CanvasBubbleShape {
  if (shape === "thought") return "cloud";
  if (shape === "box") return "caption";
  return shape || "oval";
}

function speakerLabel(label?:string) {
  const name=label?.replace(/[*_\x60#]/g,"").replace(/:\s*$/,"").trim();
  return name && !/^(?:#+\s*)?(?:trang|khung|ô|panel)\s*\d+/i.test(name) ? name : undefined;
}

export function sanitizeSpokenDialogue(raw:string, names:string[]=[], roster:CastEntry[]=[], speaker?:string) {
  const clean=trimVietnameseCleanly(raw,Math.max(120,raw.length));
  const labelName=speakerLabel(speaker);
  const explicit=labelName && (castMember(labelName,roster)?.name ?? labelName);
  const result=(text:string,extractedSpeaker?:string)=>({
    text:trimVietnameseCleanly(text,120), extractedSpeaker:explicit ?? extractedSpeaker,
  });
  const prefix=clean.match(/^([^:]{1,80}):\s*(.+)$/);
  if (!prefix) return result(clean);
  const label=prefix[1].trim();
  const speech=prefix[2];
  const said=label.match(/^(.+?)\s+(?:(?:lạnh lùng|thở hổn hển|nhẹ nhàng|khẽ|mỉm cười)\s+)?(?:nói|đáp|hét(?: lớn)?|hỏi|thốt lên|quát|lẩm bẩm|nhấn mạnh|thì thầm|gầm lên|cười lạnh)$/i);
  const candidate=said?.[1] ?? label;
  const known=castMember(candidate,roster)?.name ??
    [...names,explicit].find(n=>n && normalizeName(n)===normalizeName(candidate));
  if (known) return result(speech,known);
  if (!said) return result(clean);
  const generic=/^(hắn|anh|cậu|ông|cô|nàng|gã|tên|người|lời dẫn|thoại)$/i.test(candidate);
  return result(speech,generic ? undefined : speakerLabel(candidate));
}

/**
 * Quyết định chính xác nhân vật khóa, ảnh IP-Adapter và thẻ đếm chủ thể cho RIÊNG từng khung tranh:
 * - Khung phong cảnh/đồ vật hoặc 0 nhân vật: không gửi avatar IP-Adapter (tránh ép mọi cảnh thành chân dung Kael!)
 * - Khung nhân vật chưa khóa (VD: Đội trưởng Kren): không gửi avatar nhân vật khác (tránh dán mặt Kael lên Kren!)
 * - Khung 1 nhân vật khóa (VD: Ông lão Hàn): chỉ gửi đúng avatar của nhân vật đó + `solo`
 * - Khung 2 nhân vật cùng xuất hiện: gửi thẻ `2people, two distinct characters` + bố cục tách trái/phải
 */
export function resolvePanelSubjectConfig(
  panel: { cast: string[]; castIds?: (string|null)[]; shot: string; sceneCategory?: PanelCategory; prompt: string },
  lockedCast: StudioCharacter[]
): {
  matchedChars: StudioCharacter[];
  referenceImageUrls: string[];
  subjectCountTag: string;
  sceneCategory: PanelCategory;
  ipAdapterScale: number;
} {
  const shotLower = (panel.shot || "").toLowerCase();
  const promptLower = (panel.prompt || "").toLowerCase();
  const isWideOrEstablishing = /\b(wide|establishing|aerial|panorama|long shot|distant|bird.?s.?eye|landscape)\b/i.test(
    shotLower + " " + promptLower
  );
  const subjects = new Map<string,{name:string;member?:StudioCharacter}>();
  for (const [i,name] of panel.cast.entries()) {
    if (!name.trim()) continue;
    const id=panel.castIds?.[i];
    // A saved null denotes an explicitly unlocked subject. Legacy scripts only have names.
    const member=id===undefined ? castMember(name,lockedCast) : lockedCast.find(c=>c.id===id);
    subjects.set(member?.id ?? normalizeName(name),{name,member});
    if (subjects.size===2) break;
  }
  const requestedNames=[...subjects.values()];
  const category: PanelCategory =
    panel.sceneCategory ||
    (requestedNames.length === 0 ? "scenery" : /\b(clash|slash|explosion|fight|attack|leap|strike)\b/i.test(promptLower) ? "action" : "character");

  if (category === "scenery" || category === "object" || requestedNames.length === 0) {
    return {
      matchedChars: [],
      referenceImageUrls: [],
      subjectCountTag: "no humans, environment focus, detailed background",
      sceneCategory: category,
      ipAdapterScale: 0,
    };
  }

  const matchedChars=requestedNames.flatMap(({member})=>member ? [member] : []);
  const isMultiChar = requestedNames.length >= 2;
  const female=requestedNames.map(({name,member})=>/\b(girl|woman|female|1girl|sera|katara|toph)\b|(?:^|\s)(nữ|cô|nàng|bạch dao)(?:\s|$)/i.test(
    name+" "+(member?.appearancePromptEn || (isMultiChar ? "" : panel.prompt))
  ));
  const allFemale=female.every(Boolean);
  const anyFemale=female.some(Boolean);

  let subjectCountTag = "1boy, solo";
  if (isMultiChar) {
    const pairTag = allFemale ? "2girls" : anyFemale ? "1boy, 1girl" : "2boys";
    subjectCountTag = `${pairTag}, two distinct characters clearly separated left and right, medium-wide framing`;
  } else {
    const singleGender = allFemale ? "1girl, solo" : "1boy, solo";
    subjectCountTag = isWideOrEstablishing ? `${singleGender}, full body in environment` : singleGender;
  }

  // Only pass IP-Adapter refs for characters ACTUALLY present in this panel (never bleed Kael into Kren/scenery!)
  const referenceImageUrls = matchedChars
    .slice(0, 2)
    .flatMap(c => (c.avatarUrl ? [c.avatarUrl] : []));

  // Lower IP scale on wide shots or 2-character shots so IP-Adapter doesn't force portrait close-ups
  const ipAdapterScale = isWideOrEstablishing ? 0.42 : isMultiChar ? 0.48 : 0.56;

  return {
    matchedChars,
    referenceImageUrls,
    subjectCountTag,
    sceneCategory: category,
    ipAdapterScale,
  };
}

export async function scriptPage(d:Production, cp:Checkpoint, n:number, beforeLocal:()=>void, roster:CastEntry[]=[]): Promise<Script> {
  const scenes = d.beatSheet.scenes.filter(s=>n>=s.pageStart && n<=s.pageEnd);
  const scene = scenes[0];
  cp.currentSceneIndex = scene.sceneIndex;
  const plan = d.beatSheet.pagePlan ?? buildPlan(d.formatPreset,d.beatSheet);
  const {panelCount:count,layout} = plan.pages[n-1];

  const schema = z.object({
    summary:z.string().min(1),
    panels:z.array(z.object({
      prompt:z.string().min(5),
      dialogue:z.string(),
      shot:z.string(),
      characters:z.array(z.string()).max(2).optional(),
      sceneCategory:z.enum(["character","action","scenery","object"]).optional(),
      speaker:z.string().optional(),
      bubbleType:z.enum(["oval","shout","thought","box","whisper"]).optional(),
    })).length(count),
  });

  // Gather previously used dialogues so the LLM never repeats the same line across pages
  const usedDialogues = Object.entries(cp.scriptsByPage)
    .filter(([k]) => Number(k) < n)
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([, s]) => s.panels.map(p => p.dialogue).filter(Boolean))
    .slice(-12);

  const isSceneStart = n === scene.pageStart;
  const isSceneEnd = n === scene.pageEnd;
  const pageProgressHint = isSceneStart
    ? "Trang MỞ ĐẦU phân cảnh: Ô 1 ưu tiên góc rộng toàn cảnh (wide establishing shot) giới thiệu địa điểm hoặc nhân vật đối diện/phản diện; tránh lặp cận mặt nhân vật chính."
    : isSceneEnd
    ? "Trang KẾT phân cảnh: đẩy lên điểm cao trào/chuyển cảnh, có thể dùng câu thoại đinh của phân cảnh nếu chưa nói ở các trang trước."
    : "Trang GIỮA phân cảnh: luân phiên góc máy giữa các nhân vật KHÁC NHAU (ví dụ Ô 1 góc đối thủ/nhân vật phụ hoặc toàn cảnh 2 người giao đấu, Ô 2 phản ứng/đòn đánh).";

  const sceneForPrompt = {
    ...scene,
    // Chỉ giữ keyDialogueBeatVi ở trang cao trào/cuối cảnh nếu câu này chưa xuất hiện
    keyDialogueBeatVi:
      usedDialogues.some(u => scene.keyDialogueBeatVi && u.toLowerCase().includes(scene.keyDialogueBeatVi.slice(0, 14).toLowerCase()))
        ? ""
        : scene.keyDialogueBeatVi,
  };
  const context = scenes
    .map(s => sceneContext({...(s === scene ? sceneForPrompt : s),
      castNames:s.castNames.map(name=>{
        const member=castMember(name,roster);
        if (!member) return name;
        return castMember(member.name,roster) ? member.name : member.id;
      })}, cp.rollingLedger.at(-1) || "", cp.rollingLedger.slice(-5)))
    .join("\n");

  const review = d.beatSheet.review;
  const source = review && pageSource(review,d.beatSheet.totalPlannedPages,n);
  if (source && source.length>4500) throw new Error("Nguồn quá dài cho một trang. Hãy chia đợt và duyệt lại.");
  const result = await chapterJson(
    schema,
    [
      `Viết riêng trang ${n}/${d.beatSheet.totalPlannedPages} của "${d.beatSheet.chapterTitleVi}", đúng ${count} ô theo thứ tự.`,
      pageProgressHint,
      review && storyInstructions(review),
      source && "Giữ đúng phủ định, số lượng, thời gian và hành động trong đoạn nguồn này: "+source,
      `QUY TẮC BẮT BUỘC VỀ NHÂN VẬT & GÓC MÁY:`,
      "Chỉ chọn nhân vật trong castNames của cảnh. Nếu hai hồ sơ trùng tên, giữ nguyên mã ID trong characters. Không đưa ID vào lời thoại hoặc prompt vẽ.",
      `- Với MỖI ô, ghi rõ trường "characters": CHỈ liệt kê đúng tên nhân vật THỰC SỰ XUẤT HIỆN trong ô đó (tối đa 2 người). Nếu là ô phong cảnh/đồ vật/công trình/vụ nổ thì để characters: [] và sceneCategory: "scenery" hoặc "object".`,
      `- ĐA DẠNG NHÂN VẬT: Tuyệt đối KHÔNG vẽ mãi 1 nhân vật chính cận mặt! Hãy xen kẽ ô riêng cho từng nhân vật trong cảnh (phản diện, đồng minh, ông lão, lính gác) và các ô 2 nhân vật đối đầu toàn thân/trung cảnh.`,
      `- QUY TẮC LỜI THOẠI: "dialogue" CHỈ chứa lời thoại thuần tiếng Việt (dưới 14 từ) hoặc chuỗi rỗng "". CẤM ghi tiền tố kiểu "Kael nói:", "Hắn lạnh lùng đáp:", "### TRANG". Ghi tên người nói vào "speaker" và chọn "bubbleType" phù hợp (oval/shout/thought/box/whisper).`,
      usedDialogues.length > 0
        ? `- CẤM LẶP LẠI các câu thoại đã dùng ở trang trước: ${JSON.stringify(usedDialogues)}.`
        : "",
      `JSON trả về: { "summary": "tóm tắt tiếng Việt < 40 từ", "panels": [{ "prompt": "English visual description (pose, age, outfit, weapons, action, 25-45 words, NO markdown)", "dialogue": "...", "speaker": "...", "bubbleType": "oval|shout|thought|box|whisper", "shot": "English camera angle (wide establishing shot / low-angle two-shot / over-the-shoulder / medium action / close-up)", "characters": ["Tên NV"], "sceneCategory": "character|action|scenery|object" }] }.`,
      context,
    ].filter(Boolean).join("\n"),
    d.localOnly,
    true,
    beforeLocal
  );

  let invalid: number[] = [];
  if (review) {
    const allowed = (idx:number)=>scenes[Math.floor(idx * scenes.length / count)].castNames;
    const valid = (panel:typeof result.panels[number], idx:number) => {
      const names = allowed(idx);
      const inScene = (name:string)=>selectPanelCast([name],names,roster).length===1;
      return Boolean(panel.prompt.trim().length>=12 && panel.shot.trim() &&
        (!panel.dialogue.trim() || panel.bubbleType==="box" || (panel.speaker && inScene(panel.speaker))) &&
        (panel.characters ?? []).every(inScene));
    };
    const repaired = await repairInvalidItemsBounded({
      items:result.panels,invalidIndices:result.panels.flatMap((p,i)=>valid(p,i)?[]:[i]),
      maxRetries:1,validateItem:valid,
      regenerateItem:(i,panel)=>chapterJson(schema.shape.panels.element,[
        "Chỉ sửa JSON của một khung. Mô tả hành động chính và góc máy. Người nói phải thuộc cảnh, lời dẫn dùng box.",
        "Nhân vật được phép: "+JSON.stringify(allowed(i)),storyInstructions(review),source,JSON.stringify(panel),
      ].filter(Boolean).join("\n"),d.localOnly,true,beforeLocal).catch(()=>panel),
    });
    invalid = repaired.stillInvalidIndices;
    result.panels = repaired.items;
  }

  const seenNormalized = new Set(usedDialogues.map(u => normalizeName(u)));

  return {
    layout,
    summary: result.summary.slice(0, 400),
    panels: result.panels.map((panel, i) => {
      const beat = scenes[Math.floor(i * scenes.length / count)];
      const selected=panel.sceneCategory==="scenery" || panel.sceneCategory==="object"
        ? [] : selectPanelCast(panel.characters,beat.castNames,roster);
      const panelCast=selected.map(c=>c.name);
      const cleaned = sanitizeSpokenDialogue(panel.dialogue,panelCast,roster,panel.speaker);
      const normLine = normalizeName(cleaned.text);
      const isDup = Boolean(normLine && normLine.length >= 6 && seenNormalized.has(normLine));
      if (normLine && !isDup) seenNormalized.add(normLine);

      return {
        prompt: panel.prompt.slice(0, 520),
        dialogue: isDup && !review ? "" : cleaned.text,
        ...(invalid.includes(i) ? {needsCorrection:true,speakerChoices:beat.castNames} : {}),
        speaker: invalid.includes(i) ? undefined : (cleaned.extractedSpeaker || panelCast[0] || "").slice(0, 40) || undefined,
        bubbleType: panel.bubbleType || (cleaned.text.endsWith("!") ? "shout" : "oval"),
        shot: panel.shot.trim().slice(0, 80) || "medium shot",
        scene: beat.sceneIndex,
        cast: panelCast,
        castIds: selected.map(c=>c.id),
        sceneCategory: panel.sceneCategory,
        seed: 1 + Math.floor(Math.random() * 1_999_999_999),
      };
    }),
  };
}

export async function drawPage(d:Production, cp:Checkpoint, n:number, userId:string,
  cast:StudioCharacter[], upgrade:boolean, checkLease:(stage?:string)=>Promise<void>, targetPageId?:string,
  projectLedger?: ServerProjectLedgerData | null) {
  const script = cp.scriptsByPage[n];
  const layout = script.layout!;
  const hero = upgrade || (d.renderMode==="hybrid_draft_hero" && cp.heroPageNumbers.includes(n));
  const quality = hero ? "ultra" : d.renderMode==="fast_all" ? "fast" : "draft";
  const spec=d.beatSheet.pagePlan?.pages[n-1];
  if(spec && (spec.layout!==layout || spec.panelCount!==script.panels.length)){
    throw new Error("Kịch bản không khớp bố cục đã duyệt.");
  }
  const cleanSlotKey = targetPageId ? targetPageId.replace(/[^a-zA-Z0-9_-]/g, "") : "";
  const artifactKey = cleanSlotKey ? (upgrade ? `${cleanSlotKey}_ultra` : cleanSlotKey) : undefined;
  const direction=d.beatSheet.pagePlan?.direction;
  const {rects,pageW,pageH,panelBounds} = computePanelLayout(script.panels.length,layout,direction);
  const requests = script.panels.map((panel,i)=>{
    const beat = d.beatSheet.scenes[panel.scene-1];
    const subject = resolvePanelSubjectConfig(panel, cast);
    const visibleCharIds = subject.matchedChars.map((c) => c.id);
    const offscreenCharIds = panel.speaker
      ? cast
          .filter(
            (c) =>
              !visibleCharIds.includes(c.id) &&
              normalizeName(c.name) === normalizeName(panel.speaker || "")
          )
          .map((c) => c.id)
      : [];

    // [V43.1 R11-R13] Dùng chung resolveSceneContinuity() + buildFramePlan() như /api/studio/novel-to-comic/render-panel
    // để đường UI -> API và Worker chạy nền giải ra CÙNG 1 trạng thái nhân vật!
    let resolvedStates: Record<string, import("./character-state").ResolvedCharacterState> = {};
    let resolvedEventId: string | null = panel.eventId ?? null;
    let resolvedTimelineVersion = panel.timelineVersion ?? projectLedger?.serverTimelineVersion ?? 1;
    if (projectLedger) {
      const continuity = resolveSceneContinuity({
        serverData: projectLedger,
        chapterId: d.chapterId,
        eventId: panel.eventId ?? null,
        panelNumber: i + 1,
        requestedTimelineVersion: panel.timelineVersion ?? null,
        visibleCharacterIds: visibleCharIds,
        offscreenCharacterIds: offscreenCharIds,
      });
      if (!continuity.ok) {
        throw new Error(`[Continuity:${continuity.code}] ${continuity.message}`);
      }
      resolvedStates = continuity.resolvedStates;
      resolvedEventId = continuity.effectiveEventId;
      resolvedTimelineVersion = continuity.effectiveTimelineVersion;
    }

    const visual = subject.matchedChars
      .map(c => c.appearancePromptEn.slice(0, subject.matchedChars.length >= 2 ? 95 : 135))
      .join(", ");
    // A single overlong tag would otherwise be dropped wholesale by the CLIP compactor.
    const action=panel.prompt.split(/\s+/).slice(0,65).join(" ");
    const basePrompt = [action,visual,d.beatSheet.colorMood].filter(Boolean).join(", ");
    const sceneCategory = toSceneCategory(subject.sceneCategory);
    const isContact = /\b(embrace|hug|holding hands|kiss|handing|grabbing)\b/i.test(basePrompt);
    const workerFramePlan =
      Object.keys(resolvedStates).length > 0
        ? buildFramePlan(
            {
              id: `worker-p${n}-panel-${i + 1}`,
              sourceIds: [resolvedEventId || `worker-p${n}-panel-${i + 1}`],
              eventId: resolvedEventId || `worker-p${n}-panel-${i + 1}`,
              locationId: beat?.locationAnchorEn || "scene_location",
              locationEn: beat?.locationAnchorEn || "",
              camera: panel.shot || "medium shot",
              action,
              sceneKind:
                sceneCategory === "scenery"
                  ? "scenery"
                  : sceneCategory === "object" || sceneCategory === "phenomenon" || sceneCategory === "creature"
                  ? "object"
                  : isContact
                  ? "interaction"
                  : sceneCategory === "combat"
                  ? "combat"
                  : "character",
              visibleIds: visibleCharIds,
              offscreenIds: offscreenCharIds,
              isContactInteraction: isContact,
              quality: quality === "ultra" ? "ultra" : quality === "fast" ? "fast" : "draft",
              revision: resolvedTimelineVersion,
            },
            resolvedStates
          )
        : null;
    const shotSceneType: ShotSceneType =
      sceneCategory === "scenery"
        ? "wide_scenery_vehicle"
        : sceneCategory === "object" || sceneCategory === "phenomenon" || sceneCategory === "creature"
        ? "object_scenery"
        : isContact && subject.matchedChars.length >= 2
        ? "two_person_contact"
        : subject.matchedChars.length >= 2
        ? "two_person_dialogue"
        : "character_solo";
    const shotDecision = planShot({
      sceneType: shotSceneType,
      shotScale: /wide|establishing/i.test(panel.shot || "")
        ? "wide"
        : /close/i.test(panel.shot || "")
        ? "close_up"
        : "medium",
      visibleCharacterIds: workerFramePlan ? workerFramePlan.visibleIds : visibleCharIds,
      speakerCharacterId: offscreenCharIds[0] ?? null,
      interaction: isContact ? "hug" : "none",
      basePromptEn: workerFramePlan ? workerFramePlan.promptEn : basePrompt,
    });
    const noHumanWorker = shotDecision.sceneCategory === "object" || shotDecision.sceneCategory === "landscape";
    const compiled = compileAnimePrompt(
      shotDecision.directedPromptEn || basePrompt,
      d.artStyle,
      panel.shot,
      undefined,
      sceneCategory,
      subject.subjectCountTag,
      undefined,
      [],
      { maxClipTokens: 165 }
    );
    const impact = layout === "manga_impact_splash" && i===rects.length-1;
    const rawSz = getRecommendedRenderSizeForPanel(rects[i],pageW,pageH,quality,d.adaptiveResolution,impact?"splash":panel.shot);
    const flooredSz = enforceSdxlFloor(rawSz.width, rawSz.height);
    const stateRefs = visibleCharIds
      .map((cid) => resolvedStates[cid]?.referenceIds?.[0])
      .filter((u): u is string => Boolean(u))
      .slice(0, 2);
    const candidateRefs = stateRefs.length > 0 ? stateRefs : subject.referenceImageUrls;
    const effectiveWorkerRefs = noHumanWorker
      ? []
      : !shotDecision.allowRegionalSplit && candidateRefs.length > 1
      ? [candidateRefs[0]]
      : candidateRefs;
    return {
      width: flooredSz.width,
      height: flooredSz.height,
      prompt:lockLocation(compiled,beat),
      negativePrompt:buildNegativePrompt(d.artStyle),
      referenceImageUrls:effectiveWorkerRefs,
      ipAdapterScale:noHumanWorker ? 0 : Math.min(subject.ipAdapterScale, shotDecision.ipAdapterScale),
      sceneCategory,
      shotCategory: shotDecision.sceneCategory,
      subjectCountTag:subject.subjectCountTag,
      userId,seed:panel.seed,quality,prefix:"panel",
      ...(artifactKey ? { stableKey: `${artifactKey}_p${i + 1}` } : {}),
      bypassCache:true,localRendererOnly:true,
    } as const;
  });
  await checkLease("Đang nạp dữ liệu khung");
  await preencodeComicBatchPrompts(requests);
  const panels:StoredPanelDraft[] = [];
  const sampleKey = (r: typeof requests[number]) =>
    [r.quality, r.width, r.height, r.referenceImageUrls?.length ?? 0].join("/");
  for (const [i, request] of requests.entries()) {
    const key = sampleKey(request);
    const remaining = requests.slice(i);
    const range = remaining.every(r => sampleKey(r) === key)
      ? renderRange(cp.renderSamples?.[key] ?? [], remaining.length) : null;
    const estimate = range ? ` · phần vẽ còn khoảng ${range[0]}–${range[1]} giây` : "";
    await checkLease(`Đang vẽ khung ${i + 1}/${requests.length}${estimate}`);
    const result = await generateStudioImage(request);
    if (!result.cached && result.latencyMs > 0) {
      const samples = cp.renderSamples ??= {};
      samples[key] = [...(samples[key] ?? []), result.latencyMs].slice(-12);
    }
    cp.gpuTempC = result.gpuTempC ?? null;
    cp.panelTimesMs.push(result.latencyMs);
    const panel = script.panels[i];
    const shape: CanvasBubbleShape = toCanvasBubbleShape(panel.bubbleType);
    const bubbles = panel.dialogue ? placeBubblesAvoidingFaces([{
      id:"b"+i,
      text:panel.dialogue,
      speaker:panel.speaker,
      shape,
      x:6,y:6,width:44,height:20,
    }],result.faces) : [];
    const panelReview = inspectPanel({
      panelIndex: i,
      imageUrl: result.imageUrl,
      width: request.width,
      height: request.height,
      sceneCategory: request.shotCategory,
      usedIpAdapter: request.ipAdapterScale > 0 && request.referenceImageUrls.length > 0,
      facesDetected: Array.isArray(result.faces) ? result.faces.length : undefined,
      bubbles: bubbles.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
    });
    panels.push({panelNumber:i+1,faces:result.faces,sceneDescriptionVi:script.summary,charactersInPanel:panel.cast,
      imagePromptEn:request.prompt,cameraShot:panel.shot,seed:request.seed,
      imageUrl:result.imageUrl,providerUsed:result.provider,bubbles,
      ...(panelReview.length > 0 ? { reviewWarnings: panelReview.map((r) => r.code) } : {}),
    } as StoredPanelDraft);
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  await checkLease(`Đã vẽ ${panels.length}/${requests.length} khung · Đang ghép trang`);
  const bubbles = mapPanelsToCanvasBubbles(panels,panelBounds);
  const page = await composeComicPageImage({
    userId,layout,direction,panelImageUrls:panels.map(p=>p.imageUrl!),bubbles,
    ...(artifactKey ? { stableKey: artifactKey } : {}),
  });
  return {title:script.summary.slice(0,160),layoutTemplate:layout,composedImageUrl:page.imageUrl,
    panelsJson:serializeStudioPagePayload({panels,rawComposedUrl:page.rawImageUrl,canvasBubbles:bubbles,panelBounds})};
}
