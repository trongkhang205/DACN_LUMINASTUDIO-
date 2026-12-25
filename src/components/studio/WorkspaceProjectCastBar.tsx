"use client";

import React, { useState } from "react";
import {
  Plus,
  UserPlus,
  Lock,
  Check,
  X,
  Loader2,
  Sparkles,
  FolderOpen,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { StudioProjectDTO, StudioCharacterDTO } from "@/components/studio/types";
import { StudioWorkType } from "@/lib/studio/work-types";
import { COMIC_ART_STYLES } from "@/lib/studio/styles";

interface WorkspaceProjectCastBarProps {
  isDark: boolean;
  workType: StudioWorkType;
  workspaceLabel: string;
  projects: import("./types").ProjectSummary[];
  activeProject: StudioProjectDTO | null;
  artStyle: string;
  selectedCharacterIds: string[];
  onToggleCharacterId?: (charId: string) => void;
  onSelectProject: (projectId: string) => void;
  onCreateNewProject: (title: string) => Promise<StudioProjectDTO | null>;
  onResetForNewProject?: () => void;
  onProjectsChanged: () => Promise<void>;
  allowCharacterSelection?: boolean;
}

export function WorkspaceProjectCastBar({
  isDark,
  workType,
  workspaceLabel,
  projects,
  activeProject,
  artStyle,
  selectedCharacterIds,
  onToggleCharacterId,
  onSelectProject,
  onCreateNewProject,
  onResetForNewProject,
  onProjectsChanged,
  allowCharacterSelection = true,
}: WorkspaceProjectCastBarProps) {
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);

  const [showCastModal, setShowCastModal] = useState(false);
  const [charName, setCharName] = useState("");
  const [charRole, setCharRole] = useState("Nhân vật chính");
  const [charPromptVi, setCharPromptVi] = useState("");
  const [charPersonality, setCharPersonality] = useState("");
  const [charStyle, setCharStyle] = useState(artStyle || "manhwa_color");
  const [forgingChar, setForgingChar] = useState(false);
  const [deletingCharId, setDeletingCharId] = useState<string | null>(null);
  const [confirmDeleteCharId, setConfirmDeleteCharId] = useState<string | null>(null);

  const characters: StudioCharacterDTO[] = activeProject?.characters || [];

  const handleConfirmNewProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newProjectTitle.trim();
    if (clean.length < 2) {
      toast.error("Hãy nhập tên bộ truyện (ít nhất 2 ký tự).");
      return;
    }
    setCreatingProject(true);
    try {
      const created = await onCreateNewProject(clean);
      if (created) {
        setNewProjectTitle("");
        setShowNewProjectModal(false);
        onResetForNewProject?.();
        toast.success(`Đã tạo mới bộ "${created.title}"!`);
      }
    } finally {
      setCreatingProject(false);
    }
  };

  const handleQuickForgeCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (charName.trim().length < 1 || charPromptVi.trim().length < 6) {
      toast.error("Hãy nhập tên nhân vật và mô tả ngoại hình (tối thiểu 6 ký tự).");
      return;
    }
    setForgingChar(true);
    try {
      let targetProjectId = activeProject?.id;
      if (!targetProjectId) {
        const autoCreated = await onCreateNewProject(
          `${workspaceLabel} — ${charName.trim()}`
        );
        targetProjectId = autoCreated?.id;
      }
      if (!targetProjectId) {
        toast.error("Không thể khởi tạo bộ truyện để lưu nhân vật.");
        return;
      }

      const res = await fetch("/api/studio/characters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: targetProjectId,
          name: charName.trim(),
          role: charRole.trim() || "Nhân vật chính",
          personality: charPersonality.trim() || undefined,
          userPromptVi: charPromptVi.trim(),
          artStyle: charStyle || artStyle || "manhwa_color",
          quality: "fast",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể đúc & khóa nhân vật lúc này.");
        return;
      }

      await onProjectsChanged();
      if (data.character?.id && onToggleCharacterId && !selectedCharacterIds.includes(data.character.id)) {
        onToggleCharacterId(data.character.id);
      }
      setCharName("");
      setCharPromptVi("");
      setCharPersonality("");
      setShowCastModal(false);
      toast.success(`Đã đúc & khóa ngoại hình nhân vật "${data.character?.name || charName}" vào bộ truyện!`);
    } catch {
      toast.error("Lỗi kết nối khi đúc nhân vật.");
    } finally {
      setForgingChar(false);
    }
  };

  const handleDeleteChar = async (char: StudioCharacterDTO) => {
    if (confirmDeleteCharId !== char.id) {
      setConfirmDeleteCharId(char.id);
      return;
    }
    setDeletingCharId(char.id);
    try {
      const res = await fetch(`/api/studio/characters/${char.id}`, { method: "DELETE" });
      if (res.ok) {
        setConfirmDeleteCharId(null);
        toast.success(`Đã xóa nhân vật "${char.name}".`);
        await onProjectsChanged();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.message || `Không thể xóa nhân vật "${char.name}".`);
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa nhân vật.");
    } finally {
      setDeletingCharId(null);
    }
  };

  const cardBg = isDark
    ? "bg-slate-900/90 border-slate-800"
    : "bg-white border-pink-100 shadow-xs";

  return (
    <section className={`p-3.5 sm:p-4 rounded-2xl border space-y-3 ${cardBg}`}>
      {/* Hàng 1: Chọn Bộ Truyện đúng dòng + Nút Tạo truyện mới */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <FolderOpen className="w-4 h-4 text-[#E91E8C] shrink-0" />
          <label className="text-[11px] font-bold shrink-0 hidden md:inline">
            {workspaceLabel}:
          </label>
          <select
            aria-label={`Chọn bộ thuộc ${workspaceLabel}`}
            value={activeProject?.id || ""}
            onChange={(e) => {
              if (e.target.value) onSelectProject(e.target.value);
            }}
            className={`min-w-0 flex-1 sm:max-w-xs px-3 py-2 rounded-xl text-xs font-bold border focus:outline-none focus:border-[#E91E8C] ${
              isDark
                ? "bg-slate-950 border-slate-700 text-white"
                : "bg-[#FDF2F8]/60 border-pink-200 text-[#1A0A14]"
            }`}
          >
            {projects.length === 0 ? (
              <option value="">Chưa có bộ nào — bấm Tạo mới hoặc tạo tự động</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p._count.pages} trang • {p._count.characters} NV)
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowNewProjectModal(true)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tạo truyện mới</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCharStyle(artStyle || "manhwa_color");
              setShowCastModal(true);
            }}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer ${
              isDark
                ? "bg-slate-800 border-slate-700 text-pink-300 hover:border-pink-500"
                : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Đúc & Khóa NV</span>
          </button>
        </div>
      </div>

      {/* Hàng 2: Dàn Nhân Vật & Khóa Ngoại Hình của riêng bộ truyện đang chọn */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        <span
          className={`inline-flex items-center gap-1 text-[11px] font-bold shrink-0 ${
            isDark ? "text-slate-400" : "text-[#9D5E7B]"
          }`}
        >
          <Lock className="w-3 h-3 text-emerald-500" />
          Nhân vật khóa ({characters.length}):
        </span>

        {characters.length === 0 ? (
          <span className={`text-[11px] shrink-0 ${isDark ? "text-slate-500" : "text-[#9D5E7B]"}`}>
            Chưa khóa nhân vật nào cho bộ này — bấm &ldquo;Đúc &amp; Khóa NV&rdquo; để đồng nhất khuôn mặt xuyên suốt các trang.
          </span>
        ) : (
          characters.map((ch) => {
            const selected = !allowCharacterSelection || selectedCharacterIds.includes(ch.id);
            return (
              <div
                key={ch.id}
                className={`inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full border text-[11px] font-bold shrink-0 transition-all ${
                  selected
                    ? isDark
                      ? "bg-emerald-950/40 border-emerald-500/60 text-emerald-200"
                      : "bg-emerald-50 border-emerald-300 text-emerald-800"
                    : isDark
                    ? "bg-slate-950 border-slate-800 text-slate-400"
                    : "bg-white border-pink-200 text-[#6B2D50]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => allowCharacterSelection && onToggleCharacterId?.(ch.id)}
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                  title={
                    allowCharacterSelection
                      ? selected
                        ? "Đang bật khóa ngoại hình cho nhân vật này (bấm để tắt)"
                        : "Bấm để bật khóa ngoại hình nhân vật này vào khung tranh"
                      : "Nhân vật thuộc bộ truyện này"
                  }
                >
                  {ch.avatarUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={ch.avatarUrl}
                      alt={ch.name}
                      className="w-5 h-5 rounded-full object-cover border border-white/40"
                    />
                  ) : (
                    <span className="w-5 h-5 rounded-full bg-[#E91E8C]/20 text-[#E91E8C] flex items-center justify-center text-[10px]">
                      {ch.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="max-w-[110px] truncate">{ch.name}</span>
                  {selected && <Check className="w-3 h-3 text-emerald-500" />}
                </button>
                <button
                  type="button"
                  disabled={deletingCharId === ch.id}
                  onClick={() => handleDeleteChar(ch)}
                  onBlur={() => {
                    if (confirmDeleteCharId === ch.id) {
                      window.setTimeout(() => setConfirmDeleteCharId((cur) => (cur === ch.id ? null : cur)), 200);
                    }
                  }}
                  className={`rounded-full cursor-pointer transition-colors ${
                    confirmDeleteCharId === ch.id
                      ? "px-1.5 py-0.5 bg-red-600 text-white text-[10px] font-extrabold"
                      : "p-0.5 hover:bg-red-500/20 text-slate-400 hover:text-red-500"
                  }`}
                  title={
                    confirmDeleteCharId === ch.id
                      ? `Bấm lần nữa để xác nhận xóa "${ch.name}"`
                      : "Xóa nhân vật khỏi bộ truyện"
                  }
                >
                  {deletingCharId === ch.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : confirmDeleteCharId === ch.id ? (
                    "Xóa?"
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Modal Tạo Truyện Mới đúng workType */}
      {showNewProjectModal && (
        <div className="fixed inset-0 z-[1200] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <form
            onSubmit={handleConfirmNewProject}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${
              isDark ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-pink-200 text-[#1A0A14]"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#E91E8C]" />
                Tạo bộ mới ({workspaceLabel})
              </h3>
              <button
                type="button"
                onClick={() => setShowNewProjectModal(false)}
                className="p-1.5 rounded-lg hover:bg-pink-500/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold block">Tên bộ truyện mới</label>
              <input
                type="text"
                autoFocus
                value={newProjectTitle}
                onChange={(e) => setNewProjectTitle(e.target.value)}
                placeholder={
                  workType === "NOVEL_ORIGINAL"
                    ? "VD: Kiếm Ảnh Trúc Lâm"
                    : workType === "COMIC_ADAPTATION"
                    ? "VD: Chuyển thể Thanh Vân Đỉnh"
                    : "VD: Thợ Săn Hầm Ngục Neon"
                }
                className={`w-full px-3.5 py-2.5 rounded-xl text-sm border focus:outline-none focus:border-[#E91E8C] ${
                  isDark ? "bg-slate-950 border-slate-700 text-white" : "bg-[#FDF2F8]/50 border-pink-200 text-[#1A0A14]"
                }`}
              />
              <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                Bộ truyện mới sẽ có kho trang và dàn nhân vật khóa tách biệt hoàn toàn với các bộ cũ.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewProjectModal(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  isDark ? "border-slate-700 text-slate-300" : "border-pink-200 text-[#6B2D50]"
                }`}
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creatingProject}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white disabled:opacity-50 cursor-pointer"
              >
                {creatingProject ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Tạo ngay
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Đúc & Khóa Nhân Vật nhanh ngay trong xưởng */}
      {showCastModal && (
        <div className="fixed inset-0 z-[1200] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <form
            onSubmit={handleQuickForgeCharacter}
            className={`w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border p-5 space-y-3.5 ${
              isDark ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-pink-200 text-[#1A0A14]"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#E91E8C]" />
                Đúc &amp; Khóa Ngoại Hình Nhân Vật (IP-Adapter)
              </h3>
              <button
                type="button"
                onClick={() => setShowCastModal(false)}
                className="p-1.5 rounded-lg hover:bg-pink-500/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold block mb-1">Tên nhân vật *</label>
                <input
                  type="text"
                  required
                  value={charName}
                  onChange={(e) => setCharName(e.target.value)}
                  placeholder="VD: Lâm Dạ"
                  className={`w-full px-3 py-2 rounded-xl text-xs border focus:outline-none focus:border-[#E91E8C] ${
                    isDark ? "bg-slate-950 border-slate-700 text-white" : "bg-[#FDF2F8]/50 border-pink-200"
                  }`}
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Vai trò</label>
                <input
                  type="text"
                  value={charRole}
                  onChange={(e) => setCharRole(e.target.value)}
                  placeholder="Nhân vật chính / Nữ chính / Phản diện"
                  className={`w-full px-3 py-2 rounded-xl text-xs border focus:outline-none focus:border-[#E91E8C] ${
                    isDark ? "bg-slate-950 border-slate-700 text-white" : "bg-[#FDF2F8]/50 border-pink-200"
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold block mb-1">Mô tả ngoại hình tiếng Việt *</label>
              <textarea
                rows={3}
                required
                value={charPromptVi}
                onChange={(e) => setCharPromptVi(e.target.value)}
                placeholder="VD: Thiếu niên 19 tuổi tóc đen dài buộc cao, mắt vàng lạnh lùng, mặc áo choàng xanh mực thêu vân bạc, đeo kiếm cổ..."
                className={`w-full px-3 py-2 rounded-xl text-xs border resize-none focus:outline-none focus:border-[#E91E8C] ${
                  isDark ? "bg-slate-950 border-slate-700 text-white" : "bg-[#FDF2F8]/50 border-pink-200"
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold block mb-1">Tính cách ngắn gọn</label>
                <input
                  type="text"
                  value={charPersonality}
                  onChange={(e) => setCharPersonality(e.target.value)}
                  placeholder="VD: Trầm tĩnh, kiên định, trọng nghĩa"
                  className={`w-full px-3 py-2 rounded-xl text-xs border focus:outline-none focus:border-[#E91E8C] ${
                    isDark ? "bg-slate-950 border-slate-700 text-white" : "bg-[#FDF2F8]/50 border-pink-200"
                  }`}
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Phong cách vẽ chân dung</label>
                <select
                  value={charStyle}
                  onChange={(e) => setCharStyle(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl text-xs border focus:outline-none ${
                    isDark ? "bg-slate-950 border-slate-700 text-white" : "bg-[#FDF2F8]/50 border-pink-200"
                  }`}
                >
                  {COMIC_ART_STYLES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCastModal(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  isDark ? "border-slate-700 text-slate-300" : "border-pink-200 text-[#6B2D50]"
                }`}
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={forgingChar}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white disabled:opacity-50 cursor-pointer"
              >
                {forgingChar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                {forgingChar ? "Đang vẽ & khóa ngoại hình..." : "Đúc & Khóa vào bộ truyện"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
