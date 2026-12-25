"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { recordExample, trainingJsonl, type TranslationExample } from "@/lib/translation-examples";

const KEY = "lumina_reviewed_translations_v1";

function readExamples(): TranslationExample[] {
  const data = JSON.parse(localStorage.getItem(KEY) || "[]");
  if (!Array.isArray(data) || !data.every(r => r && typeof r.language === "string" &&
    typeof r.source === "string" && typeof r.answer === "string")) throw new Error("Dữ liệu mẫu không hợp lệ.");
  return data;
}

export function TranslationExamples({source, language, translation}: {
  source: string; language: string; translation: string;
}) {
  const [rows, setRows] = useState<TranslationExample[]>([]);
  const [draft, setDraft] = useState<TranslationExample | null>(null);
  useEffect(() => {
    const reload = () => {
      try { setRows(readExamples()); } catch { toast.error("Không đọc được mẫu đã lưu trên trình duyệt."); }
    };
    reload();
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, []);

  function update(sample: TranslationExample, remove = false) {
    try {
      const current = readExamples();
      const next = remove
        ? current.filter(r => r.language !== sample.language || r.source !== sample.source)
        : recordExample(current, sample.language, sample.source, sample.answer);
      localStorage.setItem(KEY, JSON.stringify(next));
      setRows(next);
      setDraft(null);
      toast.success(remove ? "Đã xóa mẫu." : "Đã lưu mẫu trên trình duyệt. Model chưa được huấn luyện lại.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không lưu được mẫu.");
    }
  }

  function download() {
    try {
      const url = URL.createObjectURL(new Blob([trainingJsonl(rows)], {type:"application/x-ndjson"}));
      const link = document.createElement("a");
      link.href = url;
      link.download = "lumina-reviewed.jsonl";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Không xuất được mẫu."); }
  }

  const available = source && translation && ["ja","ko","en","zh-CN"].includes(language);
  if (!available && !rows.length && !draft) return null;
  return (
    <details className="border-t px-4 py-3 text-sm" style={{borderColor:"var(--border-default)"}}>
      <summary className="cursor-pointer font-semibold">Mẫu dịch cho AI ({rows.length})</summary>
      <p className="my-2 text-xs">Chỉ lưu khi bạn xác nhận. Người dùng chung trình duyệt có thể xem mẫu. Xuất tệp để huấn luyện sau.</p>
      {available && !draft && <button type="button" className="underline" onClick={() =>
        setDraft(rows.find(r => r.source === source && r.language === language) || {source, language, answer:translation})
      }>Sửa và lưu câu này</button>}
      {draft && <div className="space-y-2">
        <p className="break-words whitespace-pre-wrap">{draft.source}</p>
        <textarea aria-label="Bản tiếng Việt đã kiểm tra" className="w-full rounded border p-2" rows={3}
          value={draft.answer} onChange={e => setDraft({...draft, answer:e.target.value})} />
        <button type="button" onClick={() => update(draft)} className="mr-4 rounded bg-[#E91E8C] px-3 py-2 font-semibold text-white">Xác nhận lưu mẫu</button>
        <button type="button" onClick={() => setDraft(null)}>Hủy</button>
      </div>}
      {rows.length > 0 && <>
        <button type="button" className="block py-2 font-semibold underline" onClick={download}>Xuất tệp JSONL</button>
        <ul className="max-h-60 overflow-auto">
          {rows.map(r => <li key={r.language + ":" + r.source} className="break-words border-t py-2">
            <p>{r.language} · {r.source}</p><p>{r.answer}</p>
            <button type="button" disabled={!!draft} className="mr-4 underline" onClick={() => setDraft(r)}>Sửa</button>
            <button type="button" disabled={!!draft} className="underline" onClick={() => update(r,true)}>Xóa mẫu</button>
          </li>)}
        </ul>
      </>}
    </details>
  );
}
