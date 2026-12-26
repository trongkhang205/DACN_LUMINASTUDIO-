import {afterEach,expect,it,vi} from "vitest";
import {checkTranslation} from "@/lib/translation-quality";
import {SmartFreeTranslator} from "@/lib/manga-translator/nmt-translator";
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs()});

it.each(["1","true"])("keeps NMT offline for %s",async flag=>{
  vi.stubEnv("AI_LOCAL_ONLY",flag);
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("unexpected network"));
  await expect(SmartFreeTranslator.translateTexts(["hello"],"en","vi")).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});
it("locates missing, extra and empty segments",()=>{
  expect(checkTranslation(["Hello","Bye"],["Chào"],"vi")).toEqual([1]);
  expect(checkTranslation(["Hello"],["Chào","Dư"],"vi")).toEqual([1]);
  expect(checkTranslation(["Go","Stop"],["Đi","  "],"vi")).toEqual([1]);
});
it("keeps pauses but rejects echoes, placeholder text and mixed scripts",()=>{
  expect(checkTranslation(["...","…","Hello","Leave","走吧"],["…","...","Hello","...","Đi 走吧"],"vi")).toEqual([2,3,4]);
});
it("flags lost numbers, units and negation",()=>{
  const input=["Do not open","It is 12 km","Wait 3 days","열지 마세요","行かないで","不要走"];
  expect(checkTranslation(input,["Mở","Cách 12 m","Chờ 2 ngày","Mở","Đi","Đi"],"vi")).toEqual([0,1,2,3,4,5]);
  expect(checkTranslation(input,["Đừng mở","Cách 12 km","Chờ 3 ngày","Đừng mở","Đừng đi","Đừng đi"],"vi")).toEqual([]);
});
it("does not falsely reject non-negative CJK idioms like 不过/不错/无数",()=>{
  const input=["不过他今天看起来不错。","无数剑气瞬间斩落。","别人早已离开此地。"];
  const output=["Tuy nhiên hôm nay hắn trông rất khá.","Vô số kiếm khí lập tức chém xuống.","Người khác đã sớm rời khỏi nơi này."];
  expect(checkTranslation(input,output,"vi")).toEqual([]);
});
