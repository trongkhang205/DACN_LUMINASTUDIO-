"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  bookKey, changeBook, normalizeSource, readBook, readLegacy, recordExample,
  type Book, type TranslationExample as Row,
} from "@/lib/translation-examples";

type Props = {
  book:Book|null; setBook:(book:Book|null)=>void;
  scope:string; language:string; source:string; target:string; translation:string;
};

export function PersonalMemory({book,setBook,scope,language,source,target,translation}:Props) {
  const [limit,setLimit]=useState(20);
  const [undo,setUndo]=useState<Row[]|null>(null);
  const [draft,setDraft]=useState<Row|null>(null);
  const [legacy,setLegacy]=useState<Row[]|null>(null);
  const [selected,setSelected]=useState<number[]>([]);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const guard=useRef<AbortController|null>(null);
  const rows=book?.rows ?? [];
  const clean=normalizeSource(source);
  const eligible=target==="vi" && clean && clean.length<=500 && ["ja","en","zh-CN","ko"].includes(language);

  const close=useCallback(()=>{
    guard.current?.abort();
    setLimit(20);
    setBook(null);
    setDraft(null);
    setLegacy(null);
    setSelected([]);
    setUndo(null);
    setBusy(false);
    setNotice("");
  },[setBook]);

  useEffect(()=>{
    const changed=(e:StorageEvent)=>{
      if(e.key!==scope && e.key!==null) return;
      close();
      setNotice("Sổ đã đổi ở tab khác. Hãy mở lại để xem bản mới.");
    };
    window.addEventListener("storage",changed);
    return ()=>{
      guard.current?.abort();
      window.removeEventListener("storage",changed);
    };
  },[scope,close]);

  function open() {
    try {
      setBook(readBook(localStorage,scope));
      setNotice("");
    } catch { setNotice("Không đọc được sổ. Kiểm tra quyền lưu trữ hoặc dữ liệu bị hỏng. Dữ liệu vẫn được giữ nguyên."); }
  }

  async function save(next:()=>Row[],isUndo=false) {
    if(!book || busy) return;
    if(!navigator.locks) {
      setNotice("Trình duyệt thiếu khóa ghi an toàn. Sổ chỉ cho phép đọc.");
      return;
    }
    const controller=new AbortController();
    guard.current=controller;
    setBusy(true);
    try {
      await navigator.locks.request(scope,{signal:controller.signal},()=>{
        if(controller.signal.aborted) return;
        const result=changeBook(localStorage,scope,book.revision,next());
        setBook(result);
        setUndo(isUndo?null:rows);
        setDraft(null);
        setLegacy(null);
        setSelected([]);
        setNotice(isUndo?"Đã hoàn tác.":"Đã cập nhật trên trình duyệt.");
      });
    } catch(error) {
      if(!controller.signal.aborted) setNotice(error instanceof Error && !(error instanceof DOMException) && !(error instanceof SyntaxError)
        ? error.message : "Không lưu được. Kiểm tra dung lượng và quyền lưu trữ.");
    } finally { if(!controller.signal.aborted) setBusy(false); }
  }

  return <section data-testid="personal-memory" className="border-t p-4 text-sm space-y-2 break-words">
    <p className="font-semibold">Sổ dịch cá nhân</p>
    <p>Chỉ lưu trong hồ sơ trình duyệt này. Người dùng chung máy có thể đọc dữ liệu. Mẫu không tự gửi đi huấn luyện.</p>
    <button type="button" className="underline py-2" onClick={book?close:open}>
      {book?"Đóng sổ":scope===bookKey(null)?"Dùng sổ khách trên thiết bị":"Mở sổ của tôi"}
    </button>
    <p role="status">{notice}</p>
    {book && <fieldset disabled={busy} className="min-w-0 space-y-2 [&_button]:underline [&_button]:p-2">
      <legend>{rows.length} mẫu đã duyệt</legend>
      {!eligible && <p>Chọn tiếng Anh, Trung giản thể, Nhật hoặc Hàn làm nguồn và tiếng Việt làm đích. Nhập câu tối đa 500 ký tự để lưu hoặc xem gợi ý.</p>}
      {draft ? <>
        <p className="whitespace-pre-wrap">{draft.language} → vi · {draft.source}</p>
        <textarea aria-label="Bản tiếng Việt đã kiểm tra" rows={3} className="w-full rounded border p-2"
          value={draft.answer} onChange={e=>setDraft({...draft,answer:e.target.value})} />
        <button type="button" onClick={()=>save(()=>recordExample(rows,draft.language,draft.source,draft.answer))}>Xác nhận lưu mẫu</button>
        <button type="button" onClick={()=>setDraft(null)}>Hủy</button>
      </> : legacy ? <>
        <p>Sổ cũ có thể thuộc người khác. Chỉ chọn mẫu của bạn. Mẫu trùng sẽ thay thế bản hiện tại. Sổ cũ vẫn giữ nguyên.</p>
        {!legacy.length && <p>Không có mẫu cũ.</p>}
        <div className="max-h-60 overflow-auto">
          {legacy.map((r,i)=><label className="block py-2" key={i}>
            <input type="checkbox" checked={selected.includes(i)} onChange={e=>setSelected(e.target.checked?[...selected,i]:selected.filter(v=>v!==i))}/>
            {" "}{r.language} · {r.source} → {r.answer}
          </label>)}
        </div>
        <button type="button" disabled={!selected.length} onClick={()=>save(()=>{
          const merged=new Map<string,Row>();
          for(const r of [...rows,...selected.map(i=>legacy[i])]) merged.set(r.language+":"+r.source,r);
          return [...merged.values()];
        })}>Xác nhận nhập</button>
        <button type="button" onClick={()=>{setLegacy(null);setSelected([])}}>Hủy</button>
      </> : <>
        {eligible && <button type="button" onClick={()=>setDraft(rows.find(r=>r.language===language && r.source===clean) ??
          {source:clean,language,answer:translation})}>Sửa và lưu câu này</button>}
        <button type="button" onClick={()=>{
          try { setLegacy(readLegacy(localStorage)); }
          catch { setNotice("Không đọc được sổ cũ. Dữ liệu vẫn được giữ nguyên."); }
        }}>Chọn mẫu từ sổ cũ</button>
        {undo && <button type="button" onClick={()=>save(()=>undo,true)}>Hoàn tác</button>}
        <ul className="max-h-60 overflow-auto">
          {rows.slice(0,limit).map(r=><li key={r.language+":"+r.source} className="border-t py-2">
            <p>{r.language} · {r.source}</p><p>{r.answer}</p>
            <button type="button" onClick={()=>setDraft(r)}>Sửa</button>
            <button type="button" onClick={()=>save(()=>rows.filter(item=>item!==r))}>Xóa mẫu</button>
          </li>)}
        </ul>
        {rows.length>limit && <button type="button" onClick={()=>setLimit(limit+20)}>Xem thêm mẫu</button>}
      </>}
    </fieldset>}
  </section>;
}
