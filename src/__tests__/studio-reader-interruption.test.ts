import {it,expect,vi} from "vitest";
import {scanReaderPages} from "@/lib/reader-manga-session";

const input={storyId:"book",chapterId:"chapter",pages:[{pageIdx:2,imageUrl:"/original.jpg"}],targetLang:"vi",prevContext:"context",textStyle:{}};

it("reports rate limiting instead of treating it as a page to immediately retry",async()=>{
  const scan=await scanReaderPages(input,new AbortController().signal,async()=>new Response(null,{status:429}));
  expect(scan?.[2]).toMatchObject({status:"FAILED",interruption:"limited",url:null});
});

it("reports a deadline and preserves the chapter context",async()=>{
  const clock=new AbortController();
  const timer=vi.spyOn(AbortSignal,"timeout").mockReturnValue(clock.signal);
  try{
    const result=await scanReaderPages(input,new AbortController().signal,async(_,opts)=>{
      clock.abort(new DOMException("deadline","TimeoutError"));
      opts?.signal?.throwIfAborted();
      return Response.json({results:[]});
    });
    expect(result?.[2]).toMatchObject({interruption:"timeout",url:null,context:"context"});
    expect(timer).toHaveBeenCalledWith(110_000);
  }finally{timer.mockRestore();}
});
