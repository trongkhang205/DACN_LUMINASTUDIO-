import { expect, it } from "vitest";
import { approvedMatch } from "@/lib/translation-examples";

const rows=[
  {language:"en",source:"Café 17\nOpen",answer:"Mở quán 17"},
  {language:"ja",source:"手紙",answer:"Thư"},
  {language:"zh-CN",source:"手紙",answer:"Giấy vệ sinh"},
];
it("normalizes only NFC, outer whitespace and CRLF",()=>{
  expect(approvedMatch(rows,"en","vi","  Cafe\u0301 17\r\nOpen  ")).toBe(rows[0]);
  for(const changed of ["Café 18\nOpen","Café 17\nNot open","café 17\nOpen","Cafe 17\nOpen","Café 17\nOpen!"])
    expect(approvedMatch(rows,"en","vi",changed)).toBeUndefined();
});
it("requires an explicit pair even for identical scripts",()=>{
  expect(approvedMatch(rows,"ja","vi","手紙")).toBe(rows[1]);
  expect(approvedMatch(rows,"zh-CN","vi","手紙")).toBe(rows[2]);
  expect(approvedMatch(rows,"auto","vi","手紙")).toBeUndefined();
  expect(approvedMatch(rows,"ja","en","手紙")).toBeUndefined();
});
it("invalidates selection after source changes or deletion",()=>{
  expect(approvedMatch(rows,"ja","vi","手紙です")).toBeUndefined();
  expect(approvedMatch(rows.slice(2),"ja","vi","手紙")).toBeUndefined();
});
