import { parseStudioPagePayload } from "./page-payload";

export function orderChapterPages<T extends {id:string;pageNumber:number}>(pages:readonly T[]) {
  return [...pages].sort((a,b)=>a.pageNumber-b.pageNumber || a.id.localeCompare(b.id));
}

export function describePage(page: {composedImageUrl?: string|null; panelsJson?:string|null}, index:number, total:number) {
  const count = parseStudioPagePayload(page.panelsJson).panels.length;
  const detail = count ? `${count} khung` : "Ảnh đơn · 0 lớp sửa";
  return `Trang ${index+1}/${total} · ${page.composedImageUrl ? detail : "Chưa có ảnh"}`;
}
