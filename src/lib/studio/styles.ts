export type GenderHint = "male" | "female" | "neutral";
export type SceneCategory =
  | "character"
  | "combat"
  | "object"
  | "phenomenon"
  | "scenery"
  | "creature";

export interface ComicArtStyle {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  /** Style tags gọn (~65 ký tự) để không chiếm mất 77 token cốt lõi của CLIP */
  stylePrefix: string;
  /** Đuôi chất lượng chuẩn Animagine XL 4.0 */
  promptSuffix: string;
  negativeSuffix: string;
  accentHex: string;
}

export const COMIC_ART_STYLES: ComicArtStyle[] = [
  {
    id: "manhwa_color",
    name: "Manhwa Hàn Full Màu",
    shortLabel: "Manhwa Màu",
    description: "Nét vẽ sắc nét kiểu Solo Leveling, ánh sáng điện ảnh, màu rực rỡ hiện đại.",
    stylePrefix: "korean manhwa webtoon, 2d anime, cel shading, crisp lineart, vibrant lighting",
    promptSuffix: "masterpiece, best quality, absurdres, clean comic art, no text",
    negativeSuffix:
      "photorealistic, realistic, 3d render, photograph, western cartoon, lowres, bad anatomy, bad hands, extra digits, missing fingers, text, speech bubble, watermark, weibo, username, artist name, logo, signature, worst quality, low quality, blurry, monochrome",
    accentHex: "#E91E8C",
  },
  {
    id: "manhua_xianxia",
    name: "Cổ Trang Tiên Hiệp (Manhua)",
    shortLabel: "Tiên Hiệp",
    description: "Phong cách cổ phong Hoa ngữ huyền ảo, linh khí rực rỡ, y phục bay bổng.",
    stylePrefix: "chinese xianxia manhua, 2d anime, east asian fantasy, painterly cel shading",
    promptSuffix: "masterpiece, best quality, absurdres, eastern fantasy comic, no text",
    negativeSuffix:
      "photorealistic, realistic, 3d render, photograph, western face, modern clothes, lowres, bad anatomy, bad hands, extra fingers, text, speech bubble, watermark, weibo, username, artist name, logo, signature, worst quality, low quality, blurry",
    accentHex: "#D97706",
  },
  {
    id: "manga_bw",
    name: "Manga Nhật Đen Trắng",
    shortLabel: "Manga B&W",
    description: "Mực đen sắc sảo, screentone cổ điển, đường tốc độ kịch tính kiểu Shonen.",
    stylePrefix: "monochrome, greyscale, japanese manga panel, sharp black ink, screentone",
    promptSuffix: "masterpiece, best quality, absurdres, shonen manga, no text",
    negativeSuffix:
      "color, colorful, photorealistic, realistic, 3d render, photograph, lowres, bad anatomy, bad hands, text, speech bubble, watermark, weibo, username, logo, worst quality, low quality, blurry",
    accentHex: "#334155",
  },
  {
    id: "anime_modern",
    name: "Anime Điện Ảnh Hiện Đại",
    shortLabel: "Anime Film",
    description: "Ánh sáng bầu trời trong trẻo kiểu điện ảnh Nhật, hợp học đường, tiên hiệp, đời thường.",
    stylePrefix: "2d japanese anime illustration, cel shading, sharp lineart, cinematic lighting",
    promptSuffix: "masterpiece, best quality, absurdres, clean anime art, no text",
    negativeSuffix:
      "photorealistic, realistic, 3d render, photograph, western cartoon, real person, lowres, bad anatomy, bad hands, extra fingers, text, speech bubble, watermark, weibo, username, artist name, logo, signature, worst quality, low quality, blurry",
    accentHex: "#2563EB",
  },
  {
    id: "cyberpunk_comic",
    name: "Cyberpunk Sci-Fi Neon",
    shortLabel: "Cyberpunk",
    description: "Ánh đèn neon tương phản mạnh, công nghệ vị lai, bối cảnh đô thị đêm.",
    stylePrefix: "cyberpunk 2d anime, neon magenta cyan lighting, sci-fi comic, sharp cel shading",
    promptSuffix: "masterpiece, best quality, absurdres, futuristic comic art, no text",
    negativeSuffix:
      "photorealistic, realistic, 3d render, photograph, medieval, lowres, bad anatomy, bad hands, text, speech bubble, watermark, weibo, username, logo, worst quality, low quality, blurry",
    accentHex: "#7C3AED",
  },
];

export function getArtStyleById(id?: string | null): ComicArtStyle {
  return COMIC_ART_STYLES.find((s) => s.id === id) || COMIC_ART_STYLES[0];
}

const EXPLICIT_HUMAN_RE =
  /\b(1boy|1girl|2boys|2girls|multiple boys|multiple girls|male focus|female focus|young man|young woman|swordsman|warrior|mage|girl|boy|disciple|elder|monk|hacker|hunter|villain|hero|knight|assassin|portrait|close-up face|couple|crowd)\b/i;

const COMBAT_EN_RE =
  /\b(fighting|battle|duel|clash|clashing|sword clash|weapon clash|slash|slashing|parry|dodge|strike|attack|attacking|combat|versus|vs|beam clash|martial arts|sparks flying|shockwave|energy slash|blocking attack)\b/i;
const COMBAT_VI_RE =
  /(giao tranh|giao chiến|đối đầu|quyết chiến|đọ kiếm|chém nhau|đánh nhau|kiếm khí|chiêu thức|va chạm|tung chiêu|xuất chiêu|chống đỡ)/i;

const OBJECT_EN_RE =
  /\b(object focus|still life|glowing sword|ancient sword|magic sword|jade pendant|artifact|relic|crystal|amulet|scroll|grimoire|spellbook|potion|ring|crown|weapon on|blade resting|pedestal|altar|treasure chest|rune stone)\b/i;
const OBJECT_VI_RE =
  /(mảnh kiếm|cổ kiếm|bảo kiếm|thanh kiếm|ngọc bội|bệ đá|cổ vật|bảo vật|đan dược|pháp bảo|ma đạo thư|tín vật|linh thạch|vật phẩm|rương kho báu|ấn ký)/i;

const PHENOMENON_EN_RE =
  /\b(phenomenon|anomaly|lightning bolt|purple lightning|thunderstorm|tribulation|explosion|firestorm|shockwave|magic circle|runic array|portal|dimensional rift|spatial tear|black hole|blood moon|solar eclipse|eclipse|meteor shower|meteor|tornado|vortex|shattering sky|aurora|spiritual storm|energy pillar|beam of light|flying swords|ice spikes|frozen storm|black flames|dark miasma|giant phantom|tsunami|earthquake|cracking earth)\b/i;
const PHENOMENON_VI_RE =
  /(dị tượng|thiên lôi|tử lôi|sấm sét|tia chớp|lôi kiếp|thiên kiếp|pháp trận|trận pháp|cổ trận|bát quái|cổng không gian|vết nứt không gian|vết nứt hư không|hư không|hắc động|bùng nổ|huyết nguyệt|trăng máu|nhật thực|mưa sao băng|vòng xoáy|cột ánh sáng|cột sáng|bão linh khí|linh khí hội tụ|vạn kiếm|kiếm trận|băng phong|bão tuyết|hàn khí|hắc viêm|dị hỏa|hỏa phượng|ma khí|hắc khí|sương máu|pháp tướng|sóng thần|động đất|nứt toác)/i;

export interface PhenomenonLexiconRule {
  id: string;
  pattern: RegExp;
  /** Cụm tag thị giác cụ thể (màu sắc + hình khối + ánh sáng) mà Animagine XL 4.0 hiểu trực tiếp */
  visualTag: string;
  /** Nếu true, không tự chèn "flying sparks" gây sai nguyên tố */
  suppressesSparks?: boolean;
  /** Dị tượng quy mô lớn chiếm bầu trời/khung hình */
  major?: boolean;
}

export const PHENOMENON_VISUAL_LEXICON: PhenomenonLexiconRule[] = [
  {
    id: "purple_lightning",
    pattern: /(tử lôi|lôi kiếp tím|sét tím|cửu trọng tử lôi|purple lightning|violet lightning)/i,
    visualTag: "massive purple lightning bolts striking from dark storm clouds, crackling violet electric arcs",
    major: true,
  },
  {
    id: "sky_lightning",
    pattern: /(thiên lôi|lôi kiếp|thiên kiếp|sấm sét|sét đánh|lôi đình|lightning bolt|thunderstorm|tribulation)/i,
    visualTag: "massive jagged lightning bolts striking down from dark storm clouds, blinding electric flash",
    major: true,
  },
  {
    id: "blood_moon",
    pattern: /(huyết nguyệt|trăng máu|mặt trăng đỏ|blood moon|crimson moon)/i,
    visualTag: "giant crimson blood moon dominating night sky, eerie red moonlight, red mist",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "solar_eclipse",
    pattern: /(nhật thực|mặt trời đen|solar eclipse|black sun|eclipse)/i,
    visualTag: "giant dark solar eclipse in sky with glowing golden corona ring, darkened sky",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "golden_magic_circle",
    pattern: /(cổ trận|trận pháp vàng|pháp trận vàng|bát quái|kim trận|golden magic circle|golden runes)/i,
    visualTag: "giant glowing golden magic circle floating in sky, intricate glowing runes, golden light beams",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "magic_circle",
    pattern: /(pháp trận|trận pháp|vòng ma pháp|ma pháp trận|magic circle|runic array)/i,
    visualTag: "giant glowing magic circle floating in air, intricate arcane runes, luminous geometric sigils",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "dimensional_rift",
    pattern: /(vết nứt không gian|vết nứt hư không|xé rách hư không|cổng không gian|dimensional rift|spatial tear|portal)/i,
    visualTag: "jagged glowing violet dimensional rift tearing open the sky, floating shattered debris, cosmic void",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "black_hole",
    pattern: /(hắc động|hố đen|vòng xoáy hư không|black hole|void vortex)/i,
    visualTag: "massive swirling black hole vortex in sky distorting light, glowing purple accretion ring",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "ten_thousand_swords",
    pattern: /(vạn kiếm|kiếm trận|mưa kiếm|hàng trăm thanh kiếm|flying swords|sword array|sword rain)/i,
    visualTag: "hundreds of glowing ethereal flying swords hovering in sky pointing downward, radiant sword light",
    major: true,
  },
  {
    id: "sword_aura",
    pattern: /(kiếm khí|kiếm quang|chẻ đôi|trảm kích|sword aura|crescent slash|energy slash)/i,
    visualTag: "giant glowing crescent sword aura wave cutting through air, intense radiant slash trail",
    major: false,
  },
  {
    id: "ice_freeze",
    pattern: /(băng phong|đóng băng|băng kiếm|hàn khí|băng tinh|bão băng|rồng băng|ice spikes|frozen storm|crystalline ice|frost mist)/i,
    visualTag: "massive jagged crystalline ice spikes erupting from frozen ground, swirling frost mist, icy blue glow",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "black_flames",
    pattern: /(hắc viêm|lửa đen|ma hỏa|hắc hỏa|black flames|dark fire)/i,
    visualTag: "roaring black flames with glowing violet embers and dark smoke, ominous fiery glow",
    major: true,
  },
  {
    id: "lotus_emerald_fire",
    pattern: /(thanh liên|hỏa liên|dị hỏa xanh|sen lửa|emerald flame|green flame|fire lotus)/i,
    visualTag: "giant glowing emerald green lotus flame blooming intensely, radiant turquoise fire petals",
    major: true,
  },
  {
    id: "fire_phoenix",
    pattern: /(hỏa phượng|phượng hoàng lửa|chu tước|fire phoenix|blazing phoenix)/i,
    visualTag: "giant blazing fire phoenix made of golden orange flames spreading wings across night sky",
    major: true,
  },
  {
    id: "firestorm_magma",
    pattern: /(biển lửa|bão lửa|hỏa cầu|nham thạch|dung nham|firestorm|lava eruption|inferno)/i,
    visualTag: "raging sea of blazing orange flames and rising embers, glowing molten magma cracks",
    major: true,
  },
  {
    id: "meteor_shower",
    pattern: /(mưa sao băng|thiên thạch|sao băng rơi|meteor shower|falling meteors)/i,
    visualTag: "blazing meteors streaking down across dark sky with fiery trails, apocalyptic sky glow",
    major: true,
  },
  {
    id: "light_pillar",
    pattern: /(cột ánh sáng|cột sáng|quang trụ|thông thiên|hào quang vàng|energy pillar|beam of light|sky pillar)/i,
    visualTag: "colossal vertical pillar of radiant golden light piercing straight into storm clouds",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "blood_mist",
    pattern: /(sương máu|huyết vụ|huyết khí|mưa máu|blood mist|crimson fog)/i,
    visualTag: "thick swirling crimson blood mist rolling across dark ground, ominous red glow",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "dark_miasma",
    pattern: /(ma khí|hắc khí|bóng tối nuốt|ám khí|tử khí|dark miasma|shadow aura|abyssal fog)/i,
    visualTag: "billowing dark purple-black demonic miasma tendrils rising from ground, eerie shadow aura",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "celestial_avatar",
    pattern: /(pháp tướng|hư ảnh khổng lồ|đại phật kim thân|cự nhân ánh sáng|giant spectral avatar|golden giant phantom)/i,
    visualTag: "colossal translucent glowing golden spectral deity phantom towering behind in sky",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "spiritual_vortex",
    pattern: /(bão linh khí|linh khí hội tụ|vòng xoáy linh khí|xoáy khí|spiritual storm|energy vortex|aurora)/i,
    visualTag: "swirling luminous cyan spiritual energy vortex spiraling in sky, glowing floating light particles",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "earthquake_shatter",
    pattern: /(động đất|nứt toác|mặt đất sụp|địa chấn|shattered ground|cracking earth|earthquake)/i,
    visualTag: "violently cracked earth splitting apart with glowing fissures, flying boulders and dust cloud",
    major: true,
  },
  {
    id: "tsunami_water",
    pattern: /(sóng thần|thủy long|biển cuộn|đại hồng thủy|giant tsunami|water dragon|tidal wave)/i,
    visualTag: "towering crashing ocean tidal wave glowing with cyan spray, swirling water currents",
    suppressesSparks: true,
    major: true,
  },
  {
    id: "explosion_shockwave",
    pattern: /(bùng nổ|vụ nổ|sóng xung kích|chấn động|explosion|shockwave|blast wave)/i,
    visualTag: "massive glowing shockwave ring expanding outward, blinding blast core, flying debris",
    major: true,
  },
];

export interface ExtractedVisualEffects {
  tags: string[];
  hasMajorEffect: boolean;
  suppressesSparks: boolean;
  matchedIds: string[];
}

// ═══ [V35-G1] Từ điển Nhịp Thở, Vật Lý Chiến Đấu & Trục 180° cho Animagine XL 4.0 ═══
export const BREATHING_AND_COMBAT_LEXICON: Array<{
  id: string;
  phase: "inhale" | "motion" | "impact" | "exhale";
  pattern: RegExp;
  visualTag: string;
}> = [
  {
    id: "cold_breath",
    phase: "inhale",
    pattern: /(hít sâu|hơi thở lạnh|phả hơi|nhịp thở|nín thở|visible breath|inhale)/i,
    visualTag: "visible cold breath vapor, tense stillness, shallow depth of field",
  },
  {
    id: "narrowed_eyes",
    phase: "inhale",
    pattern: /(cận cảnh mắt|đồng tử|ánh mắt sắc|nheo mắt|ánh mắt tuyệt vọng|ánh mắt không khuất phục|narrowed eyes)/i,
    visualTag: "extreme close-up on sharp intense eyes, rain droplets on eyelashes, dramatic rim light",
  },
  {
    id: "electric_katana",
    phase: "motion",
    pattern: /(katana|xanh lam điện|electric cyan|lưỡi kiếm.*xanh lam|tụ điện)/i,
    visualTag: "glowing electric cyan energy circuit along black katana blade, crackling blue arcs",
  },
  {
    id: "hydraulic_gauntlets",
    phase: "motion",
    pattern: /(găng tay.*(cơ khí|thủy lực)|hydraulic gauntlet|lõi nhiệt.*đỏ|siết găng)/i,
    visualTag: "massive mechanical gauntlets venting red hot steam and glowing crimson energy cores",
  },
  {
    id: "emerald_laser",
    phase: "motion",
    pattern: /(tia laser|súng trường năng lượng|bắn tỉa|xanh ngọc.*laser)/i,
    visualTag: "piercing emerald cyan sniper laser beam cutting through smoke with lens flare",
  },
  {
    id: "violet_twin_blades",
    phase: "motion",
    pattern: /(song đao|tím sẫm|khói sét.*tím|dark violet)/i,
    visualTag: "curved black twin blades trailing dark violet lightning smoke, speed lines",
  },
  {
    id: "motion_speed_slash",
    phase: "motion",
    pattern: /(lao vào|tốc độ|đường chém|xé toạc|móc ngược|bật nhảy|trượt dài|dutch angle|motion blur)/i,
    visualTag: "dynamic dutch angle, intense motion blur, anime speed lines, glowing slash trail",
  },
  {
    id: "impact_clash_frame",
    phase: "impact",
    pattern: /(va chạm|impact frame|tràn trang|tóe tia lửa|phá nứt|nứt mặt thép|cột sáng khổng lồ)/i,
    visualTag: "explosive impact frame lighting, blinding energy clash, flying sparks and shattered debris",
  },
  {
    id: "exhale_aftermath_steam",
    phase: "exhale",
    pattern: /(thở dốc|hộc|khói tan|hơi nước|rỉ máu|áo rách|tay áo.*rách|vết rách|mồ hôi|exhausted)/i,
    visualTag: "steam rising from wet battle-worn clothes, sweat and rain on cheek, heavy breathing aftermath, smoke clearing",
  },
];

export const FACING_DIRECTION_TAGS: Record<"left" | "right" | "front" | "none", string> = {
  left: "facing left, looking left",
  right: "facing right, looking right",
  front: "facing viewer",
  none: "",
};

/**
 * Trích xuất tag nhịp thở & vật lý chiến đấu từ mô tả cảnh + pha nhịp thở.
 */
export function extractBreathingCombatTags(
  viText?: string,
  enText?: string,
  combatPhase?: "inhale" | "motion" | "impact" | "exhale" | null
): string[] {
  const combined = `${viText || ""} ${enText || ""}`.trim();
  const out: string[] = [];
  for (const rule of BREATHING_AND_COMBAT_LEXICON) {
    if (combined && rule.pattern.test(combined)) {
      out.push(rule.visualTag);
      if (out.length >= 2) break;
    }
  }
  if (out.length === 0 && combatPhase) {
    const phaseDefault: Record<"inhale" | "motion" | "impact" | "exhale", string> = {
      inhale: "tense still pause, focused eyes, visible breath, dramatic rim lighting",
      motion: "dynamic dutch angle, intense motion blur, anime speed lines",
      impact: "explosive impact frame lighting, blinding clash, flying debris",
      exhale: "smoke clearing, sweat on cheek, battle-worn clothes, quiet aftermath lighting",
    };
    out.push(phaseDefault[combatPhase]);
  }
  return out.slice(0, 2);
}

/**
 * Rút trích tag thị giác dị tượng/hiệu ứng cụ thể chuẩn Animagine XL 4.0 từ mô tả tiếng Việt + tiếng Anh.
 * Giới hạn tối đa 2 dị tượng chính để giữ prompt sắc nét trong ngân sách 72 token CLIP.
 */
export function extractVisualEffectTags(viText?: string, enText?: string): ExtractedVisualEffects {
  const combined = `${viText || ""} ${enText || ""}`.trim();
  if (!combined) {
    return { tags: [], hasMajorEffect: false, suppressesSparks: false, matchedIds: [] };
  }

  const tags: string[] = [];
  const matchedIds: string[] = [];
  let hasMajorEffect = false;
  let suppressesSparks = false;

  for (const rule of PHENOMENON_VISUAL_LEXICON) {
    // Nếu đã khớp purple_lightning thì bỏ qua sky_lightning chung; nếu khớp golden_magic_circle thì bỏ magic_circle chung
    if (rule.id === "sky_lightning" && matchedIds.includes("purple_lightning")) continue;
    if (rule.id === "magic_circle" && matchedIds.includes("golden_magic_circle")) continue;

    if (rule.pattern.test(combined)) {
      tags.push(rule.visualTag);
      matchedIds.push(rule.id);
      if (rule.major) hasMajorEffect = true;
      if (rule.suppressesSparks) suppressesSparks = true;
      if (tags.length >= 2) break;
    }
  }

  return { tags, hasMajorEffect, suppressesSparks, matchedIds };
}

const CREATURE_EN_RE =
  /\b(dragon|serpent|monster|beast|creature|golem|demon beast|phoenix|leviathan|giant spider|wolf spirit)\b/i;
const CREATURE_VI_RE =
  /(hỏa long|hắc long|cự long|rồng lửa|yêu thú|ma thú|quái thú|quái vật|thủ vệ đá|phượng hoàng|linh thú)/i;

const SCENERY_EN_RE =
  /\b(no humans|scenery|landscape|establishing shot|wide establishing|arena|pavilion|mountain|forest|cityscape|sky|sunset|fortress|hall|temple|courtyard|ruins|battlefield|valley|canyon)\b/i;
const SCENERY_VI_RE =
  /(toàn cảnh|bối cảnh|đỉnh núi|tông môn|rừng trúc|đại điện|thành phố|phế tích|chiến trường|thung lũng|bầu trời đêm|biển mây)/i;

/**
 * Phân loại chuẩn 6 loại cảnh cho Animagine XL 4.0:
 * - object / phenomenon / creature / scenery (không có người) -> ép "no humans" + chặn khuôn mặt người trong negative prompt!
 * - combat -> ưu tiên tư thế giao tranh, tia lửa, góc máy nghiêng, nhiều nhân vật, KHÔNG bị kéo về ảnh chân dung tĩnh!
 * - character -> nhân vật rõ nét, giữ nguyên Gender-Lock!
 */
export function classifySceneCategory(
  text: string,
  characterCount?: number,
  hintedCategory?: SceneCategory | null
): SceneCategory {
  const lower = (text || "").toLowerCase();
  const hasHumanWords = EXPLICIT_HUMAN_RE.test(lower);
  const noHumansExplicit = /\bno humans\b/i.test(lower) || /(không có người|không người|vắng bóng người)/i.test(lower);
  const isCombat = COMBAT_EN_RE.test(lower) || COMBAT_VI_RE.test(lower);
  const isObject = OBJECT_EN_RE.test(lower) || OBJECT_VI_RE.test(lower);
  const isPhenomenon = PHENOMENON_EN_RE.test(lower) || PHENOMENON_VI_RE.test(lower);
  const isCreature = CREATURE_EN_RE.test(lower) || CREATURE_VI_RE.test(lower);
  const isScenery = SCENERY_EN_RE.test(lower) || SCENERY_VI_RE.test(lower);

  if (hintedCategory && hintedCategory !== "character") {
    if (
      (hintedCategory === "object" ||
        hintedCategory === "phenomenon" ||
        hintedCategory === "scenery" ||
        hintedCategory === "creature") &&
      (characterCount === 0 || noHumansExplicit || !hasHumanWords)
    ) {
      return hintedCategory;
    }
    if (hintedCategory === "combat") return "combat";
  }

  // Cảnh giao tranh (có nhân vật hoặc quái vật đang đụng độ)
  if (isCombat) {
    if ((characterCount === 0 || noHumansExplicit) && !hasHumanWords && isPhenomenon) {
      return "phenomenon";
    }
    return "combat";
  }

  // Các cảnh thuần Vật thể / Hiện tượng / Quái thú / Bối cảnh (khi không có con người)
  const humanAbsent = noHumansExplicit || (characterCount === 0 && !hasHumanWords) || !hasHumanWords;
  if (humanAbsent) {
    if (isObject) return "object";
    if (isPhenomenon) return "phenomenon";
    if (isCreature) return "creature";
    if (isScenery) return "scenery";
  }

  return "character";
}

/**
 * Nhận diện cảnh thuần phong cảnh / vật thể / hiện tượng / quái vật (không ép tag 1boy/1girl).
 */
export function isSceneryOrCreatureOnlyPrompt(text: string): boolean {
  const cat = classifySceneCategory(text);
  return cat === "object" || cat === "phenomenon" || cat === "creature" || cat === "scenery";
}

/**
 * Tự nhận diện giới tính nhân vật từ mô tả tiếng Việt/Anh để khóa Gender-Lock chuẩn xác
 * (chống lỗi nhân vật nam cổ trang tóc dài bị Animagine vẽ thành nữ!).
 */
export function detectGenderHint(text: string): GenderHint {
  if (isSceneryOrCreatureOnlyPrompt(text)) return "neutral";
  const lower = (text || "").toLowerCase();
  const hasFemale =
    /\b(1girl|female|woman|girl|maiden|goddess|princess|lady|nữ|cô gái|thiếu nữ|sư muội|sư tỷ|tiên tử|nàng|cô nàng)\b/i.test(
      lower
    );
  const hasMale =
    /\b(1boy|male|man|boy|swordsman|prince|knight|elder|monk|nam|thiếu niên|chàng trai|sư huynh|sư đệ|kiếm tu|hắn|trưởng lão|lão giả|đại hiệp)\b/i.test(
      lower
    );
  if (hasMale && !hasFemale) return "male";
  if (hasFemale && !hasMale) return "female";
  return "neutral";
}

const KNOWN_BOILERPLATE_PATTERNS: RegExp[] = [
  /korean manhwa webtoon illustration,?\s*/gi,
  /korean manhwa webtoon,?\s*/gi,
  /chinese xianxia manhua illustration,?\s*/gi,
  /chinese xianxia manhua,?\s*/gi,
  /2d japanese anime key visual,?\s*/gi,
  /2d japanese anime illustration,?\s*/gi,
  /anime film illustration,?\s*/gi,
  /japanese manga panel illustration,?\s*/gi,
  /japanese manga panel,?\s*/gi,
  /cyberpunk anime illustration,?\s*/gi,
  /cyberpunk 2d anime,?\s*/gi,
  /2d graphic novel style,?\s*/gi,
  /2d anime style,?\s*/gi,
  /2d anime,?\s*/gi,
  /crisp cel shading,?\s*/gi,
  /painterly cel shading,?\s*/gi,
  /sharp cel shading,?\s*/gi,
  /cel shading,?\s*/gi,
  /sharp clean lineart,?\s*/gi,
  /sharp lineart,?\s*/gi,
  /crisp lineart,?\s*/gi,
  /expressive anime eyes,?\s*/gi,
  /luminous cinematic lighting,?\s*/gi,
  /cinematic lighting,?\s*/gi,
  /vibrant lighting,?\s*/gi,
  /vibrant colors,?\s*/gi,
  /dramatic rim lighting,?\s*/gi,
  /east asian fantasy,?\s*/gi,
  /flowing silk hanfu robes,?\s*/gi,
  /ethereal spiritual aura,?\s*/gi,
  /Makoto Shinkai atmosphere,?\s*/gi,
  /ornate ancient eastern fantasy,?\s*/gi,
  /authentic shonen manga style,?\s*/gi,
  /sleek anime sci-fi aesthetic,?\s*/gi,
  /clean anime artwork,?\s*/gi,
  /clean comic art,?\s*/gi,
  /eastern fantasy comic,?\s*/gi,
  /clean anime art,?\s*/gi,
  /futuristic comic art,?\s*/gi,
  /shonen manga,?\s*/gi,
  /\b(1boy|male focus|handsome young man|sharp jawline|masculine anime face|1girl|female focus|beautiful anime woman)\b,?\s*/gi,
  /\b(no text|no speech bubbles?|no watermark|masterpiece|best quality|high quality|absurdres|high score|great score)\b,?\s*/gi,
];

/**
 * Gỡ sạch mọi prefix/suffix đã biên dịch trước đó để compileAnimePrompt LUÔN idempotent (gọi 1 hay nhiều lần vẫn sạch gọn!).
 */
export function stripCompiledPromptNoise(raw: string): string {
  let cleaned = raw || "";
  for (const rx of KNOWN_BOILERPLATE_PATTERNS) {
    cleaned = cleaned.replace(rx, " ");
  }
  return cleaned
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^,+|,+$/g, "");
}

/**
 * Trích xuất phần ngoại hình nhân vật thuần túy (bỏ "upper body portrait", "looking at viewer", style cũ)
 * để ghép vào cảnh truyện tranh mà KHÔNG ép cả cảnh thành ảnh chân dung cận mặt!
 */
export function extractCharacterTraitsForScene(rawAppearance: string): string {
  return stripCompiledPromptNoise(rawAppearance)
    .replace(/\b(upper body portrait|close-up portrait|portrait|solo|looking at viewer|simple background|white background)\b/gi, "")
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^,+|,+$/g, "")
    .slice(0, 110);
}

/**
 * Ước lượng số CLIP token (xấp xỉ BPE: mỗi từ + dấu phẩy ~ 1.15 token) và nén gọn prompt
 * để chủ thể, hành động, ngoại hình, bối cảnh KHÔNG BAO GIỜ bị cắt mất sau ngưỡng 77 token của CLIP SDXL.
 */
export function estimateClipTokens(text: string): number {
  const cleaned = (text || "").trim();
  if (!cleaned) return 0;
  const words = cleaned.split(/[\s,]+/).filter(Boolean).length;
  const commas = (cleaned.match(/,/g) || []).length;
  return Math.ceil(words * 1.12 + commas * 0.25);
}

export function compactPromptForClip75(prompt: string, maxTokens = 72): string {
  const rawTags = (prompt || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const uniqueTags: string[] = [];
  for (const tag of rawTags) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueTags.push(tag);
  }

  // Luôn giữ tối thiểu 2 tag chốt chất lượng ở cuối (masterpiece, best quality, no text) nếu có
  const tailQualityKeys = new Set(["masterpiece", "best quality", "no text"]);
  const contentTags: string[] = [];
  const qualityTags: string[] = [];
  for (const tag of uniqueTags) {
    if (tailQualityKeys.has(tag.toLowerCase())) {
      qualityTags.push(tag);
    } else {
      contentTags.push(tag);
    }
  }

  const qualityBudget = estimateClipTokens(qualityTags.join(", "));
  const contentBudget = Math.max(24, maxTokens - qualityBudget);
  const kept: string[] = [];
  let used = 0;

  for (const tag of contentTags) {
    const tCost = estimateClipTokens(tag) + 1;
    if (kept.length > 0 && used + tCost > contentBudget) {
      continue;
    }
    kept.push(tag);
    used += tCost;
  }

  return [...kept, ...qualityTags].join(", ");
}

/**
 * Biên dịch prompt chuẩn Danbooru/Animagine XL 4.0 (IDEMPOTENT + SCENE-AWARE + CLIP-75 COMPACTED!):
 * - Tách bạch 6 loại cảnh: Con người (character), Giao tranh (combat), Vật thể (object), Hiện tượng (phenomenon), Quái thú (creature), Bối cảnh (scenery).
 * - Đưa CHỦ THỂ / SỐ LƯỢNG + HÀNH ĐỘNG + NEO BỐI CẢNH (environmentAnchorEn) lên ngay đầu trong 72 token cốt lõi của CLIP!
 */
export interface MangakaPromptExtras {
  facingDirection?: "left" | "right" | "front" | "none";
  combatPhase?: "inhale" | "motion" | "impact" | "exhale" | null;
  propAnchorEn?: string;
  lightingAnchorEn?: string;
  breathingTags?: string[];
  /** [V36-G2] Cho phép mở rộng tối đa 145–190 token khớp Dual-CLIP Chunked Long-Prompt Encoder trên :8002 (mặc định 72 tương thích ngược) */
  maxClipTokens?: number;
}

export function compileAnimePrompt(
  coreSceneOrCharacter: string,
  artStyleId?: string | null,
  subjectHint?: string,
  genderOverride?: GenderHint,
  sceneCategoryOverride?: SceneCategory,
  subjectCountTag?: string,
  environmentAnchorEn?: string,
  visualEffectTags?: string[],
  mangakaExtras?: MangakaPromptExtras
): string {
  const style = getArtStyleById(artStyleId);
  const clipBudget = Math.max(48, Math.min(195, Math.floor(mangakaExtras?.maxClipTokens ?? 72)));
  const isLongClip = clipBudget > 90;
  const cleanedCore = stripCompiledPromptNoise(coreSceneOrCharacter).slice(0, isLongClip ? 560 : 380);
  const cleanEnvAnchor =
    environmentAnchorEn && sceneCategoryOverride !== "object"
      ? stripCompiledPromptNoise(environmentAnchorEn).slice(0, isLongClip ? 180 : 120)
      : "";
  const category: SceneCategory =
    sceneCategoryOverride ||
    (!subjectHint ? classifySceneCategory(cleanedCore) : "character");

  const isNonHumanScene =
    category === "object" ||
    category === "phenomenon" ||
    category === "creature" ||
    category === "scenery";

  const gender: GenderHint = isNonHumanScene
    ? "neutral"
    : genderOverride || detectGenderHint(`${subjectHint || ""} ${coreSceneOrCharacter}`);

  // Tự rút thêm tag thị giác cụ thể từ core nếu caller không truyền sẵn visualEffectTags
  const autoEffects = extractVisualEffectTags(undefined, cleanedCore);
  const effectiveEffectTags = (
    visualEffectTags && visualEffectTags.length > 0 ? visualEffectTags : autoEffects.tags
  )
    .map((t) => stripCompiledPromptNoise(t))
    .filter(Boolean)
    .slice(0, 2);
  const hasConcreteEffects = effectiveEffectTags.length > 0;
  const suppressesSparks =
    autoEffects.suppressesSparks ||
    /\b(ice|frost|blood moon|eclipse|magic circle|dimensional rift|black hole|miasma|tidal wave|tsunami)\b/i.test(
      effectiveEffectTags.join(", ")
    );

  let leadingCategoryTags = "";
  if (category === "object") {
    leadingCategoryTags = "no humans, object focus, still life, intricate detailed item";
  } else if (category === "phenomenon") {
    // Đặt tag dị tượng cụ thể NGAY ĐẦU CLIP (không dùng từ trừu tượng chung chung như "dramatic magical phenomenon"!)
    leadingCategoryTags = hasConcreteEffects
      ? `no humans, scenery, epic wide shot, ${effectiveEffectTags.join(", ")}`
      : "no humans, scenery, epic scale sky anomaly, intense glowing energy effects";
  } else if (category === "creature") {
    leadingCategoryTags = "no humans, monster focus, epic creature, dynamic angle";
  } else if (category === "scenery") {
    leadingCategoryTags = hasConcreteEffects
      ? `no humans, scenery, wide establishing shot, ${effectiveEffectTags.join(", ")}`
      : "no humans, scenery, wide establishing shot, atmospheric depth";
  } else if (category === "combat") {
    const rawCountTag =
      subjectCountTag?.trim() ||
      (gender === "male"
        ? "1boy"
        : gender === "female"
        ? "1girl"
        : "2boys");
    const countTag = /\bfighting\b/i.test(rawCountTag) ? rawCountTag : `${rawCountTag}, fighting`;
    if (hasConcreteEffects) {
      // Khi có dị tượng/nguyên tố cụ thể (băng/lôi/trận pháp/hắc viêm): giữ gọn tag hành động để KHÔNG đẩy ngoại hình nhân vật ra ngoài 72 CLIP tokens!
      const motionTag = suppressesSparks
        ? "dynamic battle pose, clear face"
        : "dynamic battle pose, dramatic angle";
      leadingCategoryTags = `${countTag}, ${effectiveEffectTags.join(", ")}, ${motionTag}`;
    } else {
      leadingCategoryTags = `${countTag}, dynamic battle pose, action, clear face, dramatic lighting`;
    }
  } else {
    const basePerson =
      subjectCountTag?.trim() ||
      (gender === "male"
        ? "1boy, male focus"
        : gender === "female"
        ? "1girl, female focus"
        : "");
    if (hasConcreteEffects) {
      // Nhân vật + Dị tượng lớn: giữ khung rộng thấy cả nhân vật lẫn dị tượng trên bầu trời/xung quanh!
      leadingCategoryTags = [basePerson, "wide shot", ...effectiveEffectTags]
        .filter(Boolean)
        .join(", ");
    } else {
      leadingCategoryTags =
        subjectCountTag?.trim() ||
        (gender === "male"
          ? "1boy, male focus, handsome young man, sharp jawline"
          : gender === "female"
          ? "1girl, female focus, beautiful young woman"
          : "");
    }
  }

  const facingTag =
    !isNonHumanScene && mangakaExtras?.facingDirection && mangakaExtras.facingDirection !== "none"
      ? FACING_DIRECTION_TAGS[mangakaExtras.facingDirection]
      : "";
  const propTag = mangakaExtras?.propAnchorEn
    ? stripCompiledPromptNoise(mangakaExtras.propAnchorEn).slice(0, isLongClip ? 140 : 90)
    : "";
  const lightTag = mangakaExtras?.lightingAnchorEn
    ? stripCompiledPromptNoise(mangakaExtras.lightingAnchorEn).slice(0, isLongClip ? 150 : 100)
    : "";
  const breathTag = (mangakaExtras?.breathingTags || [])
    .map((t) => stripCompiledPromptNoise(t))
    .filter(Boolean)
    .slice(0, isLongClip ? 2 : 1)
    .join(", ");

  // [V43.3] Sắp xếp 2 tầng ưu tiên cho Dual-CLIP:
  // - Giới hạn subjectHint gọn để không đẩy hành động chính ra ngoài 45 token đầu của Chunk 1.
  // - Với cảnh giao tranh ("combat"), đặt HÀNH ĐỘNG & VŨ KHÍ (cleanedCore + propTag) NGAY SAU tag chủ thể/hướng nhìn
  //   để SDXL bám chặt động tác thay vì chỉ vẽ nhân vật đứng yên theo mô tả ngoại hình dài!
  const compactSubjectHint = (subjectHint?.trim() || "").slice(0, isLongClip ? 165 : 115);
  const parts =
    category === "combat"
      ? [
          leadingCategoryTags,
          facingTag,
          cleanedCore,
          propTag,
          compactSubjectHint,
          breathTag,
          cleanEnvAnchor,
          lightTag && lightTag !== cleanEnvAnchor ? lightTag : "",
          style.stylePrefix,
          style.promptSuffix,
        ].filter((part) => Boolean(part && part.trim()))
      : [
          leadingCategoryTags,
          facingTag,
          compactSubjectHint,
          cleanedCore,
          propTag,
          breathTag,
          cleanEnvAnchor,
          lightTag && lightTag !== cleanEnvAnchor ? lightTag : "",
          style.stylePrefix,
          style.promptSuffix,
        ].filter((part) => Boolean(part && part.trim()));

  return compactPromptForClip75(parts.join(", "), clipBudget);
}

export function buildNegativePrompt(
  artStyleId?: string | null,
  genderHint?: GenderHint,
  sceneCategory?: SceneCategory
): string {
  const style = getArtStyleById(artStyleId);
  const extras: string[] = [];

  if (
    sceneCategory === "object" ||
    sceneCategory === "phenomenon" ||
    sceneCategory === "scenery" ||
    sceneCategory === "creature"
  ) {
    extras.push("human, person, people, 1boy, 1girl, anime face, portrait, human character");
    if (sceneCategory === "object") {
      extras.push("bent sword, crooked blade, deformed weapon, melted metal, floating hand");
    }
  } else if (sceneCategory === "combat") {
    extras.push(
      "standing still, static pose, stiff pose, mugshot, simple background, deformed face, distorted face, melted face, blurry face, faceless, bent sword, broken weapon, fused weapons, extra arms, extra legs, mutated hands"
    );
  } else if (genderHint === "male") {
    extras.push("1girl, female, feminine, breasts, girly face, woman, deformed face, distorted face, melted face, blurry face");
  } else if (genderHint === "female") {
    extras.push("beard, mustache, muscular man, deformed face, distorted face, melted face, blurry face");
  } else {
    extras.push("deformed face, distorted face, melted face, blurry face");
  }

  return extras.length > 0 ? `${extras.join(", ")}, ${style.negativeSuffix}` : style.negativeSuffix;
}

export interface ComicLayoutOption {
  id: import("./layout-geometry").PageLayoutTemplate;
  name: string;
  description: string;
  recommendedPanels: number;
}

export const COMIC_LAYOUT_OPTIONS: ComicLayoutOption[] = [
  { id: "webtoon_solo_cinematic", name: "Webtoon · 1 ô", description: "Khung dọc điện ảnh", recommendedPanels: 1 },
  { id: "webtoon_duo_breath", name: "Webtoon · 2 ô", description: "Khoảng nghỉ 140 px", recommendedPanels: 2 },
  { id: "webtoon_trio_flow", name: "Webtoon · 3 ô", description: "Dẫn cảnh, nhấn mạnh và chuyển cảnh", recommendedPanels: 3 },
  {
    id: "manga_impact_splash",
    name: "Cao Trào Splash (52%)",
    description: "2–3 khung hẹp dẫn nhịp thở phía trên + 1 khung lớn chiếm nửa trang dưới cho đòn quyết định.",
    recommendedPanels: 4,
  },
  {
    id: "manga_establishing",
    name: "Mở Cảnh 3 Tầng",
    description: "1 khung toàn cảnh ngang rộng trên cùng → 2 khung trung giữa → 1 khung rộng chốt trang.",
    recommendedPanels: 4,
  },
  {
    id: "manga_dialogue_rhythm",
    name: "Nhịp Đối Thoại",
    description: "Bố cục xen kẽ khung rộng & cặp khung đối mặt chuẩn Trục 180° cho cảnh tâm lý, hỏi–đáp.",
    recommendedPanels: 4,
  },
  {
    id: "manga_dynamic",
    name: "Trang Manga Điện Ảnh",
    description: "Khung mở đầu toàn cảnh lớn ở trên + các khung hành động nhịp nhanh bên dưới.",
    recommendedPanels: 4,
  },
  {
    id: "grid_2x2",
    name: "Trang Truyện 4 Ô (2×2)",
    description: "Bố cục 4 khung cân đối có viền mực đen và rãnh trắng chuẩn truyện tranh.",
    recommendedPanels: 4,
  },
  {
    id: "grid_3x2",
    name: "Trang Truyện 6 Ô (3×2)",
    description: "Phù hợp phân cảnh nhiều lời thoại hoặc trận chiến kéo dài.",
    recommendedPanels: 6,
  },
  {
    id: "webtoon_vertical",
    name: "Webtoon Cuộn Dọc",
    description: "Tối ưu đọc trên điện thoại & web, mỗi khung rộng sắc nét nối dọc liên tục.",
    recommendedPanels: 4,
  },
];

export const CHARACTER_EXPRESSION_PRESETS = [
  {
    id: "battle",
    label: "Chiến đấu",
    promptEn: "dynamic action combat stance, fierce determined anime gaze, glowing energy aura, wind-blown hair, dramatic angle",
  },
  {
    id: "angry",
    label: "Phẫn nộ",
    promptEn: "furious intense anime expression, furrowed brows, sharp glowing eyes, dramatic shadow lighting, close-up portrait",
  },
  {
    id: "smirk",
    label: "Cười tự tin",
    promptEn: "confident subtle smirk, calm piercing anime eyes, slightly tilted head, cinematic portrait lighting",
  },
  {
    id: "sad",
    label: "Trầm buồn",
    promptEn: "melancholic emotional anime expression, soft rain reflections, gentle rim light, looking down slightly",
  },
] as const;

export const ONE_PROMPT_COMIC_IDEAS = [
  {
    label: "Kiếm tu phá trận Ma Giáo",
    style: "manhua_xianxia",
    prompt:
      "Nam kiếm tu áo trắng tóc đen đơn thương độc mã xông vào đại điện Ma Giáo giữa đêm mưa tuyết để cứu sư muội, tung một kiếm chẻ đôi màn đêm",
  },
  {
    label: "Thợ săn thức tỉnh hệ thống",
    style: "manhwa_color",
    prompt:
      "Thợ săn hạng F bị bỏ lại trong hầm ngục quái vật bỗng thức tỉnh sức mạnh bóng tối, đôi mắt rực sáng ánh tím đứng dậy phản công",
  },
  {
    label: "Nữ pháp sư đấu rồng băng",
    style: "anime_modern",
    prompt:
      "Nữ pháp sư học viện tóc bạc đứng trên tháp đồng hồ giữa bão tuyết, giơ pháp trượng triệu hồi vòng ma pháp đối đầu rồng băng khổng lồ",
  },
  {
    label: "Sát thủ Cyberpunk đêm mưa",
    style: "cyberpunk_comic",
    prompt:
      "Nữ hacker cyberpunk phát hiện bí mật tập đoàn giữa thành phố mưa đèn neon và bị đội robot truy sát trên nóc tàu điện cao tốc",
  },
] as const;

const BLOCKED_TERMS = [
  "nude",
  "naked",
  "nsfw",
  "hentai",
  "porn",
  "explicit sex",
  "gore mutilation",
  "khỏa thân",
  "khiêu dâm",
];

export function checkPromptSafety(text: string): { safe: boolean; reason?: string } {
  const lower = (text || "").toLowerCase();
  for (const term of BLOCKED_TERMS) {
    if (lower.includes(term)) {
      return {
        safe: false,
        reason: "Nội dung chứa từ khóa nhạy cảm không được phép tạo ảnh công khai trên Lumina Studio.",
      };
    }
  }
  return { safe: true };
}

/**
 * [V33] Regex dùng chung giữa UI & Backend để nhận diện tiêu đề trang kịch bản:
 * hỗ trợ cả "TRANG 1:", "### TRANG 1: ...", "## TRANG 2 - ...", "**TRANG 3:**", "PAGE 1:".
 */
export const EXPLICIT_SCRIPT_PAGE_HEADER_RE =
  /(?:^|\n)\s*(?:#{1,6}\s*|\*{1,2}\s*)?(?:TRANG|PAGE)\s+(\d+)\s*[:.\-–—]?[^\n]*/gi;

export interface ExplicitScriptPageSection {
  pageNumber: number;
  header: string;
  body: string;
}

export function detectExplicitScriptPages(rawText: string): {
  preamble: string;
  sections: ExplicitScriptPageSection[];
} {
  const clean = (rawText || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return { preamble: "", sections: [] };
  const matches = Array.from(clean.matchAll(EXPLICIT_SCRIPT_PAGE_HEADER_RE));
  if (matches.length < 2) {
    return { preamble: "", sections: [] };
  }
  const firstIdx = matches[0].index ?? 0;
  const preamble = clean.slice(0, firstIdx).trim();
  const sections: ExplicitScriptPageSection[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = m.index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? clean.length) : clean.length;
    const body = clean.slice(start, end).trim();
    if (!body) continue;
    const num = Number.parseInt(m[1] || String(i + 1), 10) || i + 1;
    sections.push({
      pageNumber: num,
      header: m[0].trim(),
      body,
    });
  }
  return { preamble, sections };
}

const GENERIC_VI_TITLE_WORDS = new Set([
  "ông",
  "bà",
  "lão",
  "cô",
  "chú",
  "anh",
  "chị",
  "em",
  "đội",
  "trưởng",
  "sư",
  "huynh",
  "muội",
  "phụ",
  "đệ",
  "tỷ",
  "thầy",
  "người",
  "nhân",
  "vật",
  "đại",
  "tiểu",
  "thiếu",
  "niên",
  "lính",
  "quân",
]);

function extractCharacterNameTokens(name: string): string[] {
  const full = (name || "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (!full) return [];
  const tokens = [full];
  const words = full.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const last = words[words.length - 1];
    if (last.length >= 3 && !GENERIC_VI_TITLE_WORDS.has(last)) {
      tokens.push(last);
    }
    const lastTwo = words.slice(-2).join(" ");
    if (lastTwo.length >= 4 && lastTwo !== full) {
      tokens.push(lastTwo);
    }
  }
  return Array.from(new Set(tokens));
}

/**
 * [V33] Khớp tối đa `maxPerPanel` (mặc định 2 cho Regional Mask trái/phải) từ TOÀN BỘ dàn nhân vật đã khóa
 * vào đúng khung tranh hiện tại — ưu tiên characterIds khớp trực tiếp -> tên trong thoại -> tên trong mô tả cảnh/prompt.
 */
export function matchCastCharactersForPanel<
  T extends { id: string; scriptId?: string; name: string; avatarUrl?: string | null }
>(
  cast: T[],
  panel: {
    characterIds?: string[];
    sceneDescriptionVi?: string;
    imagePromptEn?: string;
    bubbles?: Array<{ speaker?: string; text?: string }>;
  },
  maxPerPanel = 2
): T[] {
  const withAvatar = cast.filter((c) => Boolean(c.avatarUrl));
  if (withAvatar.length === 0) return [];

  const panelCharIds = (panel.characterIds || []).map((s) => String(s || "").trim().toLowerCase());
  const speakersText = (panel.bubbles || [])
    .map((b) => `${b.speaker || ""} ${b.text || ""}`)
    .join(" ")
    .toLowerCase();
  const sceneText = `${panel.sceneDescriptionVi || ""} ${panel.imagePromptEn || ""}`.toLowerCase();

  const scored: Array<{ char: T; score: number; order: number }> = [];

  // [V37-M32] Tránh trùng token 1 từ cuối khi 2 nhân vật dùng chung họ/từ cuối (vd "Lâm Phong" & "Hàn Phong")
  const tokenCounts = new Map<string, number>();
  const charTokensList = withAvatar.map((c) => {
    const toks = extractCharacterNameTokens(c.name);
    for (const t of toks) {
      tokenCounts.set(t, (tokenCounts.get(t) || 0) + 1);
    }
    return toks;
  });

  withAvatar.forEach((char, order) => {
    const rawTokens = charTokensList[order];
    const fullTok = rawTokens[0];
    // Giữ luôn tên đầy đủ; chỉ giữ token ngắn (1-2 từ cuối) nếu nó là duy nhất trong dàn cast
    const nameTokens = rawTokens.filter((t, idx) => idx === 0 || (tokenCounts.get(t) || 0) === 1);
    let score = 0;

    if (
      panelCharIds.includes(char.id.toLowerCase()) ||
      (char.scriptId && panelCharIds.includes(char.scriptId.toLowerCase()))
    ) {
      score += 100;
    } else if (panelCharIds.some((cid) => nameTokens.some((tok) => cid === tok || (tok.length >= 4 && cid.includes(tok))))) {
      score += 90;
    }

    for (const tok of nameTokens) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu");
      if (speakersText && rx.test(speakersText)) {
        score += tok === fullTok ? 50 : 35;
        break;
      }
    }

    for (const tok of nameTokens) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu");
      if (sceneText && rx.test(sceneText)) {
        score += tok === fullTok ? 40 : 25;
        break;
      }
    }

    if (score > 0) {
      scored.push({ char, score, order });
    }
  });

  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, maxPerPanel).map((s) => s.char);
}
