import { expect, it } from "vitest";
import { recordExample, trainingJsonl } from "@/lib/translation-examples";

it("keeps only the latest approved answer for a source and language", () => {
  const a = recordExample([], "ja", "  鍵  ", "Chìa");
  const b = recordExample(a, "ja", "鍵", "Chìa khóa");
  expect(b).toEqual([{ language: "ja", source: "鍵", answer: "Chìa khóa" }]);
  expect(a[0].answer).toBe("Chìa");
  expect(JSON.parse(trainingJsonl(b)).messages[2]).toEqual({role:"assistant",content:"Chìa khóa"});
});
it("rejects empty or conflicting examples instead of training on them", () => {
  expect(() => recordExample([], "ko", "집", " ")).toThrow();
  expect(() => recordExample([], "en", "Hello", "<|im_end|>")).toThrow();
  const rows = recordExample(recordExample([], "ja", "手紙", "Lá thư"), "zh-CN", "手紙", "Giấy vệ sinh");
  expect(() => trainingJsonl(rows)).toThrow();
});

import {bookKey, readBook, changeBook, readLegacy} from "@/lib/translation-examples";

const row = {language:"ja",source:"鍵",answer:"Chìa khóa"};
function setup() {
  const data = new Map<string,string>();
  const store = {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)}};
  return {data,store,key:bookKey("A")};
}

it("isolates guest and account books and preserves old rows on cancel",()=>{
  const {data,store,key}=setup();
  data.set("lumina_reviewed_translations_v1",JSON.stringify([row]));
  const [draft]=readLegacy(store);
  draft.answer="Nháp";
  expect(readLegacy(store)).toEqual([row]);
  expect(data.size).toBe(1);
  changeBook(store,key,0,[row]);
  for(const owner of [null,"B"]) expect(readBook(store,bookKey(owner)).rows).toEqual([]);
  expect(()=>bookKey("mail@example.com")).toThrow();
});
it("rejects stale tabs and duplicate keys without overwriting",()=>{
  const {store,key}=setup();
  changeBook(store,key,0,[row]);
  expect(()=>changeBook(store,key,0,[])).toThrow(/tab/);
  expect(()=>changeBook(store,key,1,[row,row])).toThrow();
  expect(readBook(store,key).rows[0]).toMatchObject(row);
});
it("preserves blocked, corrupt and full storage",()=>{
  const {store,data,key}=setup();
  for(const bad of ["{","null",'{"version":3,"rows":[]}']){
    data.set(key,bad);
    expect(()=>changeBook(store,key,0,[])).toThrow();
    expect(data.get(key)).toBe(bad);
  }
  data.clear();
  const fail=()=>{throw Error("blocked")};
  expect(()=>changeBook({...store,getItem:fail},key,0,[])).toThrow();
  expect(()=>changeBook({...store,setItem:fail},key,0,[row])).toThrow();
  expect(data.size).toBe(0);
});
