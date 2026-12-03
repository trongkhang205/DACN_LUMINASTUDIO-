"use client";

import { useEffect, useState } from "react";
import { BookMarked, Plus, Trash2, X, Loader2 } from "lucide-react";
import { toast } from "sonner";

export interface GlossaryItem {
  id: string;
  storyId: string;
  sourceTerm: string;
  targetTerm: string;
  pronounRule?: string | null;
}

interface StudioGlossaryModalProps {
  storyId?: string;
  isOpen: boolean;
  onClose: () => void;
}

export function StudioGlossaryModal({
  storyId,
  isOpen,
  onClose,
}: StudioGlossaryModalProps) {
  const [items, setItems] = useState<GlossaryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sourceTerm, setSourceTerm] = useState("");
  const [targetTerm, setTargetTerm] = useState("");
  const [pronounRule, setPronounRule] = useState("");

  useEffect(() => {
    if (!isOpen || !storyId) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/manga/glossary?storyId=${encodeURIComponent(storyId)}`);
        const data = r.ok ? await r.json() : null;
        if (active && data?.glossary) setItems(data.glossary);
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [isOpen, storyId]);

  if (!isOpen) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storyId) {
      toast.error("Chưa gắn chương truyện cụ thể để lưu Từ điển.");
      return;
    }
    if (!sourceTerm.trim() || !targetTerm.trim()) {
      toast.error("Vui lòng nhập cả thuật ngữ gốc và bản dịch.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/manga/glossary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storyId,
          sourceTerm: sourceTerm.trim(),
          targetTerm: targetTerm.trim(),
          pronounRule: pronounRule.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.message || "Không thể lưu thuật ngữ");
        return;
      }
      setItems((prev) => [data.item, ...prev]);
      setSourceTerm("");
      setTargetTerm("");
      setPronounRule("");
      toast.success("Đã thêm vào Từ điển truyện!");
    } catch {
      toast.error("Lỗi kết nối khi lưu từ điển");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/manga/glossary?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
        toast.success("Đã xóa thuật ngữ");
      }
    } catch {
      toast.error("Lỗi xóa thuật ngữ");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[3000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Từ điển thuật ngữ truyện"
    >
      <div className="w-full max-w-xl rounded-3xl bg-white border border-pink-200 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 bg-[#E91E8C] text-white">
          <div className="flex items-center gap-2">
            <BookMarked size={18} />
            <h2 className="text-sm font-black uppercase tracking-wider">
              Từ điển Thuật ngữ &amp; Xưng hô (Series Glossary)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-full hover:bg-white/20 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleAdd} className="p-5 bg-[#FDF2F8] border-b border-pink-100 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={sourceTerm}
              onChange={(e) => setSourceTerm(e.target.value)}
              placeholder="Tên gốc (VD: Lin Feng, リン)"
              className="px-3 py-2 rounded-xl border border-pink-200 bg-white text-xs text-[#1A0A14] focus:outline-none focus:border-[#E91E8C]"
            />
            <input
              type="text"
              value={targetTerm}
              onChange={(e) => setTargetTerm(e.target.value)}
              placeholder="Tên tiếng Việt (VD: Lâm Phong)"
              className="px-3 py-2 rounded-xl border border-pink-200 bg-white text-xs text-[#1A0A14] focus:outline-none focus:border-[#E91E8C]"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={pronounRule}
              onChange={(e) => setPronounRule(e.target.value)}
              placeholder="Quy tắc xưng hô (tùy chọn, VD: huynh/đệ, ta/ngươi)"
              className="flex-1 px-3 py-2 rounded-xl border border-pink-200 bg-white text-xs text-[#1A0A14] focus:outline-none focus:border-[#E91E8C]"
            />
            <button
              type="submit"
              disabled={saving || !storyId}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E91E8C] text-white text-xs font-bold hover:bg-[#C01278] disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Thêm
            </button>
          </div>
          {!storyId && (
            <p className="text-[11px] text-amber-700 font-medium">
              Mở Studio từ một chương truyện cụ thể để lưu Từ điển dùng chung cho cả bộ truyện.
            </p>
          )}
        </form>

        <div className="flex-1 overflow-y-auto p-5 space-y-2">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#9D5E7B]">
              <Loader2 size={16} className="animate-spin" /> Đang tải từ điển...
            </div>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#9D5E7B]">
              Chưa có thuật ngữ nào. Thêm tên nhân vật hoặc chiêu thức để AI dịch đồng nhất xuyên suốt các trang.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#FFF5F9] border border-pink-100"
              >
                <div className="text-xs">
                  <span className="font-bold text-[#9D5E7B]">{item.sourceTerm}</span>
                  <span className="mx-2 text-pink-400">→</span>
                  <span className="font-black text-[#1A0A14]">{item.targetTerm}</span>
                  {item.pronounRule && (
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-white border border-pink-200 text-[10px] text-[#E91E8C] font-bold">
                      {item.pronounRule}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  aria-label={`Xóa ${item.sourceTerm}`}
                  className="p-1.5 rounded-lg text-[#9D5E7B] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
