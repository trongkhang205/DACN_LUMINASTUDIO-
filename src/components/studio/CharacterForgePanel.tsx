"use client";

import React, { useState, useEffect } from "react";
import {
  Plus,
  Sparkles,
  Wand2,
  RefreshCw,
  Download,
  Trash2,
  Globe,
  Lock,
  Loader2,
  UserPlus,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Cpu,
  Clapperboard,
  Layers,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import {
  COMIC_ART_STYLES,
  CHARACTER_EXPRESSION_PRESETS,
  getArtStyleById,
} from "@/lib/studio/styles";
import {
  StudioProjectDTO,
  StudioCharacterDTO,
  CharacterVariant,
  ImageGenCapabilitiesDTO,
} from "@/components/studio/types";

interface CharacterForgePanelProps {
  isDark: boolean;
  projects: import("./types").ProjectSummary[];
  activeProject: StudioProjectDTO | null;
  capabilities: ImageGenCapabilitiesDTO | null;
  onSelectProject: (projectId: string) => void;
  onProjectsChanged: () => Promise<void>;
  onGoToNovelToComic: () => void;
}

const PROMPT_INSPIRATIONS = [
  {
    label: "Kiếm tu tóc trắng",
    prompt:
      "Nam kiếm tu trẻ tuổi tóc trắng dài bay trong gió, mắt vàng hổ phách lạnh lùng, khoác hán phục đen viền đỏ, tay cầm trường kiếm phát ánh sáng lam",
  },
  {
    label: "Pháp sư học viện",
    prompt:
      "Nữ pháp sư thiên tài tóc tím ngắn, đeo kính gọng mảnh, mặc áo choàng học viện phép thuật viền vàng, tay nâng quyển ma đạo thư phát sáng",
  },
  {
    label: "Thợ săn Manhwa",
    prompt:
      "Thợ săn hạng S tóc đen rối, vết sẹo nhỏ dưới mắt trái, khoác áo măng tô tối màu, ánh mắt sắc lạnh rực khí thế bóng tối giữa đô thị đêm",
  },
  {
    label: "Hacker Cyberpunk",
    prompt:
      "Cô gái hacker cyberpunk tóc hồng neon buộc cao, đeo tai nghe công nghệ, áo khoác bomber phản quang giữa thành phố mưa đèn neon",
  },
];

export function CharacterForgePanel({
  isDark,
  projects,
  activeProject,
  capabilities,
  onSelectProject,
  onProjectsChanged,
  onGoToNovelToComic,
}: CharacterForgePanelProps) {
  // Form tạo Bộ Truyện mới
  const [showNewProject, setShowNewProject] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newStyle, setNewStyle] = useState("manhwa_color");
  const [creatingProject, setCreatingProject] = useState(false);

  // Form đúc Nhân Vật từ 1 câu Prompt
  const [promptVi, setPromptVi] = useState("");
  const [charName, setCharName] = useState("");
  const [charAlias, setCharAlias] = useState("");
  const [charRole, setCharRole] = useState<"Protagonist" | "Antagonist" | "Support" | "Mentor">("Protagonist");
  const [charPersonality, setCharPersonality] = useState("");
  const [charCatchphrase, setCharCatchphrase] = useState("");
  const [appearancePromptEn, setAppearancePromptEn] = useState("");
  const [negativePromptEn, setNegativePromptEn] = useState("");
  const [showAdvancedPrompt, setShowAdvancedPrompt] = useState(false);

  const [expanding, setExpanding] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [busyCharId, setBusyCharId] = useState<string | null>(null);
  const [togglingPublic, setTogglingPublic] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const CHAR_DRAFT_KEY = "lumina_studio_char_draft_v1";

  // Tự động khôi phục bản nháp nhân vật nếu người dùng lỡ bấm Quay lại hoặc tải lại trang
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CHAR_DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.promptVi) setPromptVi(d.promptVi);
        if (d.charName) setCharName(d.charName);
        if (d.charAlias) setCharAlias(d.charAlias);
        if (d.charRole) setCharRole(d.charRole);
        if (d.charPersonality) setCharPersonality(d.charPersonality);
        if (d.charCatchphrase) setCharCatchphrase(d.charCatchphrase);
        if (d.appearancePromptEn) setAppearancePromptEn(d.appearancePromptEn);
        if (d.negativePromptEn) setNegativePromptEn(d.negativePromptEn);
      }
    } catch {
      // ignore
    } finally {
      setDraftHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!draftHydrated) return;
    try {
      localStorage.setItem(
        CHAR_DRAFT_KEY,
        JSON.stringify({
          promptVi,
          charName,
          charAlias,
          charRole,
          charPersonality,
          charCatchphrase,
          appearancePromptEn,
          negativePromptEn,
        })
      );
    } catch {
      // ignore
    }
  }, [
    draftHydrated,
    promptVi,
    charName,
    charAlias,
    charRole,
    charPersonality,
    charCatchphrase,
    appearancePromptEn,
    negativePromptEn,
  ]);

  const activeStyle = getArtStyleById(activeProject?.artStyle);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      toast.error("Vui lòng nhập tên bộ truyện tranh.");
      return;
    }
    setCreatingProject(true);
    try {
      const res = await fetch("/api/studio/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim() || undefined,
          artStyle: newStyle,
          workType: "CHARACTER_PACK",
          sourceType: "PROMPT",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể tạo bộ truyện.");
        return;
      }
      toast.success(`Đã tạo bộ truyện "${data.project.title}"!`);
      setNewTitle("");
      setNewDesc("");
      setShowNewProject(false);
      await onProjectsChanged();
      onSelectProject(data.project.id);
    } catch {
      toast.error("Lỗi kết nối khi tạo bộ truyện.");
    } finally {
      setCreatingProject(false);
    }
  };

  const handleToggleProjectPublic = async () => {
    if (!activeProject || togglingPublic) return;
    setTogglingPublic(true);
    try {
      const res = await fetch(`/api/studio/projects/${activeProject.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: !activeProject.isPublic }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(
          data.project.isPublic
            ? "Đã chia sẻ bộ truyện lên Góc Sáng Tạo cộng đồng!"
            : "Đã chuyển bộ truyện về chế độ riêng tư."
        );
        await onProjectsChanged();
      }
    } finally {
      setTogglingPublic(false);
    }
  };

  const handleChangeProjectStyle = async (artStyle: string) => {
    if (!activeProject || activeProject.artStyle === artStyle) return;
    const res = await fetch(`/api/studio/projects/${activeProject.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artStyle }),
    });
    if (res.ok) {
      toast.success(`Đã đổi phong cách bộ truyện sang ${getArtStyleById(artStyle).name}.`);
      await onProjectsChanged();
    }
  };

  const handleExpandPrompt = async () => {
    if (!promptVi.trim()) {
      toast.error("Hãy nhập 1 câu mô tả nhân vật bằng tiếng Việt trước.");
      return;
    }
    setExpanding(true);
    try {
      const res = await fetch("/api/studio/characters/expand-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userPromptVi: promptVi.trim(),
          artStyle: activeProject?.artStyle || newStyle,
          storyTitle: activeProject?.title,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "AI chưa mở rộng được hồ sơ.");
        return;
      }
      const s = data.sheet;
      setCharName(s.name || "");
      setCharAlias(s.alias || "");
      setCharRole(s.role || "Protagonist");
      setCharPersonality(s.personality || "");
      setCharCatchphrase(s.catchphrase || "");
      setAppearancePromptEn(s.appearancePromptEn || "");
      setNegativePromptEn(s.negativePromptEn || "");
      setShowAdvancedPrompt(true);
      toast.success("lumina-story:4b đã dựng xong hồ sơ & Prompt khóa ngoại hình!");
    } catch {
      toast.error("Không thể kết nối AI thiết kế nhân vật.");
    } finally {
      setExpanding(false);
    }
  };

  const ensureProjectId = async (): Promise<string | null> => {
    if (activeProject) return activeProject.id;
    const autoTitle = charName.trim()
      ? `Vũ trụ của ${charName.trim()}`
      : "Bộ Truyện Tranh Đầu Tay";
    const res = await fetch("/api/studio/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: autoTitle, artStyle: newStyle }),
    });
    const data = await res.json();
    if (res.ok && data.success) {
      await onProjectsChanged();
      onSelectProject(data.project.id);
      return data.project.id;
    }
    return null;
  };

  const handleGenerateCharacter = async () => {
    if (!promptVi.trim() && !appearancePromptEn.trim()) {
      toast.error("Hãy nhập 1 câu ý tưởng nhân vật hoặc prompt tiếng Anh.");
      return;
    }
    setGenerating(true);
    try {
      const projectId = await ensureProjectId();
      if (!projectId) {
        toast.error("Không thể khởi tạo bộ truyện để lưu nhân vật.");
        return;
      }
      const res = await fetch("/api/studio/characters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "create",
          projectId,
          userPromptVi: promptVi.trim(),
          name: charName.trim() || undefined,
          alias: charAlias.trim() || undefined,
          role: charRole,
          personality: charPersonality.trim() || undefined,
          catchphrase: charCatchphrase.trim() || undefined,
          appearancePromptEn: appearancePromptEn.trim() || undefined,
          negativePromptEn: negativePromptEn.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Tạo hình nhân vật thất bại.");
        return;
      }
      toast.success(
        `Đã đúc xong nhân vật "${data.character.name}" (${data.generation?.provider || "AI"})!`
      );
      setPromptVi("");
      setCharName("");
      setCharAlias("");
      setCharPersonality("");
      setCharCatchphrase("");
      setAppearancePromptEn("");
      setNegativePromptEn("");
      try {
        localStorage.removeItem(CHAR_DRAFT_KEY);
      } catch {
        // ignore
      }
      await onProjectsChanged();
    } catch {
      toast.error("Lỗi kết nối khi tạo hình nhân vật.");
    } finally {
      setGenerating(false);
    }
  };

  const handleRerollCharacter = async (char: StudioCharacterDTO) => {
    if (!activeProject || busyCharId) return;
    setBusyCharId(char.id);
    try {
      const res = await fetch("/api/studio/characters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "reroll",
          projectId: activeProject.id,
          characterId: char.id,
          appearancePromptEn: char.appearancePromptEn,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Đã vẽ lại tạo hình mới cho "${char.name}"!`);
        await onProjectsChanged();
      } else {
        toast.error(data.message || "Vẽ lại thất bại.");
      }
    } finally {
      setBusyCharId(null);
    }
  };

  const handleGenerateVariant = async (char: StudioCharacterDTO, variantId: string) => {
    if (!activeProject || busyCharId) return;
    setBusyCharId(`${char.id}:${variantId}`);
    try {
      const res = await fetch("/api/studio/characters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "variant",
          projectId: activeProject.id,
          characterId: char.id,
          variantId,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Đã đúc biến thể biểu cảm mới cho "${char.name}"!`);
        await onProjectsChanged();
      } else {
        toast.error(data.message || "Không thể tạo biến thể lúc này.");
      }
    } finally {
      setBusyCharId(null);
    }
  };

  const handleGenerateMultiview = async (char: StudioCharacterDTO) => {
    if (!activeProject || busyCharId) return;
    setBusyCharId(`${char.id}:multiview`);
    try {
      const res = await fetch("/api/studio/characters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "multiview",
          projectId: activeProject.id,
          characterId: char.id,
          quality: "fast",
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Đã khóa sâu 3 góc (Chính diện / 3-4 / Toàn thân) cho "${char.name}"!`);
        await onProjectsChanged();
      } else {
        toast.error(data.message || "Không thể đúc bộ 3 góc lúc này.");
      }
    } finally {
      setBusyCharId(null);
    }
  };

  const handleDeleteCharacter = async (char: StudioCharacterDTO) => {
    if (busyCharId) return;
    setBusyCharId(char.id);
    try {
      const res = await fetch(`/api/studio/characters/${char.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(`Đã xóa nhân vật "${char.name}".`);
        await onProjectsChanged();
      }
    } finally {
      setBusyCharId(null);
    }
  };

  const parseVariants = (raw?: string | null): CharacterVariant[] => {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const cardSurface = isDark
    ? "bg-slate-900/90 border-slate-800"
    : "bg-white border-pink-100 shadow-sm";
  const subtleSurface = isDark
    ? "bg-slate-950/70 border-slate-800"
    : "bg-[#FDF2F8] border-pink-200/80";

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden flex-col lg:flex-row">
      {/* Left Rail: Danh sách Bộ Truyện Tranh của người đọc */}
      <aside
        className={`w-full lg:w-72 xl:w-80 border-b lg:border-b-0 lg:border-r p-4 flex flex-col gap-3 overflow-y-auto shrink-0 ${
          isDark ? "bg-slate-900/80 border-slate-800" : "bg-white/95 border-pink-100"
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-xs font-bold uppercase tracking-wider ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
              Bộ Truyện Của Tôi
            </h2>
            <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
              {projects.length} dự án sáng tạo
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewProject((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#E91E8C] hover:bg-[#d1177c] text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Tạo bộ mới
          </button>
        </div>

        {/* Form tạo Bộ Truyện Tranh */}
        {showNewProject && (
          <form onSubmit={handleCreateProject} className={`p-3 rounded-xl border space-y-2.5 ${subtleSurface}`}>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Tên bộ truyện tranh của bạn..."
              className={`w-full px-3 py-2 rounded-lg text-xs border focus:outline-none ${
                isDark
                  ? "bg-slate-900 border-slate-700 text-white focus:border-pink-500"
                  : "bg-white border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
              }`}
            />
            <textarea
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              rows={2}
              placeholder="Tóm tắt thế giới hoặc bối cảnh (tùy chọn)..."
              className={`w-full px-3 py-2 rounded-lg text-xs border resize-none focus:outline-none ${
                isDark
                  ? "bg-slate-900 border-slate-700 text-white focus:border-pink-500"
                  : "bg-white border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
              }`}
            />
            <div className="grid grid-cols-2 gap-1.5">
              {COMIC_ART_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setNewStyle(st.id)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border text-left transition-all cursor-pointer ${
                    newStyle === st.id
                      ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                      : isDark
                      ? "bg-slate-900 border-slate-700 text-slate-300"
                      : "bg-white border-pink-200 text-[#6B2D50]"
                  }`}
                >
                  {st.shortLabel}
                </button>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={creatingProject}
                className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-[#E91E8C] text-white hover:bg-[#d1177c] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1"
              >
                {creatingProject && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Lưu bộ truyện
              </button>
              <button
                type="button"
                onClick={() => setShowNewProject(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  isDark ? "border-slate-700 text-slate-300" : "border-pink-200 text-[#6B2D50]"
                }`}
              >
                Hủy
              </button>
            </div>
          </form>
        )}

        {/* Danh sách dự án */}
        <div className="space-y-2 flex-1">
          {projects.length === 0 ? (
            <div className={`p-4 rounded-xl border text-center space-y-2 ${subtleSurface}`}>
              <Layers className="w-7 h-7 mx-auto text-[#E91E8C]/70" />
              <p className={`text-xs font-semibold ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
                Chưa có bộ truyện tranh nào
              </p>
              <p className={`text-[11px] leading-relaxed ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                Gõ 1 câu mô tả nhân vật ở bên phải, hệ thống sẽ tự lập dự án đầu tiên cho bạn.
              </p>
            </div>
          ) : (
            projects.map((proj) => {
              const selected = activeProject?.id === proj.id;
              const styleMeta = getArtStyleById(proj.artStyle);
              return (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => onSelectProject(proj.id)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                    selected
                      ? isDark
                        ? "bg-pink-950/40 border-pink-500 ring-1 ring-pink-500/40"
                        : "bg-[#FDF2F8] border-[#E91E8C] ring-1 ring-pink-300"
                      : isDark
                      ? "bg-slate-950/50 border-slate-800 hover:border-slate-700"
                      : "bg-white border-pink-100 hover:border-pink-300"
                  }`}
                >
                  <div className="w-11 h-14 rounded-lg overflow-hidden shrink-0 border border-pink-200/40 bg-slate-800 flex items-center justify-center">
                    {proj.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={proj.coverUrl} alt={proj.title} className="w-full h-full object-cover" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-[#E91E8C]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-bold truncate ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                      {proj.title}
                    </p>
                    <p className={`text-[10px] mt-0.5 truncate ${isDark ? "text-pink-300" : "text-[#E91E8C]"}`}>
                      {styleMeta.shortLabel}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                      {proj._count.characters} nhân vật • {proj._count.pages} trang
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Trạng thái tầng vẽ ảnh */}
        {capabilities && (
          <div className={`p-3 rounded-xl border text-[11px] space-y-1.5 ${subtleSurface}`}>
            <div className="flex items-center justify-between gap-1.5 font-bold">
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#E91E8C]" />
                <span>Động cơ vẽ ảnh AI</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  capabilities.localComicRenderer
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-amber-500/15 text-amber-500"
                }`}
              >
                {capabilities.localComicRenderer ? "Local GPU" : "Cloud"}
              </span>
            </div>
            <p className={isDark ? "text-slate-400" : "text-[#6B2D50]"}>
              {capabilities.localComicRenderer
                ? `${capabilities.localModelName || "Animagine XL 4.0"} (${capabilities.localGpuName || "RTX 4060"})${
                    capabilities.ipAdapterReady ? " • IP-Adapter khóa mặt" : ""
                  }`
                : capabilities.comfyuiLocal
                ? "Ưu tiên: ComfyUI Local (RTX 4060)"
                : capabilities.cloudflareFlux
                ? "Ưu tiên: Cloudflare Flux AI"
                : "Chưa bật động cơ vẽ Local (:8002) — chạy start_production.bat ở thư mục gốc để vẽ Anime RTX 4060 không giới hạn."}
            </p>
          </div>
        )}
      </aside>

      {/* Main Workspace: 1-Prompt Character Forge + Dàn Nhân Vật */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
        {/* Thanh ngữ cảnh bộ truyện đang chọn */}
        {activeProject && (
          <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className={`text-lg font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                  {activeProject.title}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#E91E8C]/15 text-[#E91E8C]">
                  {activeStyle.name}
                </span>
              </div>
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                {activeProject.description || "Đúc dàn nhân vật đồng nhất ngoại hình rồi chuyển thẳng sang vẽ truyện tranh."}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={togglingPublic}
                onClick={handleToggleProjectPublic}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  activeProject.isPublic
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : isDark
                    ? "bg-slate-800 border-slate-700 text-slate-200 hover:border-pink-500"
                    : "bg-white border-pink-200 text-[#1A0A14] hover:border-[#E91E8C]"
                }`}
              >
                {activeProject.isPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {activeProject.isPublic ? "Đang công khai Showcase" : "Chia sẻ cộng đồng"}
              </button>
              <button
                type="button"
                onClick={onGoToNovelToComic}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-sm cursor-pointer"
              >
                <Clapperboard className="w-3.5 h-3.5" />
                Vẽ truyện tranh từ dàn nhân vật này
              </button>
            </div>
          </div>
        )}

        {/* Style DNA Selector */}
        {activeProject && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {COMIC_ART_STYLES.map((st) => {
              const selected = activeProject.artStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleChangeProjectStyle(st.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    selected
                      ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-sm"
                      : isDark
                      ? "bg-slate-900 border-slate-800 text-slate-300 hover:border-pink-500/60"
                      : "bg-white border-pink-100 text-[#1A0A14] hover:border-[#E91E8C]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold">{st.shortLabel}</span>
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                  <p className={`text-[10px] mt-1 line-clamp-2 ${selected ? "text-pink-100" : isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                    {st.description}
                  </p>
                </button>
              );
            })}
          </div>
        )}

        {/* KHU VỰC CHÍNH: ĐÚC NHÂN VẬT TỪ 1 CÂU PROMPT */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardSurface}`}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className={`text-base font-extrabold flex items-center gap-2 ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                <UserPlus className="w-4 h-4 text-[#E91E8C]" />
                Đúc Nhân Vật Truyện Tranh Từ 1 Câu Prompt
              </h2>
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                Mô tả nhân vật bạn tưởng tượng bằng tiếng Việt — AI tự dựng hồ sơ, khóa ngoại hình và vẽ hình mẫu.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAdvancedPrompt((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                isDark
                  ? "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"
                  : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50]"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#E91E8C]" />
              Tự chỉnh Prompt nâng cao
              {showAdvancedPrompt ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Gợi ý nhanh 1 click */}
          <div className="flex flex-wrap gap-1.5">
            {PROMPT_INSPIRATIONS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setPromptVi(item.prompt)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  isDark
                    ? "bg-slate-950 border-slate-700 text-pink-300 hover:border-pink-500"
                    : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                }`}
              >
                Mẫu: {item.label}
              </button>
            ))}
          </div>

          <textarea
            value={promptVi}
            onChange={(e) => setPromptVi(e.target.value)}
            rows={3}
            placeholder="Ví dụ: Nam kiếm tu áo trắng tóc bạc dài, mắt đỏ lạnh lùng, đeo mặt nạ nửa mặt, phong cách manhwa chiến đấu..."
            className={`w-full rounded-xl p-3.5 text-sm border focus:outline-none resize-none leading-relaxed ${
              isDark
                ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                : "bg-[#FDF2F8]/50 border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
            }`}
          />

          {/* Bảng tinh chỉnh hồ sơ & Prompt tiếng Anh cho người thích tự prompt */}
          {showAdvancedPrompt && (
            <div className={`p-4 rounded-xl border space-y-3 ${subtleSurface}`}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold mb-1">Tên nhân vật</label>
                  <input
                    type="text"
                    value={charName}
                    onChange={(e) => setCharName(e.target.value)}
                    placeholder="AI tự đặt nếu để trống"
                    className={`w-full px-3 py-1.5 rounded-lg text-xs border focus:outline-none ${
                      isDark ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-pink-200 text-[#1A0A14]"
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">Biệt danh</label>
                  <input
                    type="text"
                    value={charAlias}
                    onChange={(e) => setCharAlias(e.target.value)}
                    placeholder="VD: Bạch Y Kiếm Thần"
                    className={`w-full px-3 py-1.5 rounded-lg text-xs border focus:outline-none ${
                      isDark ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-pink-200 text-[#1A0A14]"
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">Vai trò</label>
                  <div className="grid grid-cols-2 gap-1">
                    {(["Protagonist", "Antagonist", "Support", "Mentor"] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setCharRole(r)}
                        className={`py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                          charRole === r
                            ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                            : isDark
                            ? "bg-slate-900 border-slate-700 text-slate-300"
                            : "bg-white border-pink-200 text-[#6B2D50]"
                        }`}
                      >
                        {r === "Protagonist"
                          ? "Chính"
                          : r === "Antagonist"
                          ? "Phản diện"
                          : r === "Mentor"
                          ? "Sư phụ"
                          : "Phụ"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold mb-1">Tính cách</label>
                  <input
                    type="text"
                    value={charPersonality}
                    onChange={(e) => setCharPersonality(e.target.value)}
                    placeholder="Lạnh lùng bên ngoài, trọng tình nghĩa..."
                    className={`w-full px-3 py-1.5 rounded-lg text-xs border focus:outline-none ${
                      isDark ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-pink-200 text-[#1A0A14]"
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">Câu thoại đặc trưng</label>
                  <input
                    type="text"
                    value={charCatchphrase}
                    onChange={(e) => setCharCatchphrase(e.target.value)}
                    placeholder="Một kiếm này, chém đứt nhân quả!"
                    className={`w-full px-3 py-1.5 rounded-lg text-xs border focus:outline-none ${
                      isDark ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-pink-200 text-[#1A0A14]"
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">
                  Visual Anchor Prompt (Tiếng Anh khóa ngoại hình — tự do chỉnh sửa)
                </label>
                <textarea
                  value={appearancePromptEn}
                  onChange={(e) => setAppearancePromptEn(e.target.value)}
                  rows={3}
                  placeholder="Bấm 'Mở rộng hồ sơ bằng AI' để lumina-story:4b tự viết prompt khóa ngoại hình chuẩn..."
                  className={`w-full p-2.5 rounded-lg text-xs font-mono border resize-none focus:outline-none ${
                    isDark ? "bg-slate-900 border-slate-700 text-pink-200" : "bg-white border-pink-200 text-[#1A0A14]"
                  }`}
                />
              </div>
            </div>
          )}

          {/* Nút hành động */}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={expanding || generating || !promptVi.trim()}
              onClick={handleExpandPrompt}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 cursor-pointer ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-pink-300 hover:bg-slate-700"
                  : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
              }`}
            >
              {expanding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              {expanding ? "Đang dựng hồ sơ..." : "1. Mở rộng hồ sơ & Prompt (AI Local)"}
            </button>

            <button
              type="button"
              disabled={generating || expanding}
              onClick={handleGenerateCharacter}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-md transition-all disabled:opacity-50 cursor-pointer"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {generating ? "Đang vẽ tạo hình nhân vật..." : "2. Đúc Hình Mẫu Nhân Vật"}
            </button>
          </div>
        </section>

        {/* DÀN NHÂN VẬT ĐÃ KHÓA NGOẠI HÌNH CỦA BỘ TRUYỆN */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className={`text-sm font-extrabold uppercase tracking-wider ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
              Dàn Nhân Vật Đã Tạo ({activeProject?.characters.length || 0})
            </h3>
          </div>

          {!activeProject || activeProject.characters.length === 0 ? (
            <div className={`p-10 rounded-2xl border text-center space-y-2 ${cardSurface}`}>
              <UserPlus className="w-10 h-10 mx-auto text-[#E91E8C]/50" />
              <p className={`text-sm font-bold ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
                Chưa có nhân vật nào trong bộ truyện này
              </p>
              <p className={`text-xs max-w-md mx-auto ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                Chọn một câu mẫu bên trên hoặc tự mô tả nhân vật bạn muốn, rồi bấm &quot;Đúc Hình Mẫu Nhân Vật&quot; để bắt đầu xây dựng dàn diễn viên riêng.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {activeProject.characters.map((char) => {
                const variants = parseVariants(char.variantsJson);
                const isBusy = busyCharId === char.id || busyCharId?.startsWith(`${char.id}:`);
                return (
                  <article
                    key={char.id}
                    className={`rounded-2xl border overflow-hidden flex flex-col ${cardSurface}`}
                  >
                    {/* Chân dung nhân vật */}
                    <div className="relative aspect-[3/4] bg-slate-950 overflow-hidden group">
                      {char.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={char.avatarUrl}
                          alt={char.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs">
                          Chưa có ảnh
                        </div>
                      )}
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-950/80 text-white backdrop-blur-sm">
                          {char.role}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-950/75 text-pink-300 backdrop-blur-sm">
                          Seed #{char.seed}
                        </span>
                      </div>
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
                        {char.avatarUrl && (
                          <a
                            href={char.avatarUrl}
                            download={`${char.name}.jpg`}
                            className="p-1.5 rounded-lg bg-slate-950/80 text-white hover:bg-[#E91E8C] transition-colors"
                            title="Tải ảnh chân dung"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(isBusy)}
                          onClick={() => handleDeleteCharacter(char)}
                          className="p-1.5 rounded-lg bg-slate-950/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                          title="Xóa nhân vật"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Thông tin thẻ nhân vật */}
                    <div className="p-4 flex-1 flex flex-col gap-2.5">
                      <div>
                        <h4 className={`text-base font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                          {char.name}
                        </h4>
                        {char.alias && (
                          <p className="text-xs font-semibold text-[#E91E8C]">{char.alias}</p>
                        )}
                      </div>

                      {char.personality && (
                        <p className={`text-xs leading-relaxed ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
                          {char.personality}
                        </p>
                      )}

                      {char.catchphrase && (
                        <p
                          className={`text-xs italic px-3 py-2 rounded-lg border ${
                            isDark
                              ? "bg-slate-950/70 border-slate-800 text-pink-200"
                              : "bg-[#FDF2F8] border-pink-100 text-[#6B2D50]"
                          }`}
                        >
                          &ldquo;{char.catchphrase}&rdquo;
                        </p>
                      )}

                      {/* Biến thể biểu cảm đã đúc */}
                      {variants.length > 0 && (
                        <div className="space-y-1.5">
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                            Biểu cảm & Tư thế ({variants.length})
                          </span>
                          <div className="grid grid-cols-4 gap-1.5">
                            {variants.slice(0, 4).map((v, idx) => (
                              <a
                                key={`${v.imageUrl}_${idx}`}
                                href={v.imageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="relative aspect-square rounded-lg overflow-hidden border border-pink-200/40 group"
                                title={v.label}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={v.imageUrl} alt={v.label} className="w-full h-full object-cover" />
                                <span className="absolute inset-x-0 bottom-0 text-[9px] font-bold text-white bg-black/65 text-center py-0.5 truncate">
                                  {v.label}
                                </span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Đúc nhanh biểu cảm & Vẽ lại */}
                      <div className="mt-auto pt-2.5 border-t border-pink-100/20 space-y-2">
                        <div className="flex flex-wrap gap-1">
                          {CHARACTER_EXPRESSION_PRESETS.map((preset) => {
                            const loadingThis = busyCharId === `${char.id}:${preset.id}`;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={Boolean(isBusy)}
                                onClick={() => handleGenerateVariant(char, preset.id)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                                  isDark
                                    ? "bg-slate-950 border-slate-700 text-slate-300 hover:border-pink-500"
                                    : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50] hover:border-[#E91E8C]"
                                }`}
                              >
                                {loadingThis && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                                + {preset.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(isBusy)}
                            onClick={() => handleGenerateMultiview(char)}
                            data-testid={`multiview-btn-${char.id}`}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
                              isDark
                                ? "bg-pink-950/50 border-pink-500/50 text-pink-300 hover:bg-pink-900/50"
                                : "bg-[#FDF2F8] border-pink-300 text-[#E91E8C] hover:bg-pink-100"
                            }`}
                            title="Đúc thêm góc nghiêng 3/4 và toàn thân giữ mặt đồng nhất khi chiến đấu"
                          >
                            {busyCharId === `${char.id}:multiview` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3" />
                            )}
                            Khóa sâu 3 góc
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(isBusy)}
                            onClick={() => handleRerollCharacter(char)}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
                              isDark
                                ? "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                                : "bg-white border-pink-200 text-[#1A0A14] hover:bg-pink-50"
                            }`}
                          >
                            {busyCharId === char.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3 text-[#E91E8C]" />
                            )}
                            Vẽ lại mới
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
