// Run the real editor in an isolated Chromium context. All HTTP requests are intercepted.
import {build} from "esbuild";
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import sharp from "sharp";
import fs from "node:fs";

const bundle=await build({
  stdin:{contents:`
    import {createRoot} from "react-dom/client";
    import {MangaStudioView} from "./src/views/MangaStudioView";
    createRoot(document.querySelector("#root")).render(<MangaStudioView embedded/>);`,
    loader:"tsx",resolveDir:process.cwd()},
  bundle:true,platform:"browser",write:false,jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"isolated-ui",setup(b){
    b.onResolve({filter:/^(next\/navigation|next-auth\/react|next\/image)$/},a=>({path:a.path,namespace:"qa"}));
    b.onLoad({filter:/.*/,namespace:"qa"},()=>({resolveDir:process.cwd(),loader:"tsx",contents:`
      export const useSession=()=>({data:{user:{id:"owner"}},status:"authenticated"});
      export const useRouter=()=>({replace:path=>history.replaceState({},"",path)});
      export default function Image({unoptimized,...props}){return <img {...props}/>}`}));
  }}]
});
const png=await sharp({create:{width:420,height:540,channels:3,background:"white"}}).png().toBuffer();
const pageData=(id,chapterId,pageNumber)=>({
  id,projectId:"book",chapterId,pageNumber,title:id,updatedAt:"2026-01-01T00:00:00.000Z",
  composedImageUrl:"/final.png",panelsJson:JSON.stringify({rawComposedUrl:"/raw.png",panels:[],canvasBubbles:[{
    id:"dialogue",translatedText:"An",originalText:"An",x:14,y:20,width:55,height:30,fontSize:15,readingOrder:1
  }]})
});
const project={id:"book",userId:"owner",title:"Test Comic",workType:"COMIC_ADAPTATION",
  _count:{pages:3,comicChapters:3},comicChapters:["a","b","c"].map((id,i)=>({id,title:id,chapterNumber:i+1})),
  pages:[pageData("one","a",1),pageData("two","b",2),pageData("three","b",3)]};
const browser=await puppeteer.launch({headless:true,args:["--disable-gpu"]});
try{
  const p=await browser.newPage();
  const errors=[],writes=[];
  let rejectSave="offline";
  let scans=0;
  p.setDefaultTimeout(6000);
  p.on("pageerror",e=>{errors.push(e.message); console.error(e.message);});
  await p.setRequestInterception(true);
  p.on("request",r=>{
    const url=new URL(r.url());
    if(url.origin!=="http://qa.invalid")return r.abort();
    const json=body=>r.respond({contentType:"application/json",body:JSON.stringify(body)});
    if(url.pathname==="/studio")return r.respond({contentType:"text/html",body:'<meta charset="utf-8"><div id="root"></div>'});
    if(url.pathname.endsWith(".png"))return r.respond({contentType:"image/png",body:png});
    if(url.pathname==="/api/studio/projects")return json({projects:[project],pagination:{totalPages:1}});
    if(url.pathname==="/api/studio/projects/book")return json({project});
    if(url.pathname==="/api/studio/translate-bubbles"){
      scans++;
      if(scans===1) return; // pending until the editor cancels
      return json({success:true,status:"COMPLETE",translations:[{id:"dialogue",translatedText:"Ticket"}]});
    }
    if(url.pathname==="/api/studio/pages" && r.method()==="PATCH"){
      writes.push(JSON.parse(r.postData()));
      if(rejectSave==="offline") return r.abort("internetdisconnected");
      if(rejectSave==="conflict") return r.respond({status:409,contentType:"application/json",body:'{"success":false}'});
      return json({success:true,projectId:"book",page:project.pages[2],composedImageUrl:"/saved.png"});
    }
    return r.abort();
  });
  await p.goto("http://qa.invalid/studio?editProject=book");
  if(process.argv.includes("--built-css")){
    const html=fs.readFileSync(".next/server/app/studio.html","utf8");
    const styles=[...html.matchAll(/href="\/_next\/(static\/css\/[\w.-]+\.css)/g)];
    assert.ok(styles.length);
    for(const [,file] of styles) await p.addStyleTag({path:".next/"+file});
  }
  await p.addScriptTag({content:bundle.outputFiles[0].text});
  const select="dialog[open] select";
  const choose=async(i,v)=>{await p.waitForFunction((s,n)=>!!document.querySelectorAll(s)[n],{},select,i);await (await p.$$(select))[i].select(v);};
  const open='dialog[open] button:last-child';
  const checkFit=async selector=>{
    if(!process.argv.includes("--built-css")) return;
    for(const [width,height] of [[390,844],[768,1024],[1440,900]]){
      await p.setViewport({width,height});
      const box=await p.$eval(selector,el=>{
        const {left,right,top,bottom}=el.getBoundingClientRect();
        return {left,right,top,bottom,overflow:document.documentElement.scrollWidth-innerWidth};
      });
      assert.ok(box.left>=0 && box.right<=width && box.top>=0 && box.bottom<=height && box.right>box.left && box.overflow<=0,JSON.stringify({selector,width,box}));
    }
  };
  await choose(1,"c");
  assert.equal(await p.$eval(open,b=>b.disabled),true);
  await choose(1,"b");
  await choose(2,"1");
  await checkFit(open);
  await p.click(open);
  await p.waitForFunction(()=>document.body.innerText.includes("Trang 3"));
  await checkFit('[data-testid="canvas-save"]');
  assert.ok(!(await p.evaluate(()=>document.body.innerText)).includes("Chương 1 · a"));
  const translate='[data-testid="studio-translate-page"]';
  const stop='[data-testid="studio-stop-page"]';
  await p.click(translate);
  await p.waitForSelector(stop,{timeout:1500});
  await p.click(stop);
  await p.waitForSelector(stop,{hidden:true});
  assert.equal(await p.$eval('textarea[rows="3"]',e=>e.value),"An");
  await p.click(translate);
  await p.waitForFunction(()=>document.querySelector('textarea[rows="3"]').value==="Ticket");
  assert.equal(scans,2);
  await p.type('textarea[rows="3"]',"x");
  await p.waitForFunction(()=>document.body.innerText.includes("Chưa lưu vào Kho"));
  await p.click('[data-testid="canvas-save"]');
  const confirm='dialog[open] [data-testid="confirm-canvas-save"]';
  await p.waitForSelector(confirm);
  assert.equal(writes.length,0);
  assert.ok((await p.$eval("dialog[open]",d=>d.innerText)).includes("Chương 2 · b"));
  await p.click(confirm);
  await p.waitForFunction(()=>!document.querySelector('dialog[open]') && document.body.innerText.includes("Chưa lưu vào Kho"));
  assert.equal(writes.length,1);
  rejectSave="conflict";
  await p.click('[data-testid="canvas-save"]');
  await p.waitForSelector(confirm);
  await p.click(confirm);
  await p.waitForFunction(()=>!document.querySelector('dialog[open]') && document.body.innerText.includes("Chưa lưu vào Kho"));
  assert.equal(writes.length,2);
  rejectSave="";
  await p.click('[data-testid="canvas-save"]');
  await p.waitForSelector(confirm);
  await p.click(confirm);
  await p.waitForFunction(()=>document.body.innerText.includes("Đã lưu!"));
  assert.equal(writes.length,3);
  assert.deepEqual(writes[0].bubbles,writes[1].bubbles);
  assert.deepEqual(writes[0].bubbles,writes[2].bubbles);
  const {projectId,chapterId,pageId,expectedUpdatedAt}=writes[0];
  assert.deepEqual([projectId,chapterId,pageId,expectedUpdatedAt],["book","b","three",project.pages[2].updatedAt]);
  project.pages[2].updatedAt="2026-01-02T00:00:00.000Z";
  await p.click('[data-testid="canvas-save"]');
  await p.waitForSelector(confirm);
  assert.equal(await p.$eval(confirm,button=>button.disabled),true);
  await p.keyboard.press("Escape");
  await p.waitForSelector('dialog[open]',{hidden:true});
  await p.evaluate(()=>[...document.querySelectorAll("button")].find(b=>b.innerText.includes("Chọn truyện & chương")).click());
  await choose(1,"a");
  await p.click(open);
  await p.waitForFunction(()=>document.body.innerText.includes("Chương 1 · a"));
  assert.equal(writes.length,3);
  assert.deepEqual(errors,[]);
  console.log("PASS · chapter picker, empty chapter, page selection, preview, offline, 409, retry, version conflict and switch");
} finally {await browser.close();}

