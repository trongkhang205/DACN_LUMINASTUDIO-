"use client";

import {useEffect, useRef, useState} from "react";
import {projectDetail,projectPicker} from "@/lib/studio/project-list";
import {chapterJob,editorChapters} from "@/lib/studio/editor-chapter";
import type {MangaTranslationJobData} from "@/models/mangaStudio";
import type {ProjectSummary,StudioProjectDTO} from "./types";

type Props = {
  owner?: string;
  initialProject?: string;
  initialChapter?: string;
  close: () => void;
  open: (job:MangaTranslationJobData,index:number) => void;
};

export function EditorChapterPicker({owner,initialProject,initialChapter,close,open}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [books,setBooks]=useState<ProjectSummary[]>();
  const [bookId,setBookId]=useState(initialProject || "");
  const [book,setBook]=useState<StudioProjectDTO>();
  const [chapter,setChapter]=useState(initialChapter || "");
  const [index,setIndex]=useState(0);
  const [error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  useEffect(()=>{
    if(!owner) return;
    const ac=new AbortController();
    projectPicker(ac.signal).then(({projects})=>{
      if(ac.signal.aborted) return;
      const comics=projects.filter(p=>p._count.pages || p._count.comicChapters || p.workType?.startsWith("COMIC_"));
      setBooks(comics);
      setBookId(prev=>comics.some(p=>p.id===prev)?prev:"");
    }).catch(()=>{if(!ac.signal.aborted) setError("Không tải được danh sách truyện.");});
    return ()=>ac.abort();
  },[owner,retry]);
  useEffect(()=>{
    if(!bookId || !books?.some(p=>p.id===bookId)) return;
    const ac=new AbortController();
    projectDetail(bookId,ac.signal).then(project=>{
      if(ac.signal.aborted) return;
      if(project.userId!==owner || project.id!==bookId) throw Error();
      const groups=editorChapters(project);
      setBook(project);
      setChapter(prev=>groups.some(g=>g.id===prev)?prev:groups.length===1?groups[0].id:"");
    }).catch(()=>{if(!ac.signal.aborted) setError("Không mở được truyện. Kiểm tra kết nối và quyền truy cập.");});
    return ()=>ac.abort();
  },[bookId,books,owner]);
  const groups=book ? editorChapters(book):[];
  const pages=groups.find(c=>c.id===chapter)?.pages ?? [];
  const field="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm dark:border-slate-600 dark:bg-slate-900";
  return <dialog ref={dialog} aria-labelledby="editor-choose-title" onCancel={close}
    className="m-auto max-h-[90dvh] w-[min(94vw,490px)] overflow-auto rounded-2xl bg-white p-5 text-sm text-slate-900 shadow-xl backdrop:bg-black/60 dark:bg-[#0B0D17] dark:text-white">
    <h2 id="editor-choose-title" className="mb-4 text-lg font-bold">Chọn truyện và chương để sửa</h2>
    {!owner ? <a className="font-semibold text-pink-600 underline" href="/login?callbackUrl=/studio">Đăng nhập để mở truyện trong Kho của tôi</a> :
     error ? <p role="alert">{error} <button type="button" className="underline" onClick={()=>{setError("");setBooks(undefined);setBook(undefined);setRetry(n=>n+1);}}>Thử lại</button></p> :
     !books ? <p role="status">Đang mở kho truyện…</p> :
     !books.length ? <p>Kho chưa có truyện tranh. <a href="/create" className="underline">Mở Xưởng Tạo Mới</a></p> :
     <div className="space-y-3">
       <label className="block font-semibold">Truyện tranh
         <select className={field} value={bookId} onChange={e=>{setBookId(e.target.value);setBook(undefined);setChapter("");setIndex(0);}}>
           <option value="">Chọn truyện</option>
           {books.map(p=><option key={p.id} value={p.id}>{p.title} · {p._count.pages} trang</option>)}
         </select>
       </label>
       {bookId && !book && <p role="status">Đang tải chương…</p>}
       {book && <label className="block font-semibold">Chương truyện tranh
         <select className={field} value={chapter} onChange={e=>{setChapter(e.target.value);setIndex(0);}}>
           <option value="">Chọn chương</option>
           {groups.map(g=><option key={g.id} value={g.id}>{g.label} · {g.pages.length} trang</option>)}
         </select>
       </label>}
       {book && (!groups.length || (chapter && !pages.length)) && <p role="status">Chưa có trang đã ghép để biên tập. Hãy lưu trang ở Xưởng Tạo Mới trước.</p>}
       {pages.length>0 && <label className="block font-semibold">Trang mở đầu
         <select className={field} value={index} onChange={e=>setIndex(Number(e.target.value))}>
           {pages.map((p,i)=><option key={p.id} value={i}>Trang {p.pageNumber} · {p.title}</option>)}
         </select>
       </label>}
       <p className="text-xs opacity-80">Chỉ mở các trang đã ghép của chương đã chọn. Mỗi lần lưu chỉ cập nhật trang đang sửa.</p>
     </div>}
    <div className="mt-5 flex justify-end gap-3">
      <button type="button" className="px-3 py-2" onClick={close}>Hủy</button>
      {owner && <button type="button" className="rounded-lg bg-pink-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
        disabled={!book || !pages[index] || !!error} onClick={()=>{
          if(book && pages[index]) open(chapterJob(book,chapter),index);
        }}>Mở biên tập</button>}
    </div>
  </dialog>;
}
