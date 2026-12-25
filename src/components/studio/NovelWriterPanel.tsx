"use client";

import React, { useState, useEffect } from "react";
import {
  Feather,
  Sparkles,
  Save,
  Loader2,
  BookOpen,
  Clapperboard,
  Trash2,
  Plus,
  Globe,
  Lock,
  ArrowRight,
  FileText,
} from "lucide-react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { StudioProjectDTO, StudioNovelChapterDTO } from "@/components/studio/types";
import { NOVEL_WRITER_GENRES, NOVEL_PROMPT_INSPIRATIONS } from "@/lib/studio/work-types";
import { WorkspaceProjectCastBar } from "@/components/studio/WorkspaceProjectCastBar";

interface NovelWriterPanelProps {
  isDark: boolean;
  projects: import("./types").ProjectSummary[];
  activeProject: StudioProjectDTO | null;
  onSelectProject: (projectId: string) => void;
  onProjectsChanged: () => Promise<void>;
  onAdaptChapterToComic: (title: string, excerpt: string) => void;
}

const NOVEL_DRAFT_KEY_PREFIX = "lumina_studio_novel_writer_draft_v2";

export function NovelWriterPanel({
  isDark,
  projects,
  activeProject,
  onSelectProject,
  onProjectsChanged,
  onAdaptChapterToComic,
}: NovelWriterPanelProps) {
  const novelProjects = projects.filter(
    (p) => p.workType === "NOVEL_ORIGINAL" || (p._count.novelChapters) > 0
  );
  const currentNovelProject =
    activeProject;


  const [projectTitle, setProjectTitle] = useState("");
  const [genre, setGenre] = useState<string>(NOVEL_WRITER_GENRES[0]);
  const [promptVi, setPromptVi] = useState("");
  const [chapterTitle, setChapterTitle] = useState("");
  const [chapterContent, setChapterContent] = useState("");
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [creatingNewBook, setCreatingNewBook] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingPublic, setTogglingPublic] = useState(false);
  const [confirmDeleteChapId, setConfirmDeleteChapId] = useState<string | null>(null);
  const {data:session}=useSession();
  const owner=(session?.user as {id?:string})?.id;
  const scopedDraftKey = owner ? [NOVEL_DRAFT_KEY_PREFIX,owner,creatingNewBook ? "new" : currentNovelProject?.id || "new"].join(":") : "";
  const activeScope=React.useRef(scopedDraftKey);
  useEffect(()=>{
    activeScope.current=scopedDraftKey;
    return ()=>{activeScope.current=""};
  },[scopedDraftKey]);
  const [draftHydrated, setDraftHydrated] = useState("");
  const [authorLocks,setAuthorLocks] = useState("");

  useEffect(() => {
    setDraftHydrated("");
    setAuthorLocks("");
    try {
      const raw = scopedDraftKey && (localStorage.getItem(scopedDraftKey) ||
        (!creatingNewBook && owner===currentNovelProject?.userId && currentNovelProject?.id
          ? localStorage.getItem(NOVEL_DRAFT_KEY_PREFIX+":"+currentNovelProject.id) : null));
      if (raw) {
        const d = JSON.parse(raw);
        if (typeof d.authorLocks==="string") setAuthorLocks(d.authorLocks);
        setProjectTitle(typeof d.projectTitle === "string" ? d.projectTitle : "");
        if (typeof d.genre === "string") setGenre(d.genre);
        setPromptVi(typeof d.promptVi === "string" ? d.promptVi : "");
        setChapterTitle(typeof d.chapterTitle === "string" ? d.chapterTitle : "");
        setChapterContent(typeof d.chapterContent === "string" ? d.chapterContent : "");
        setEditingChapterId(typeof d.editingChapterId==="string" ? d.editingChapterId : null);
      } else {
        setProjectTitle(creatingNewBook ? "" : currentNovelProject?.title || "");
        setPromptVi("");
        setChapterTitle("");
        setChapterContent("");
        setEditingChapterId(null);
      }
      setDraftHydrated(scopedDraftKey);
    } catch {
      setChapterContent(""); setPromptVi(""); setEditingChapterId(null); setChapterTitle("");
    }
  }, [owner,creatingNewBook,scopedDraftKey,currentNovelProject?.userId,currentNovelProject?.id,currentNovelProject?.title]);

  useEffect(() => {
    if (!scopedDraftKey || draftHydrated!==scopedDraftKey) return;
    try {
      localStorage.setItem(
        scopedDraftKey,
        JSON.stringify({ editingChapterId, authorLocks, projectTitle, genre, promptVi, chapterTitle, chapterContent })
      );
    } catch {
      // ignore
    }
  }, [editingChapterId, authorLocks, draftHydrated, scopedDraftKey, projectTitle, genre, promptVi, chapterTitle, chapterContent]);

  const chapters: StudioNovelChapterDTO[] = [...(currentNovelProject?.novelChapters || [])].sort((a,b)=>a.chapterNumber-b.chapterNumber);
  const nextChapterNumber = (chapters[chapters.length - 1]?.chapterNumber || 0) + 1;
  const wordCount = chapterContent.trim() ? chapterContent.trim().split(/\s+/).length : 0;

  const handleGenerateChapter = async () => {
    if (promptVi.trim().length < 6) {
      toast.error("Hãy nhập ít nhất 1 câu ý tưởng diễn biến chương để lumina-story:4b sáng tác.");
      return;
    }
    setGenerating(true);
    try {
      const targetProjectId = creatingNewBook ? undefined : currentNovelProject?.id;

      const res = await fetch("/api/studio/novels/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ai_generate",
          projectId: targetProjectId,
          projectTitle: projectTitle.trim() || undefined,
          genre,
          chapterTitle: chapterTitle.trim() || undefined,
          promptVi: promptVi.trim(),
          authorLocks,
          chapterNumber: creatingNewBook ? 1 : nextChapterNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.chapter) {
        toast.error(data.message || "AI chưa sáng tác được chương mới.");
        return;
      }
      if (activeScope.current!==scopedDraftKey) return;
      if (data.project?.id && owner && (creatingNewBook || !currentNovelProject)) {
        const key=[NOVEL_DRAFT_KEY_PREFIX,owner,data.project.id].join(":");
        try { localStorage.setItem(key,JSON.stringify({editingChapterId:data.chapter.id,authorLocks,projectTitle:data.project.title,genre,promptVi,chapterTitle:data.chapter.title,chapterContent:data.chapter.content})); }
        catch { toast.error("Đã lưu trên máy chủ. Không lưu được bản nháp trên thiết bị."); }
      }
      setEditingChapterId(data.chapter.id);
      setChapterTitle(data.chapter.title);
      setChapterContent(data.chapter.content);
      setCreatingNewBook(false);
      await onProjectsChanged();
      if (data.project?.id) onSelectProject(data.project.id);
      toast.success(
        `lumina-story:4b đã sáng tác xong "${data.chapter.title}" (${data.chapter.wordCount} từ) và tự lưu vào Kho!`
      );
    } catch {
      toast.error("Lỗi kết nối tới model sáng tác lumina-story:4b.");
    } finally {
      setGenerating(false);
    }
  };

  const handleManualSave = async () => {
    if (chapterContent.trim().length < 20) {
      toast.error("Nội dung chương cần tối thiểu 20 ký tự để lưu.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/studio/novels/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "manual_save",
          projectId: creatingNewBook ? undefined : currentNovelProject?.id,
          chapterId: editingChapterId || undefined,
          projectTitle: projectTitle.trim() || undefined,
          genre,
          chapterTitle: chapterTitle.trim() || `Chương ${creatingNewBook ? 1 : nextChapterNumber}`,
          promptVi: promptVi.trim() || undefined,
          manualContent: chapterContent.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể lưu chương truyện.");
        return;
      }
      if (activeScope.current!==scopedDraftKey) return;
      if (data.project?.id && owner && (creatingNewBook || !currentNovelProject)) {
        const key=[NOVEL_DRAFT_KEY_PREFIX,owner,data.project.id].join(":");
        try { localStorage.setItem(key,JSON.stringify({editingChapterId:data.chapter.id,authorLocks,projectTitle:data.project.title,genre,promptVi,chapterTitle:data.chapter.title,chapterContent:data.chapter.content})); }
        catch { toast.error("Đã lưu trên máy chủ. Không lưu được bản nháp trên thiết bị."); }
      }
      setEditingChapterId(data.chapter?.id || editingChapterId);
      setCreatingNewBook(false);
      await onProjectsChanged();
      if (data.project?.id) onSelectProject(data.project.id);
      toast.success("Đã lưu chương truyện chữ vào Kho Tác Phẩm Của Tôi!");
    } catch {
      toast.error("Lỗi kết nối khi lưu chương truyện.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteChapter = async (chap: StudioNovelChapterDTO) => {
    if (confirmDeleteChapId !== chap.id) {
      setConfirmDeleteChapId(chap.id);
      return;
    }
    try {
      const res = await fetch(`/api/studio/novels/write?chapterId=${encodeURIComponent(chap.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConfirmDeleteChapId(null);
        if (editingChapterId === chap.id) {
          setEditingChapterId(null);
          setChapterTitle("");
          setChapterContent("");
        }
        toast.success(`Đã xóa "${chap.title}".`);
        await onProjectsChanged();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.message || `Không thể xóa "${chap.title}".`);
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa chương truyện.");
    }
  };

  const handleTogglePublic = async () => {
    if (!currentNovelProject || togglingPublic) return;
    setTogglingPublic(true);
    try {
      const res = await fetch(`/api/studio/projects/${currentNovelProject.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: !currentNovelProject.isPublic }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(
          data.project.isPublic
            ? "Đã công khai Truyện Chữ lên Góc Sáng Tạo!"
            : "Đã chuyển Truyện Chữ về chế độ riêng tư."
        );
        await onProjectsChanged();
      }
    } finally {
      setTogglingPublic(false);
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
      {/* Left Rail: Danh sách Truyện Chữ Tự Làm & Mục lục chương */}
      <aside
        className={`w-full lg:w-72 xl:w-80 border-b lg:border-b-0 lg:border-r p-4 flex flex-col gap-3 overflow-y-auto shrink-0 ${
          isDark ? "bg-slate-900/80 border-slate-800" : "bg-white/95 border-pink-100"
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-xs font-bold uppercase tracking-wider ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
              Truyện Chữ Của Tôi
            </h2>
            <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
              {novelProjects.length} đầu truyện chữ tự sáng tác
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreatingNewBook(true);
              setEditingChapterId(null);
              setProjectTitle("");
              setChapterTitle("");
              setChapterContent("");
              setPromptVi("");
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#E91E8C] hover:bg-[#d1177c] text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Truyện mới
          </button>
        </div>

        {/* Chọn đầu truyện chữ */}
        {novelProjects.length > 0 && (
          <div className="space-y-1.5">
            {novelProjects.map((proj) => {
              const selected = !creatingNewBook && currentNovelProject?.id === proj.id;
              return (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => {
                    setCreatingNewBook(false);
                    onSelectProject(proj.id);

                  }}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                    selected
                      ? isDark
                        ? "bg-pink-950/40 border-pink-500"
                        : "bg-[#FDF2F8] border-[#E91E8C]"
                      : isDark
                      ? "bg-slate-950/50 border-slate-800 hover:border-slate-700"
                      : "bg-white border-pink-100 hover:border-pink-300"
                  }`}
                >
                  <p className={`text-xs font-bold truncate ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                    {proj.title}
                  </p>
                  <p className={`text-[10px] mt-0.5 ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    {proj._count.novelChapters} chương • {proj.isPublic ? "Công khai" : "Riêng tư"}
                  </p>
                </button>
              );
            })}
          </div>
        )}

        {/* Danh sách chương của truyện đang chọn */}
        {!creatingNewBook && currentNovelProject && (
          <div className="pt-2 border-t border-pink-200/30 space-y-2 flex-1">
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                Mục lục ({chapters.length} chương)
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingChapterId(null);
                  setChapterTitle("");
                  setChapterContent("");
                  setPromptVi("");
                }}
                className="text-[11px] font-bold text-[#E91E8C] hover:underline cursor-pointer"
              >
                + Chương {nextChapterNumber}
              </button>
            </div>
            {chapters.length === 0 ? (
              <p className={`text-[11px] ${isDark ? "text-slate-500" : "text-[#9D5E7B]"}`}>
                Chưa có chương nào. Hãy nhập 1 câu ý tưởng bên phải để AI viết Chương 1.
              </p>
            ) : (
              <div className="space-y-1.5">
                {chapters.map((ch) => (
                  <div
                    key={ch.id}
                    className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                      editingChapterId === ch.id
                        ? isDark
                          ? "bg-pink-950/30 border-pink-500/70"
                          : "bg-[#FDF2F8] border-[#E91E8C]"
                        : isDark
                        ? "bg-slate-950/50 border-slate-800"
                        : "bg-white border-pink-100"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChapterId(ch.id);
                        setChapterTitle(ch.title);
                        setChapterContent(ch.content);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className={`text-xs font-bold truncate ${isDark ? "text-slate-100" : "text-[#1A0A14]"}`}>
                        Ch.{ch.chapterNumber}: {ch.title}
                      </p>
                      <p className={`text-[10px] ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                        {ch.wordCount} từ
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteChapter(ch)}
                      onBlur={() => {
                        if (confirmDeleteChapId === ch.id) {
                          window.setTimeout(() => setConfirmDeleteChapId((cur) => (cur === ch.id ? null : cur)), 200);
                        }
                      }}
                      className={`rounded cursor-pointer transition-colors ${
                        confirmDeleteChapId === ch.id
                          ? "px-2 py-0.5 bg-red-600 text-white text-[10px] font-extrabold"
                          : "p-1 hover:bg-red-500/15 text-slate-400 hover:text-red-500"
                      }`}
                      title={
                        confirmDeleteChapId === ch.id
                          ? `Bấm lần nữa để xác nhận xóa "${ch.title}"`
                          : "Xóa chương"
                      }
                    >
                      {confirmDeleteChapId === ch.id ? "Xóa?" : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Main Editor Workspace */}
      <main className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 sm:space-y-5">
        {/* Dàn Nhân Vật & Khóa Ngoại Hình của bộ Truyện Chữ (AI bám sát khi viết & mang theo khi chuyển thể Truyện Tranh) */}
        <WorkspaceProjectCastBar
          isDark={isDark}
          workType="NOVEL_ORIGINAL"
          workspaceLabel="Bộ Truyện Chữ Tự Làm"
          projects={novelProjects}
          activeProject={creatingNewBook ? null : currentNovelProject}
          artStyle={currentNovelProject?.artStyle || "manhua_xianxia"}
          selectedCharacterIds={(currentNovelProject?.characters || []).map((c) => c.id)}
          allowCharacterSelection={false}
          onSelectProject={(pid) => {
            setCreatingNewBook(false);
            onSelectProject(pid);
          }}
          onCreateNewProject={async (title) => {
            const res = await fetch("/api/studio/projects", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title,
                description: `Thể loại: ${genre}`,
                workType: "NOVEL_ORIGINAL",
                sourceType: "PROMPT",
                artStyle: "manhua_xianxia",
              }),
            });
            const data = await res.json();
            if (res.ok && data.success && data.project?.id) {
              setCreatingNewBook(false);
              setProjectTitle(title);
              setEditingChapterId(null);
              setChapterTitle("");
              setChapterContent("");
              await onProjectsChanged();
              onSelectProject(data.project.id);
              return data.project;
            }
            toast.error(data.message || "Không thể tạo bộ truyện chữ mới.");
            return null;
          }}
          onProjectsChanged={onProjectsChanged}
        />

        {/* Header Bar */}
        <section className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className={`text-lg font-extrabold flex items-center gap-2 ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                <Feather className="w-5 h-5 text-[#E91E8C]" />
                Xưởng Sáng Tác Truyện Chữ AI (lumina-story:4b Local)
              </h1>
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                Gõ 1 câu ý tưởng để model cục bộ tự viết chương tiểu thuyết mượt mà, hoặc tự gõ tay — sau đó bấm 1 nút chuyển thể thẳng thành Truyện Tranh!
              </p>
            </div>
            {currentNovelProject && !creatingNewBook && (
              <button
                type="button"
                disabled={togglingPublic}
                onClick={handleTogglePublic}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  currentNovelProject.isPublic
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : isDark
                    ? "bg-slate-800 border-slate-700 text-slate-200 hover:border-pink-500"
                    : "bg-white border-pink-200 text-[#1A0A14] hover:border-[#E91E8C]"
                }`}
              >
                {currentNovelProject.isPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {currentNovelProject.isPublic ? "Đang công khai" : "Chia sẻ cộng đồng"}
              </button>
            )}
          </div>

          {/* Tên bộ truyện (khi tạo truyện mới) + Thể loại */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold mb-1">
                {creatingNewBook || !currentNovelProject ? "Tên bộ truyện chữ mới" : `Đang viết cho bộ: ${currentNovelProject.title}`}
              </label>
              <input
                type="text"
                value={creatingNewBook || !currentNovelProject ? projectTitle : currentNovelProject.title}
                disabled={!creatingNewBook && Boolean(currentNovelProject)}
                onChange={(e) => setProjectTitle(e.target.value)}
                placeholder="VD: Cửu Thiên Kiếm Đế (để trống AI tự đặt)"
                className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none disabled:opacity-70 ${
                  isDark
                    ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                    : "bg-[#FDF2F8]/50 border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
                }`}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">Thể loại</label>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none ${
                  isDark
                    ? "bg-slate-950 border-slate-700 text-white"
                    : "bg-[#FDF2F8]/50 border-pink-200 text-[#1A0A14]"
                }`}
              >
                {NOVEL_WRITER_GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Gợi ý 1 click */}
          <div className="flex flex-wrap gap-1.5">
            {NOVEL_PROMPT_INSPIRATIONS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setPromptVi(item.prompt);
                  setGenre(item.genre);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                  isDark
                    ? "bg-slate-950 border-slate-700 text-pink-300 hover:border-pink-500"
                    : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                }`}
              >
                Mẫu: {item.label}
              </button>
            ))}
          </div>

          {!creatingNewBook && chapters.length>0 && <p className="text-sm">{chapters.at(-1)?.summaryVi}</p>}
          <label className="block text-sm">Dữ kiện cần giữ khi viết tiếp
            <textarea className="block w-full rounded-lg border p-2" rows={2} maxLength={3500}
              placeholder="Thời điểm, địa điểm, nhân vật, xưng hô, thương tích và vật đang giữ"
              value={authorLocks} onChange={e=>setAuthorLocks(e.target.value)} />
          </label>
          <textarea
            value={promptVi}
            onChange={(e) => setPromptVi(e.target.value)}
            rows={3}
            placeholder={`Nhập 1 câu ý tưởng cho Chương ${creatingNewBook ? 1 : nextChapterNumber} (VD: Lâm Dạ bước vào bí cảnh cổ đại, chạm trán thủ vệ đá khổng lồ...)`}
            className={`w-full p-3.5 rounded-xl text-sm border resize-none focus:outline-none leading-relaxed ${
              isDark
                ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                : "bg-[#FDF2F8]/50 border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
            }`}
          />

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={generating || saving}
              onClick={handleGenerateChapter}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-md disabled:opacity-50 cursor-pointer"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {generating
                ? "lumina-story:4b đang sáng tác..."
                : `AI Sáng Tác Chương ${creatingNewBook ? 1 : nextChapterNumber}`}
            </button>
          </div>
        </section>

        {/* Trình biên tập & đọc chương truyện chữ */}
        <section className={`p-5 rounded-2xl border space-y-3.5 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#E91E8C]" />
              <h2 className={`text-sm font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                Bản Thảo Chương Truyện Chữ
              </h2>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${subtleSurface}`}>
                {wordCount} từ
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving || chapterContent.trim().length < 20}
                onClick={handleManualSave}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                  isDark
                    ? "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                    : "bg-white border-pink-200 text-[#1A0A14] hover:bg-pink-50"
                }`}
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5 text-[#E91E8C]" />}
                Lưu chương vào Kho
              </button>

              <button
                type="button"
                disabled={chapterContent.trim().length < 25}
                onClick={() =>
                  onAdaptChapterToComic(
                    `${currentNovelProject?.title || projectTitle || "Truyện Chữ Tự Làm"} — ${chapterTitle || "Chương mới"}`,
                    chapterContent.trim()
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <Clapperboard className="w-3.5 h-3.5" />
                Chuyển thể chương này → Truyện Tranh
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <input
            type="text"
            value={chapterTitle}
            onChange={(e) => setChapterTitle(e.target.value)}
            placeholder="Tiêu đề chương (VD: Chương 1: Đêm tuyết trên Thanh Vân Đỉnh)..."
            className={`w-full px-3.5 py-2 rounded-xl text-sm font-bold border focus:outline-none ${
              isDark
                ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                : "bg-white border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
            }`}
          />

          <textarea
            value={chapterContent}
            onChange={(e) => setChapterContent(e.target.value)}
            rows={14}
            placeholder="Nội dung chương truyện chữ sẽ hiện ở đây sau khi AI sáng tác (hoặc bạn có thể tự gõ trực tiếp rồi bấm Lưu chương vào Kho)..."
            className={`w-full p-4 rounded-xl text-sm leading-7 border resize-y focus:outline-none ${
              isDark
                ? "bg-slate-950 border-slate-700 text-slate-100 focus:border-pink-500"
                : "bg-[#FFFBFD] border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
            }`}
          />

          {chapters.length > 0 && (
            <div className="flex items-center justify-between pt-1">
              <span className={`text-xs inline-flex items-center gap-1.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                <BookOpen className="w-3.5 h-3.5 text-[#E91E8C]" />
                Tất cả chương đã lưu có thể đọc lại hoặc chuyển thể bất kỳ lúc nào tại Kho Tác Phẩm.
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingChapterId(null);
                  setChapterTitle("");
                  setChapterContent("");
                  setPromptVi("");
                  toast.success(`Sẵn sàng sáng tác Chương ${nextChapterNumber} nối tiếp mạch truyện!`);
                }}
                className="text-xs font-extrabold text-[#E91E8C] hover:underline cursor-pointer"
              >
                Viết tiếp Chương {nextChapterNumber} →
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
