import { expect, it } from "vitest";
import { describePage, orderChapterPages } from "@/lib/studio/chapter-page-info";
import { chooseTarget } from "@/lib/studio/chapter-target";

const chapters = [
  { id:"zero", chapterNumber:0, status:"DRAFT", publishedChapterId:null },
  { id:"half", chapterNumber:1.5, status:"COMPLETED", publishedChapterId:null },
];

it("never substitutes another chapter for a missing ID",()=>{
  expect(()=>chooseTarget(chapters,"gone",0)).toThrow();
  expect(()=>chooseTarget([],"gone",1)).toThrow();
  expect(()=>chooseTarget(chapters,null,9)).toThrow();
  expect(()=>chooseTarget(chapters,null)).toThrow();
});
it("keeps fractional and zero chapter numbers",()=>{
  expect(chooseTarget(chapters,"half",1)?.chapterNumber).toBe(1.5);
  expect(chooseTarget(chapters,null,0)?.id).toBe("zero");
  expect(chooseTarget([],null,0)).toBeNull();
});
it("rejects ambiguous numbers, published or rendering chapters",()=>{
  expect(()=>chooseTarget([...chapters,{...chapters[1],id:"third"}],null,1.5)).toThrow();
  for(const change of [{publishedChapterId:"link"},{status:"PUBLISHED"},{status:"RENDERING"}]){
    expect(()=>chooseTarget([{...chapters[1],...change}],"half")).toThrow();
  }
});
it("keeps the source intact and orders by number then ID",()=>{
  const rows=[{pageNumber:30,id:"a"},{pageNumber:16,id:"c"},{pageNumber:16,id:"b"}];
  expect(orderChapterPages(rows).map(p=>p.id)).toEqual(["b","c","a"]);
  expect(rows[0].pageNumber).toBe(30);
});

it("distinguishes saved frames, flat images and pending pages",()=>{
  expect(describePage({composedImageUrl:"a",panelsJson:"[{},{}]"},0,15)).toBe("Trang 1/15 · 2 khung");
  expect(describePage({composedImageUrl:"b",panelsJson:"[]"},1,15)).toContain("Ảnh đơn");
  expect(describePage({},2,15)).toContain("Chưa có ảnh");
});
