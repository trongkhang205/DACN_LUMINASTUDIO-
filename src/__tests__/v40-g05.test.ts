import {describe,it,expect} from "vitest";
import type { TextBubble } from "@/models/mangaStudio";
import { layoutDialogue, checkCanvas } from "@/lib/studio/canvas-quality";
import {createHistoryState,pushHistorySnapshot,undoHistorySnapshot,redoHistorySnapshot} from "@/hooks/useCanvasHistory";

const bubble:TextBubble={id:"a",readingOrder:1,x:5,y:5,width:35,height:20,
  originalText:"",translatedText:"Nguyễn ơi, đừng kéo cần!",speakerSide:"right",tail:"bottom-right"};
const measure=(s:string,size:number)=>Array.from(s).length*size;

describe("G05 Canvas",()=>{
  it("keeps Vietnamese combining marks and vertical Japanese clusters intact",()=>{
    for(const text of ["Nguyễn".normalize("NFD"),"駅で待って！🌧️"]){
      const result=layoutDialogue(text,36,50,16,9,measure,text.startsWith("駅"));
      expect(result.lines.join("")).toBe(text);
      expect(result.lines.some(l=>/^\p{Mark}/u.test(l))).toBe(false);
      expect(result.size).toBeGreaterThanOrEqual(9);
    }
  });
  it("flags overflow instead of discarding a long word or tiny caption",()=>{
    const text="tiếng".repeat(80);
    const fit=layoutDialogue(text,18,12,10,20,measure,false);
    expect(fit.overflow).toBe(true);
    expect(fit.lines.join("")).toBe(text);
    expect(checkCanvas([],[])).toEqual([]);
  });
  it("checks faces, tails, left edge, duplicate order, lost accents and two speakers",()=>{
    const issues=checkCanvas([bubble,{...bubble,id:"b",x:-1,tail:"top-left",speaker:"Minh",
      originalText:"Nguyễn",translatedText:"Nguyen"}],[{x:10,y:10,width:8,height:8}]);
    expect(issues.map(i=>i.code)).toEqual(expect.arrayContaining(["face","tail","edge","order","accent"]));
  });
  it("keeps original percentage coordinates through resize, drag, undo/redo and reload",()=>{
    let history=createHistoryState([bubble]);
    history=pushHistorySnapshot(history,[{...bubble,width:45}]);
    history=pushHistorySnapshot(history,[{...bubble,width:45,x:39}]);
    expect(undoHistorySnapshot(history).present[0].x).toBe(5);
    expect(JSON.parse(JSON.stringify(redoHistorySnapshot(undoHistorySnapshot(history)).present))).toEqual(history.present);
  });
});
