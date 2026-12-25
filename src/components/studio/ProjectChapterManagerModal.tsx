"use client";

import React, { useMemo, useState } from "react";
import { describePage, orderChapterPages } from "@/lib/studio/chapter-page-info";
import Link from "next/link";
import {
  Check,
  ExternalLink,
  GitMerge,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  Save,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { StudioProjectDTO } from "@/components/studio/types";
import {
  formatChapterLabel,
  validateProjectMergeCompatibility,
} from "@/lib/studio/chapter-rules";

interface ProjectChapterManagerModalProps {
  project: StudioProjectDTO;
  allProjects: import("./types").ProjectSummary[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onContinueChapterInCreate: (project: StudioProjectDTO, chapterId: string) => void;
}

export function ProjectChapterManagerModal({
  project,
  allProjects,
  onClose,
  onUpdated,
  onContinueChapterInCreate,
}: ProjectChapterManagerModalProps) {
  const [tab, setTab] = useState<"chapters" | "merge" | "meta">("chapters");
  const [busy, setBusy] = useState(false);

  // Meta editing state
  const [editTitle, setEditTitle] = useState(project.title);
  const [editDesc, setEditDesc] = useState(project.description || "");
  const [selectedCover, setSelectedCover] = useState(project.coverUrl || "");

  // New Chapter form
  const chapters = project.comicChapters || [];
  const defaultNextNum =
    chapters.length > 0
      ? Math.floor(chapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0)) + 1
      : 1;
  const [newChapNum, setNewChapNum] = useState(String(defaultNextNum));
  const [newChapTitle, setNewChapTitle] = useState(`Chương ${defaultNextNum}`);
  const [newChapKind, setNewChapKind] = useState<"PROLOGUE" | "MAIN" | "EXTRA" | "SPECIAL">("MAIN");
  const [newArcTitle, setNewArcTitle] = useState("");
  const [newReadingMode, setNewReadingMode] = useState<"manga_page" | "webtoon_scroll">("manga_page");

  // Split & Merge Chapter states
  const [splitChapterId, setSplitChapterId] = useState<string | null>(null);
  const [splitAtPage, setSplitAtPage] = useState(2);
  const [mergeSourceChapId, setMergeSourceChapId] = useState<string>("");
  const [mergeTargetChapId, setMergeTargetChapId] = useState<string>("");

  // Merge Project state
  const [sourceProjectId, setSourceProjectId] = useState("");
  const [deleteSourceAfterMerge, setDeleteSourceAfterMerge] = useState(true);

  const compatibleSourceProjects = useMemo(() => {
    return allProjects
      .filter((p) => p.id !== project.id)
      .map((p) => ({
        project: p,
        compat: validateProjectMergeCompatibility(p.workType, project.workType),
      }));
  }, [allProjects, project.id, project.workType]);

  const linkedSource = (p: import("./types").ProjectSummary) => p.linked;
  const cannotMerge = chapters.some(c => c.id === mergeSourceChapId && c.publishedChapterId);
  const pagesByChapterId = useMemo(() => {
    const map = new Map<string, typeof project.pages>();
    for (const pg of orderChapterPages(project.pages || [])) {
      const key = pg.chapterId || "__unassigned__";
      const arr = map.get(key) || [];
      arr.push(pg);
      map.set(key, arr);
    }
    return map;
  }, [project.pages]);

  const handleSaveMeta = async () => {
    if (!editTitle.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDesc.trim() || null,
          coverUrl: selectedCover || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể cập nhật thông tin.");
        return;
      }
      toast.success("Đã cập nhật tên, mô tả & ảnh bìa bộ truyện!");
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChapter = async () => {
    const parsedNum = Number(newChapNum);
    if (!newChapTitle.trim() || Number.isNaN(parsedNum) || parsedNum < 0) {
      toast.error("Số chap và tiêu đề chưa hợp lệ (hỗ trợ cả 0, 1, 1.5, 2...).");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/chapters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          chapterNumber: parsedNum,
          chapterKind: newChapKind,
          arcTitle: newArcTitle.trim() || null,
          readingMode: newReadingMode,
          title: newChapTitle.trim(),
          plannedPages: 4,
          status: "DRAFT",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể tạo chap mới.");
        return;
      }
      toast.success(`Đã tạo ${formatChapterLabel(parsedNum, newChapKind)}!`);
      const nextN = Math.floor(parsedNum) + 1;
      setNewChapNum(String(nextN));
      setNewChapTitle(`Chương ${nextN}`);
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleSplitChapter = async (chapterId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/chapters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "split",
          chapterId,
          splitAtPageNumber: splitAtPage,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể tách chap.");
        return;
      }
      setSplitChapterId(null);
      toast.success(data.message || "Đã tách chap thành công!");
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleMergeChapters = async () => {
    if (!mergeSourceChapId || !mergeTargetChapId || mergeSourceChapId === mergeTargetChapId) {
      toast.error("Vui lòng chọn 2 chap khác nhau để gộp.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/chapters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "merge",
          sourceChapterId: mergeSourceChapId,
          targetChapterId: mergeTargetChapId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể gộp 2 chap.");
        return;
      }
      setMergeSourceChapId("");
      setMergeTargetChapId("");
      toast.success(data.message || "Đã gộp chap thành công!");
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateChapterStatus = async (chapterId: string, status: string) => {
    const count = pagesByChapterId.get(chapterId)?.length ?? 0;
    if (status === "COMPLETED" && count && !confirm("Xác nhận chương đã đủ " + count + " trang và dùng số này khi kiểm tra phát hành?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/chapters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterId, status, plannedPages: status === "COMPLETED" && count ? count : undefined }),
      });
      if (res.ok) {
        toast.success(`Đã chuyển trạng thái chap sang ${status}.`);
        await onUpdated();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteChapter = async (chapterId: string, title: string) => {
    if (!confirm(`Xóa "${title}" và toàn bộ trang trong chap này?`)) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/studio/projects/${project.id}/chapters?chapterId=${encodeURIComponent(chapterId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || "Đã xóa chap.");
        await onUpdated();
      } else {
        toast.error(data.message || "Không thể xóa chap.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleMergeProject = async () => {
    if (!sourceProjectId || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceProjectId,
          deleteSourceAfterMerge,
          mergeAsNewChapter: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể gộp 2 bộ truyện.");
        return;
      }
      setSourceProjectId("");
      toast.success(data.message || "Đã gộp bộ truyện thành công!");
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handlePublishCatalog = async () => {
    const ready = chapters.filter(ch => ["COMPLETED", "PUBLISHED"].includes(ch.status));
    const summary = chapters.length ? ready.length + "/" + chapters.length + " chương hoàn tất hoặc đã đăng" : renderedPages.length + " trang có ảnh";
    if (!confirm(summary + ". Bản nháp chưa hoàn tất sẽ được bỏ qua. Hệ thống chưa kiểm duyệt nội dung tự động. Hãy kiểm tra lời thoại và thứ tự trang. Ảnh chương đã đăng được giữ nguyên. Tiếp tục phát hành?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/publish-catalog`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể đồng bộ lên Kho Truyện Chính.");
        return;
      }
      toast.success(data.message || "Đã đồng bộ lên Kho Truyện Chính!");
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const renderedPages = (project.pages || []).filter((p) => Boolean(p.composedImageUrl));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
        style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)", color: "var(--text-main)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0" style={{ borderColor: "var(--border-default)" }}>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold truncate flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#E91E8C]" />
              Quản lý Chap &amp; Gộp: {project.title}
            </h3>
            <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Tách/Gộp Chap chuẩn xuất bản (Chap 0, 1, 1.5, 2...), gộp bộ truyện cùng loại và đồng bộ Kho Truyện Chính
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#E91E8C]/10 cursor-pointer" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Tabs */}
        <div className="px-5 pt-3 flex items-center gap-2 border-b pb-2.5 shrink-0" style={{ borderColor: "var(--border-default)" }}>
          {(
            [
              { id: "chapters", label: `Chia & Gộp Chap (${chapters.length})` },
              { id: "merge", label: "Gộp Bộ Truyện Cùng Loại" },
              { id: "meta", label: "Tên, Bìa & Kho Chính" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                tab === t.id ? "bg-[#E91E8C] text-white" : "border"
              }`}
              style={tab === t.id ? undefined : { borderColor: "var(--border-default)" }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === "chapters" && (
            <>
              {/* Form tạo chap mới */}
              <div className="p-4 rounded-xl border space-y-3" style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}>
                <p className="text-xs font-extrabold text-[#E91E8C] flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5" /> Tạo Chap mới (hỗ trợ số thập phân 0, 1.5, 2.1...)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={newChapNum}
                    onChange={(e) => setNewChapNum(e.target.value)}
                    placeholder="Số chap (0, 1, 1.5)"
                    className="px-3 py-1.5 rounded-lg text-xs border"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  />
                  <select
                    value={newChapKind}
                    onChange={(e) => setNewChapKind(e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-lg text-xs border"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  >
                    <option value="MAIN">Chính truyện (MAIN)</option>
                    <option value="PROLOGUE">Mở đầu (Chap 0)</option>
                    <option value="EXTRA">Ngoại truyện (EXTRA)</option>
                    <option value="SPECIAL">Đặc biệt (SPECIAL)</option>
                  </select>
                  <select
                    value={newReadingMode}
                    onChange={(e) => setNewReadingMode(e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-lg text-xs border"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  >
                    <option value="manga_page">Đọc trang Manga</option>
                    <option value="webtoon_scroll">Cuộn liền Webtoon</option>
                  </select>
                  <input
                    type="text"
                    value={newArcTitle}
                    onChange={(e) => setNewArcTitle(e.target.value)}
                    placeholder="Hồi / Arc (tùy chọn)"
                    className="px-3 py-1.5 rounded-lg text-xs border"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newChapTitle}
                    onChange={(e) => setNewChapTitle(e.target.value)}
                    placeholder="Tên chap (VD: Đêm Mưa Thép)"
                    className="flex-1 px-3 py-1.5 rounded-lg text-xs border"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateChapter}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-extrabold bg-[#E91E8C] text-white hover:bg-[#d1177c] disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    Tạo Chap
                  </button>
                </div>
              </div>

              {/* Danh sách các Chap hiện có */}
              <div className="space-y-2.5">
                {chapters.length === 0 ? (
                  <p className="text-xs text-center py-6" style={{ color: "var(--text-muted)" }}>
                    Chưa có chap nào được phân tách. Tạo Chap mới phía trên hoặc vẽ trang mới trong Xưởng!
                  </p>
                ) : (
                  chapters.map((ch) => {
                    const chPages = pagesByChapterId.get(ch.id) || [];
                    return (
                      <div
                        key={ch.id}
                        className="p-3.5 rounded-xl border space-y-2.5"
                        style={{ borderColor: "var(--border-default)" }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {ch.thumbnailUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={ch.thumbnailUrl} alt={ch.title} className="w-9 h-12 rounded-lg object-cover shrink-0 bg-slate-900" />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#E91E8C]/15 text-[#E91E8C]">
                                  {formatChapterLabel(ch.chapterNumber, ch.chapterKind)}
                                </span>
                                {ch.arcTitle && (
                                  <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                    • {ch.arcTitle}
                                  </span>
                                )}
                                <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                                  ({chPages.length} trang)
                                </span>
                              </div>
                              <p className="text-xs font-extrabold truncate mt-0.5">{ch.title}</p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              value={ch.status}
                              onChange={(e) => handleUpdateChapterStatus(ch.id, e.target.value)}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer"
                              style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
                              aria-label={`Trạng thái ${ch.title}`}
                            >
                              <option value="DRAFT">Nháp (Ẩn công khai)</option>
                              <option value="COMPLETED">Hoàn tất</option>
                              <option value="PUBLISHED">Đã phát hành</option>
                            </select>

                            <button
                              type="button"
                              data-testid="manager-continue-chapter"
                              disabled={Boolean(ch.publishedChapterId) || ch.status === "PUBLISHED"}
                              onClick={() => onContinueChapterInCreate(project, ch.id)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#E91E8C] text-white hover:bg-[#d1177c] disabled:opacity-40 cursor-pointer"
                              title={
                                ch.publishedChapterId || ch.status === "PUBLISHED"
                                  ? "Chap đã phát hành công khai — hãy tạo Chap sau để tiếp tục"
                                  : chPages.length > 0
                                  ? "Mở Xưởng để viết tiếp Chap này mà không mất trang cũ"
                                  : "Mở Xưởng để vẽ Chap này"
                              }
                            >
                              {chPages.length > 0 ? "Viết tiếp Chap này" : "Vẽ Chap này"}
                            </button>

                            {chPages.length > 0 && (
                              <details className="w-full text-xs">
                                <summary className="cursor-pointer">Chi tiết từng trang</summary>
                                <ol className="mt-2 space-y-1">
                                  {chPages.map((page,i) => <li key={page.id}>{describePage(page,i,chPages.length)}</li>)}
                                </ol>
                              </details>
                            )}
                            {chPages.length >= 2 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSplitChapterId(splitChapterId === ch.id ? null : ch.id);
                                  setSplitAtPage(chPages[Math.floor(chPages.length / 2)]?.pageNumber || 2);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer"
                                style={{ borderColor: "var(--border-default)" }}
                              >
                                <Scissors className="w-3 h-3 text-[#E91E8C]" /> Tách Chap
                              </button>
                            )}

                            {chapters.length > 1 && !ch.publishedChapterId && (
                              <button
                                type="button"
                                onClick={() => handleDeleteChapter(ch.id, ch.title)}
                                className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
                                title="Xóa chap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {splitChapterId === ch.id && chPages.length >= 2 && (
                          <div className="pt-2 border-t flex flex-wrap items-center gap-2 text-xs" style={{ borderColor: "var(--border-default)" }}>
                            <span>Tách thành Chap mới bắt đầu từ:</span>
                            <select
                              value={splitAtPage}
                              onChange={(e) => setSplitAtPage(Number(e.target.value))}
                              className="px-2.5 py-1 rounded-lg border text-xs"
                              style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
                            >
                              {chPages.slice(1).map((pg, idx) => (
                                <option key={pg.id} value={pg.pageNumber}>
                                  {describePage(pg, idx + 1, chPages.length)} — {pg.title.slice(0, 30)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSplitChapter(ch.id)}
                              className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                            >
                              Xác nhận tách
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Gộp 2 Chap trong cùng bộ */}
              {chapters.length >= 2 && (
                <div className="p-4 rounded-xl border space-y-2.5" style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}>
                  <p className="text-xs font-extrabold flex items-center gap-1.5">
                    <GitMerge className="w-3.5 h-3.5 text-[#E91E8C]" /> Gộp 2 Chap thành 1 Chap liền mạch
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={mergeSourceChapId}
                      onChange={(e) => setMergeSourceChapId(e.target.value)}
                      className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg text-xs border"
                      style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                    >
                      <option value="">-- Chọn Chap nguồn (sẽ chuyển trang đi) --</option>
                      {chapters.map((c) => (
                        <option key={c.id} value={c.id} disabled={!!c.publishedChapterId}>
                          {formatChapterLabel(c.chapterNumber, c.chapterKind)}: {c.title}{c.publishedChapterId ? " (đã đăng, chỉ làm đích)" : ""}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs font-bold">→ vào →</span>
                    <select
                      value={mergeTargetChapId}
                      onChange={(e) => setMergeTargetChapId(e.target.value)}
                      className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg text-xs border"
                      style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                    >
                      <option value="">-- Chọn Chap đích (giữ lại) --</option>
                      {chapters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {formatChapterLabel(c.chapterNumber, c.chapterKind)}: {c.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || cannotMerge || !mergeSourceChapId || !mergeTargetChapId || mergeSourceChapId === mergeTargetChapId}
                      onClick={handleMergeChapters}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-[#E91E8C] text-white disabled:opacity-40 cursor-pointer"
                    >
                      Gộp Chap
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "merge" && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border space-y-3" style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}>
                <p className="text-xs font-extrabold text-[#E91E8C] flex items-center gap-1.5">
                  <GitMerge className="w-4 h-4" /> Gộp một Bộ truyện khác cùng loại vào &ldquo;{project.title}&rdquo;
                </p>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Hệ thống tự kiểm tra an toàn kiểu: chỉ cho phép gộp <strong>Truyện Tranh ↔ Truyện Tranh</strong>,{" "}
                  <strong>Tiểu thuyết ↔ Tiểu thuyết</strong> hoặc nạp <strong>Gói Nhân Vật → Truyện Tranh</strong>.
                  Không bao giờ cho phép gộp lẫn Truyện Tranh với Tiểu thuyết chữ.
                </p>

                <select
                  value={sourceProjectId}
                  onChange={(e) => setSourceProjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs border"
                  style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                >
                  <option value="">-- Chọn bộ truyện nguồn cần gộp vào đây --</option>
                  {compatibleSourceProjects.map(({ project: sp, compat }) => (
                    <option key={sp.id} value={sp.id} disabled={!compat.allowed || linkedSource(sp)}>
                      {linkedSource(sp) ? "Đã liên kết Kho Chính —" : compat.allowed ? "✅" : "⛔ Khác loại —"} {sp.title} ({sp._count.pages} trang • {sp._count.novelChapters} chương chữ • {sp._count.characters} NV)
                    </option>
                  ))}
                </select>

                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteSourceAfterMerge}
                    onChange={(e) => setDeleteSourceAfterMerge(e.target.checked)}
                  />
                  <span>Xóa bộ truyện nguồn sau khi đã chuyển sạch toàn bộ Chap, Trang và Nhân vật</span>
                </label>

                <button
                  type="button"
                  disabled={busy || !sourceProjectId || allProjects.some(p => p.id === sourceProjectId && linkedSource(p))}
                  onClick={handleMergeProject}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] text-white hover:bg-[#d1177c] disabled:opacity-40 cursor-pointer"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitMerge className="w-3.5 h-3.5" />}
                  Gộp thành 1 Bộ duy nhất
                </button>
              </div>
            </div>
          )}

          {tab === "meta" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold block">Tên bộ truyện</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs border"
                  style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold block">Mô tả / Tóm tắt bộ truyện</label>
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs border"
                  style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
                />
              </div>

              {renderedPages.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs font-bold flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#E91E8C]" /> Chọn Ảnh Bìa từ các trang đã vẽ
                  </label>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                    {renderedPages.slice(0, 12).map((pg) => {
                      const active = selectedCover === pg.composedImageUrl;
                      return (
                        <button
                          key={pg.id}
                          type="button"
                          onClick={() => setSelectedCover(pg.composedImageUrl!)}
                          className={`relative aspect-[3/4] rounded-lg overflow-hidden border-2 cursor-pointer ${
                            active ? "border-[#E91E8C] ring-2 ring-[#E91E8C]/40" : "border-transparent"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={pg.composedImageUrl!} alt={pg.title} className="w-full h-full object-cover" />
                          {active && (
                            <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#E91E8C] text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: "var(--border-default)" }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveMeta}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] text-white hover:bg-[#d1177c] cursor-pointer"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Lưu thông tin bộ truyện
                </button>

                <div className="flex items-center gap-2">
                  {project.publishedStoryId && (
                    <Link
                      href={`/novel/${project.publishedStoryId}`}
                      prefetch={false}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border text-[#E91E8C]"
                      style={{ borderColor: "var(--border-default)" }}
                    >
                      Xem trên Kho Chính <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePublishCatalog}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    {project.publishedStoryId ? "Cập nhật lên Kho Chính" : "Đăng lên Kho Truyện Chính"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
