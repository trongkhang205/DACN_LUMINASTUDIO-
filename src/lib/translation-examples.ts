export type TranslationExample = { language: string; source: string; answer: string };

export function recordExample(rows: TranslationExample[], language: string, input: string, correction: string) {
  const source = input.trim().normalize("NFC");
  const answer = correction.trim().normalize("NFC");
  if (!["ja", "ko", "en", "zh-CN"].includes(language) || !source || !answer || source === answer ||
      source.length > 500 || answer.length > 500 || /<\|/.test(source + answer)) {
    throw new Error("Hãy chọn câu ngắn và nhập bản tiếng Việt khác bản gốc, tối đa 500 ký tự mỗi bên.");
  }
  return [{language, source, answer}, ...rows.filter(r => r.language !== language || r.source !== source)];
}

export function trainingJsonl(rows: TranslationExample[]) {
  const examples = new Map<string, string>();
  for (const row of rows) {
    const {source, answer} = recordExample([], row.language, row.source, row.answer)[0];
    if (examples.has(source) && examples.get(source) !== answer) {
      throw new Error("Có hai đáp án cho cùng câu gốc. Hãy xóa một mẫu hoặc thêm ngữ cảnh trước khi xuất.");
    }
    examples.set(source, answer);
  }
  return Array.from(examples, ([source, answer]) => JSON.stringify({
    task: "translate",
    messages: [
      {role: "system", content: "Dịch sang tiếng Việt. Giữ nguyên nghĩa, quan hệ nhân vật và phủ định. Chỉ trả bản dịch."},
      {role: "user", content: source},
      {role: "assistant", content: answer},
    ],
  })).join("\n") + "\n";
}

type Store = Pick<Storage, "getItem" | "setItem">;
export type Book = {version:2; revision:number; rows:(TranslationExample & {updatedAt:number})[]};
export const normalizeSource = (s:string) => s.replace(/\r\n/g,"\n").trim().normalize("NFC");

export function bookKey(owner:string|null) {
  if (owner !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(owner)) throw Error("Không xác định được tài khoản.");
  return "lumina_reviewed_translations_v2:" + (owner === null ? "guest" : "user:"+owner);
}

function validateRows(rows:unknown):TranslationExample[] {
  if (!Array.isArray(rows)) throw Error("Sai định dạng sổ.");
  const keys = new Set<string>();
  return rows.map(r=>{
    const item=recordExample([],r.language,normalizeSource(r.source),r.answer)[0];
    const key=item.language+":"+item.source;
    if(keys.has(key)) throw Error("Mẫu trùng trong sổ.");
    keys.add(key);
    return item;
  });
}

export function readLegacy(store:Pick<Store,"getItem">) {
  return validateRows(JSON.parse(store.getItem("lumina_reviewed_translations_v1") ?? "[]"));
}

export function readBook(store:Pick<Store,"getItem">,key:string):Book {
  const raw=store.getItem(key);
  if(raw===null) return {version:2,revision:0,rows:[]};
  const data=JSON.parse(raw);
  if(data?.version!==2 || !Number.isSafeInteger(data.revision) || data.revision<1) throw Error("Sai phiên bản sổ.");
  const rows=validateRows(data.rows).map((r,i)=>{
    const {updatedAt}=data.rows[i];
    if(!Number.isSafeInteger(updatedAt) || updatedAt<1) throw Error("Sai thời điểm lưu.");
    return {...r,updatedAt};
  });
  return {version:2,revision:data.revision,rows};
}

// Caller holds the origin-wide Web Lock through the read, compare and write.
export function changeBook(store:Store,key:string,revision:number,items:TranslationExample[]):Book {
  const current=readBook(store,key);
  if(current.revision!==revision) throw Error("Sổ đã đổi ở tab khác. Đóng sổ và mở lại trước khi sửa.");
  const previous=new Map(current.rows.map(r=>[r.language+":"+r.source,r]));
  const rows=validateRows(items).map(r=>{
    const old=previous.get(r.language+":"+r.source);
    return old?.answer===r.answer ? old : {...r,updatedAt:Date.now()};
  });
  const next:Book={version:2,revision:revision+1,rows};
  store.setItem(key,JSON.stringify(next));
  return next;
}

export function approvedMatch(rows:readonly TranslationExample[],language:string,target:string,source:string) {
  if(target!=="vi" || !["ja","ko","zh-CN","en"].includes(language)) return;
  const clean=normalizeSource(source);
  return rows.find(r=>r.language===language && r.source===clean);
}
