import { it, expect, vi } from "vitest";
import { assembleBeatSheet } from "@/lib/studio/chapter-beat-planner";
import { emptyCheckpoint } from "@/lib/studio/chapter-execution";
import { scriptPage, type Production } from "@/lib/studio/chapter-production";
import { castVersion } from "@/lib/studio/story-review";

const generate=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/studio/chapter-ai",()=>({chapterJson:generate}));
it("keeps a failed repair editable without retrying or silently assigning another speaker",async()=>{
  const source="An không mở cửa.";
  const sheet=assembleBeatSheet("cinematic",4,source,["An"],{});
  sheet.review={source,mode:"fixed",hasSource:true,expand:false,omitted:[],locks:"",hooks:"",
    revision:"a".repeat(64),castVersion:castVersion([])};
  const panel={prompt:"A woman at a locked door",dialogue:"Đứng lại!",speaker:"Người lạ",shot:"wide",characters:["An"]};
  generate.mockResolvedValueOnce({summary:"Đóng cửa",panels:[panel]}).mockResolvedValueOnce(panel);
  const script=await scriptPage({beatSheet:sheet,formatPreset:"cinematic",localOnly:true} as Production,
    emptyCheckpoint(),1,()=>{});
  expect(generate).toHaveBeenCalledTimes(2);
  expect(script.panels[0]).toMatchObject({dialogue:"Đứng lại!",speakerChoices:["An"],needsCorrection:true});
  expect(script.panels[0].speaker).toBeUndefined();
});
