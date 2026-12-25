// Local production acceptance. Uses a separate unprivileged Studio author, never edits existing projects.
import puppeteer from "puppeteer";
import { PrismaClient } from "@prisma/client";
import { randomBytes, createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import sharp from "sharp";
import {verifyPanelPrompt} from "./verify-panel-prompt.mjs";

const base = process.argv[4];
assert.equal(process.argv[3],"--base-url");
assert.equal(base,"http://127.0.0.1:3098");
const qaId=process.env.V39_QA_ID;
assert.match(qaId ?? "",/^\d{8}_\d{6}_[a-f0-9]{10}$/);
const token=process.env.V39_QA_TOKEN;
assert.match(token ?? "",/^[a-f0-9]{24}$/);
assert.equal(await fetch(base+"/qa.txt").then(r=>r.text()),token);
const db = new PrismaClient();
const mode = process.argv[2];
const dir = resolve(".superpowers/sdd/v38",qaId);
mkdirSync(dir,{recursive:true});
const statePath = dir+"/demo.json";
assert(["produce","zombie","active","mobile","verify","legacy"].includes(mode),"Expected a QA mode");
if(mode!=="produce") assert(existsSync(statePath),"Run produce first");
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath,"utf8")) :
  {username:"LuminaV38_"+randomBytes(5).toString("hex"),chapters:[],jobs:[]};
const save=()=>writeFileSync(statePath,JSON.stringify(state,null,2));
assert(/^LuminaV38_[0-9a-f]{10}$/.test(state.username));
const passwordPath=resolve(tmpdir(), state.username+".v38-qa");
const protectedIds=["348ce9d3-e705-4555-ae68-16de7b09b625","77913623-5454-4f11-a7e6-a581d3ba68a6"];
const title="Ngọn Đèn Sau Bão · Webtoon V38";
const ideas=[
  "Sau cơn bão, người giữ hải đăng An, một phụ nữ trưởng thành mặc áo mưa vàng, phát hiện tín hiệu đèn xanh ngoài khơi. Chiếc la bàn đồng dẫn cô đến cầu tàu đổ nát. Một con thuyền trống trở về với lá thư của cha. Bất ngờ ánh đèn trên đảo tắt ngấm.",
  "An mặc áo mưa vàng mở lá thư trên cầu cảng. Cha đã để lại bản đồ mạch điện dưới tháp. Cô băng qua đường hầm, nối dây đồng rồi thắp lại ngọn hải đăng. Trên biển, đoàn thuyền đánh cá trở về bình an lúc bình minh."
];

let browser,page;
let errors=[];
async function demos(){
  const summaries=[];
  for(const [i,id] of protectedIds.entries()){
    const p=await db.studioProject.findUniqueOrThrow({where:{id},include:{
      pages:{orderBy:{id:"asc"}},characters:{orderBy:{id:"asc"}},comicChapters:{orderBy:{id:"asc"}}
    }});
    assert.deepEqual([p.comicChapters.length,p.pages.length,p.characters.length],i?[1,4,1]:[1,3,4]);
    const {views,likesCount,...content}=p;
    summaries.push([id,createHash("sha256").update(JSON.stringify(content)).digest("hex")]);
  }
  if(state.before)assert.deepEqual(summaries,state.before);
  else {state.before=summaries;save();}
  console.log("DEMO",summaries);
}
const shot=async name=>page.screenshot({path:dir+"/qa_v38_"+name+".png"});
async function api(path,data,method=data?"POST":"GET",expected=0){
  const r=await page.evaluate(async (path,data,method)=>{
    const res=await fetch(path,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    return {status:res.status,data:await res.json()};
  },path,data,method);
  if(expected)assert.equal(r.status,expected);
  else if(r.status>=400)throw Error(path+" "+r.status+" "+r.data.message);
  return r.data;
}
async function setup(){
  const [actual]=await db.$queryRawUnsafe("SELECT DB_NAME() AS db");
  assert.equal(actual.db,"LuminaV39_QA_"+qaId);
  for(const port of [8099]){
    const h=await fetch("http://127.0.0.1:"+port+"/health");
    assert(h.ok); console.log("health",port,h.status);
  }
  await demos();
  browser=await puppeteer.launch({headless:true,args:["--disable-gpu"],protocolTimeout:360000});
  console.log("Chromium",await browser.version());
  page=await browser.newPage();
  page.setDefaultTimeout(40000);
  await page.setViewport({width:1366,height:900});
  page.on("pageerror",e=>{errors.push(e.message);console.error("PAGEERROR",e.message);});
  page.on("response",r=>{if(r.status()>=500){errors.push(r.status()+" "+r.url().split("?")[0]);console.error("5XX",errors.at(-1));}});
  await page.goto(base+"/login",{waitUntil:"networkidle2"});
  if(!existsSync(passwordPath)){
    assert(!state.userId);
    writeFileSync(passwordPath,randomBytes(25).toString("hex"),{flag:"wx",mode:0o600});
  }
  const password=readFileSync(passwordPath,"utf8");
  if(!state.userId){
    const signed=await api("/api/auth/register",{username:state.username,email:state.username+"@example.invalid",password});
    state.userId=signed.userId;save();
  }
  await page.evaluate(async (username,password)=>{
    const {csrfToken}=await (await fetch("/api/auth/csrf")).json();
    const auth=await fetch("/api/auth/callback/credentials",{method:"POST",
      body:new URLSearchParams({csrfToken,username,password,json:"true",callbackUrl:location.origin})});
    if(!auth.ok)throw Error("QA sign in failed "+auth.status);
  },state.username,password);
  assert.equal((await api("/api/auth/session")).user?.id,state.userId);
  console.log("Signed in QA author");
  if(!state.id){
    const data=await api("/api/studio/projects",{title,description:"Một người giữ đèn, một lá thư và tín hiệu cuối cùng giữa cơn bão.",workType:"COMIC_ORIGINAL"});
    state.id=data.project.id;save();
  }
  assert(!protectedIds.includes(state.id));
  await db.studioProject.findFirstOrThrow({where:{id:state.id,title,userId:state.userId}});
}
const chapters=()=>"/api/studio/projects/"+state.id+"/chapters";
const selector=k=>'[data-testid="'+k+'"]';
const fill=async (sel,value)=>page.$eval(sel,(el,v)=>{
  const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set;
  setter.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));
},value);
async function produce(i){
  if(!state.chapters[i]){
    const {chapter}=await api(chapters(),{action:"create",title:["Tín hiệu xanh","Bình minh trở về"][i],chapterNumber:i+1,readingMode:"webtoon_scroll",plannedPages:15});
    state.chapters[i]=chapter.id;save();
  }
  const chapterId=state.chapters[i];
  if(!state.jobs[i]){
    await page.goto(base+"/create",{waitUntil:"networkidle2"});
    await page.waitForSelector(selector("chapter-beats"));
    await page.select(selector("create-target-chapter-select"),chapterId);
    await fill('textarea[rows="4"]',ideas[i]);
    const form=selector("chapter-beats");
    await page.select(form+" select","manga_weekly");
    assert.equal(await page.$eval(form+" input",e=>Number(e.value)),18);
    await page.select(form+" select","webtoon_standard");
    await fill(form+' input[type="number"]',"15");
    await page.waitForSelector(selector("generate-beats")+":enabled");
    console.log("Planning",chapterId);
    const response=page.waitForResponse(r=>r.url().endsWith("/chapter-beats"),{timeout:300000});
    await page.click(selector("generate-beats"));
    const planned=await (await response).json();
    assert(planned.success,planned.message);
    console.log("Scenes",planned.beatSheet.scenes.map(s=>[s.pageStart,s.pageEnd,s.locationAnchorEn]));
    await page.waitForSelector(selector("approve-beats"));
    assert(await page.$eval(selector("queue-chapter"),el=>el.disabled));
    await fill(form+' label input:not([type])',i?"Bình minh trở về":"Tín hiệu xanh");
    await page.select(form+' select[aria-label]',i?"hybrid_draft_hero":"draft_all");
    await page.click(selector("approve-beats"));
    await page.waitForSelector(selector("queue-chapter")+":enabled");
    await shot("beats"+i);
    const queued=page.waitForResponse(r=>r.url().endsWith("/jobs") && r.request().method()==="POST");
    await page.click(selector("queue-chapter"));
    const result=await (await queued).json();
    assert(result.success,result.message);
    state.jobs[i]=result.job.id;save();
    console.log("QUEUED",state.jobs[i]);
  }
  await page.goto(base+"/my-works",{waitUntil:"networkidle2"});
  const id=state.jobs[i];
  const path="/api/studio/jobs/"+id;
  let prev="",live=false;
  const deadline=Date.now()+45*60000;
  while(Date.now()<deadline){
    const {job}=await api(path);
    const msg=[job.status,job.stageMessage,job.result.completedPageNumbers.length].join(" ");
    if(msg!==prev){console.log(new Date().toISOString(),msg);prev=msg;}
    if(job.status==="PAUSED"){
      if(process.argv.includes("--resume") && !live){await api(path,{action:"resume"},"PATCH");live=true;continue;}
      throw Error(job.errorMessage||"job paused");
    }
    if(job.status==="COMPLETED"){
      assert.equal(job.result.completedPageNumbers.length,15);
      assert.equal(new Set(job.result.pageIds).size,15);
      console.log("COMPLETE",i,job.result.upgradedHeroPages,job.result.panelTimesMs);
      return;
    }
    if(!live && job.result.completedPageNumbers.length>0){
      await page.waitForSelector(selector("live-read"));
      await page.click(selector("live-read"));
      await page.waitForSelector(selector("studio-fullscreen-reader")+" img");
      await sleep(600);await shot("live"+i);
      await page.goto(base+"/my-works",{waitUntil:"networkidle2"});
      live=true;console.log("LIVE READER",i);
    }
    await sleep(4000);
  }
  throw Error("Queue deadline");
}
async function navigate(route) {
  const response=await page.goto(base+route,{waitUntil:"networkidle2",timeout:65000});
  assert(response.ok() || response.status()===304,route+" HTTP "+response.status());
  await sleep(650);
  const dims=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  console.log("ROUTE",route,...dims);
  assert(dims[0]<=dims[1],route+" overflow");
}
async function clickText(text,part=false) {
  await page.waitForFunction((text,part)=>[...document.querySelectorAll("button")].some(b=>part?b.textContent.includes(text):b.textContent.trim()===text),{},text,part);
  await page.evaluate((text,part)=>[...document.querySelectorAll("button")].find(b=>part?b.textContent.includes(text):b.textContent.trim()===text).click(),text,part);
  await sleep(600);
}
async function mobile(){
  await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:1});
  for(const path of ["/create","/my-works","/showcase","/","/ranking","/translate","/studio","/login","/register"]){
    await navigate(path);
    if(path==="/create"){
      await page.waitForSelector(selector("chapter-beats"));
      await page.$eval(selector("chapter-beats"),e=>e.scrollIntoView({block:"center"}));
      await sleep(500);
      await shot("mobile_create");
    }
    if(path==="/my-works") await shot("mobile_library");
  }
  await page.setViewport({width:1366,height:900,isMobile:false});
}
async function active(){
  const row=await db.studioRenderJob.findUniqueOrThrow({where:{id:state.jobs.at(-1)}});
  const cp=JSON.parse(row.resultJson);
  console.log("ACTIVE",row.status,row.stageMessage,cp.completedPageNumbers,"heartbeat",row.updatedAt);
  return {row,cp};
}
async function zombie(){
  const {row,cp}=await active();
  assert.equal(row.status,"RENDERING");
  assert(Date.now()-row.updatedAt.getTime()>90000);
  const path="/api/studio/jobs/"+row.id;
  await api("/api/studio/jobs");
  const stale=(await api(path)).job;
  assert.equal(stale.status,"PAUSED");
  assert.deepEqual(stale.result.pageIds,cp.pageIds);
  state.recoveredIds=cp.pageIds;
  save();
  console.log("ZOMBIE PAUSED",cp.pageIds.length);
  await api("/api/studio/projects/"+state.id+"/publish-catalog",{},"POST",409);
  await api(path,{action:"resume"},"PATCH");
  console.log("RESUMED");
}
async function verify(){
  const owned={userId:state.userId,projectId:state.id};
  const rows=await db.studioRenderJob.findMany({where:{...owned,id:{in:state.jobs}},orderBy:{createdAt:"asc"}});
  assert.equal(rows.length,2);
  const allPages=()=>db.studioComicPage.findMany({where:owned,orderBy:{pageNumber:"asc"}});
  const initial=await allPages();
  assert.equal(initial.length,30);
  state.metrics=[];
  for(const [i,job] of rows.entries()){
    const cp=JSON.parse(job.resultJson);
    const payload=JSON.parse(job.payloadJson);
    assert.equal(job.status,"COMPLETED");
    assert.equal(cp.panelTimesMs.length,30);
    const pages=initial.filter(p=>p.chapterId===state.chapters[i]);
    assert.deepEqual(cp.pageIds,pages.map(p=>p.id));
    if(i===0 && state.recoveredIds)assert.deepEqual(cp.pageIds.slice(0,state.recoveredIds.length),state.recoveredIds);
    if(i===1)assert.deepEqual(cp.upgradedHeroPages,cp.heroPageNumbers);
    const sizes={};
    for(const [index,p] of pages.entries()){
      const scene=payload.beatSheet.scenes.find(s=>index+1>=s.pageStart && index+1<=s.pageEnd);
      const {panels,panelBounds}=JSON.parse(p.panelsJson);
      assert.equal(panels.length,2);
      assert.equal(panelBounds.length,2);
      for(const [panelIndex,panel] of panels.entries()){
        verifyPanelPrompt(panel.imagePromptEn,scene,cp.scriptsByPage[index+1].panels[panelIndex]);
        assert.equal(panel.providerUsed,"local-rtx4060");
        const {width,height} = await sharp(Buffer.from(await (await fetch(new URL(panel.imageUrl,base))).arrayBuffer())).metadata();
        assert(width*height>=520000);
        const size=width+"×"+height;
        sizes[size]=(sizes[size]||0)+1;
        if(i===1 && cp.heroPageNumbers.includes(index+1)) assert(width*height>=950000);
      }
    }
    state.metrics.push({sizes,scenes:payload.beatSheet.scenes.length,id:job.id,created:job.createdAt,finished:job.updatedAt,
      seconds:(job.updatedAt-job.createdAt)/1000,meanPanelMs:cp.panelTimesMs.reduce((a,b)=>a+b,0)/30,
      hero:cp.upgradedHeroPages,firstPage:pages[0].createdAt,lastPage:pages[14].createdAt});
    console.log("JOB",i+1,state.metrics.at(-1));
    save();
  }
  const project=await db.studioProject.findUniqueOrThrow({where:{id:state.id}});
  if(!project.publishedStoryId && !state.splitVerified){
    const split=await api(chapters(),{action:"split",chapterId:state.chapters[1],splitAtPageNumber:29,newChapterNumber:3});
    assert.equal(split.movedPages,2);
    assert(!state.chapters.includes(split.chapter.id));
    const merge=await api(chapters(),{action:"merge",sourceChapterId:split.chapter.id,targetChapterId:state.chapters[1]});
    assert.equal(merge.mergedPages,2);
    assert.deepEqual((await allPages()).map(p=>[p.id,p.chapterId,p.composedImageUrl]),initial.map(p=>[p.id,p.chapterId,p.composedImageUrl]));
    state.splitVerified=true;save();
  }
  console.log("SPLIT MERGE",state.splitVerified);
  const publish=()=>api("/api/studio/projects/"+state.id+"/publish-catalog",{});
  const first=await publish();
  assert.equal(first.syncedChapters,2);
  const storyId=first.storyId;
  assert.equal((await db.studioProject.findUniqueOrThrow({where:{id:state.id}})).publishedStoryId,storyId);
  if(!first.isApproved) {
    // Only the newly published local demo is seeded as approved. No account/role change.
    assert.equal(await db.story.count({where:{title,author:state.username}}),1);
    const approved=await db.story.updateMany({where:{id:storyId,title,author:state.username,isApproved:false},data:{isApproved:true}});
    assert.equal(approved.count,1);
  }
  const published=await publish();
  assert.equal(published.storyId,storyId);
  assert.equal(published.isApproved,true);
  const chaptersInCatalog=await db.chapter.findMany({where:{storyId},orderBy:{chapterNumber:"asc"},include:{images:{orderBy:{order:"asc"}}}});
  assert.equal(chaptersInCatalog.length,2);
  assert.deepEqual(chaptersInCatalog.flatMap(c=>c.images.map(img=>img.url)),initial.map(p=>p.composedImageUrl));
  assert.equal(await db.studioProject.count({where:{publishedStoryId:storyId}}),1);
  console.log("PUBLISHED",storyId,chaptersInCatalog.map(c=>c.id));
  state.storyId=storyId;save();
  await mobile();
  await desktop(storyId,chaptersInCatalog);
}

async function desktop(storyId, synced) {
  await navigate("/my-works");
  await page.waitForSelector(selector("myworks-manage-chapters-btn"));
  await page.click(selector("myworks-delete-project-btn"));
  await page.waitForSelector(selector("myworks-delete-confirm-modal"));
  await page.click(selector("myworks-delete-cancel-btn"));
  await clickText("Đọc (30)");
  const reader=selector("studio-fullscreen-reader");
  await page.waitForSelector(reader);
  await page.waitForFunction(()=>document.querySelector("#studio-reader-sec-0 img")?.naturalHeight>0);
  assert.equal(await page.$$eval('[id^="studio-reader-sec-"]',els=>els.length),15);
  await shot("reader");
  await page.click(reader+' button[title^="Chuyển chế độ"]');
  await page.waitForSelector("#studio-reader-sec-0 p");
  await shot("manga");
  await page.click(reader+' button[title^="Chuyển chế độ"]');
  await page.waitForSelector("#studio-reader-sec-0 p",{hidden:true});
  const download=resolve(dir,"download-"+Date.now());
  mkdirSync(download);
  const client=await browser.target().createCDPSession();
  client.on("Browser.downloadWillBegin",e=>console.log("DOWNLOAD",e.suggestedFilename));
  client.on("Browser.downloadProgress",e=>{if(e.state!=="inProgress")console.log(e.state,e.receivedBytes);});
  await client.send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:download,eventsEnabled:true});
  page.on("requestfailed",r=>{if(r.url().includes("uploads"))console.log("Failed image",r.failure());});
  await page.click(reader+' button[title^="Tải trọn"]');
  let jpg=[];
  for(let i=0;i<90;i++){
    await sleep(500);
    if(i===3) console.log("EXPORT",await page.$eval("[data-sonner-toast]",els=>els.map(e=>e.innerText)));
    jpg=readdirSync(download).filter(n=>n.endsWith(".jpg")).sort();
    if(jpg.length===3)break;
  }
  assert.equal(jpg.length,3);
  const heights=[];
  for(const file of jpg){
    const strip=sharp(download+"/"+file);
    const m=await strip.metadata();
    heights.push(m.height);
    assert((await strip.stats()).channels[0].stdev>5);
  }
  assert.deepEqual(heights,[12000,12000,1200]);
  console.log("JPEG parts",heights);
  await clickText("Chap tiếp");
  await page.waitForFunction(()=>document.body.textContent.includes("Chap 2 / 2"));
  await clickText("Chap trước");
  await clickText("Mục lục",true);
  await shot("toc");
  for(const theme of ["light","dark"]){
    await page.evaluate(t=>localStorage.setItem("lumina_theme",t),theme);
    await navigate("/showcase");
    await page.waitForFunction(t=>document.body.innerText.includes(t),{},title);
    assert(await page.evaluate(t=>document.documentElement.classList.contains(t),theme));
    await page.evaluate(()=>[...document.querySelectorAll("button")].find(e=>e.textContent.includes("Đọc (30 trang)")).scrollIntoView({block:"center"}));
    await sleep(1000);
    await shot("showcase_"+theme);
    await clickText("Đọc (30 trang)");
    await page.waitForSelector(reader);
    await page.waitForFunction(()=>document.querySelector("#studio-reader-sec-0 img")?.naturalHeight>0);
    await shot("showcase_read_"+theme);
    await navigate("/");
    if(theme==="light"){
      await coverFallback();
    }
    await clickText("Manga Series");
    const link='a[href="/novel/'+storyId+'"]';
    await page.waitForSelector(link);
    await page.$eval(link,e=>e.scrollIntoView({block:"center"}));
    await sleep(1200);
    assert(await page.evaluate(t=>document.documentElement.classList.contains(t),theme));
    await shot("home_"+theme);
    await page.click(link);
    await page.waitForFunction(id=>location.pathname==="/novel/"+id,{},storyId);
    await page.waitForSelector('a[href*="/read/'+storyId+'/"]');
    await sleep(1400);
    await shot("novel_"+theme);
  }
  await navigate("/ranking");
  await clickText("Manga Series");
  assert(await page.$('a[href*="/novel/"]'));
  state.ranked=!!(await page.$('a[href="/novel/'+storyId+'"]'));
  save();
  console.log("RANKING contains demo",state.ranked);
  if(state.ranked) await page.$eval('a[href="/novel/'+storyId+'"]',e=>e.scrollIntoView({block:"center"}));
  await sleep(1000);
  await shot("ranking");
  if(state.ranked) {
    await page.click('a[href="/novel/'+storyId+'"]');
    await page.waitForSelector('a[href*="/read/'+storyId+'/"]');
  }
  for(const chapter of synced){
    await navigate("/read/"+storyId+"/"+chapter.id);
    await page.waitForFunction(()=>document.querySelector('img[alt="Trang 1"]')?.naturalWidth>0);
    await shot("catalog_"+chapter.chapterNumber);
  }
  await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:1});
  await navigate("/novel/"+storyId);
  await navigate("/read/"+storyId+"/"+synced[1].id);
  await page.waitForFunction(()=>document.querySelector('img[alt="Trang 1"]')?.naturalWidth>0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
  await shot("mobile_catalog");
  await page.setViewport({width:1366,height:900,isMobile:false});
  await karaoke();
}
async function karaoke(){
  const novel = await db.chapter.findFirst({where:{story:{type:0,isApproved:true},isVip:false,contentOriginal:{not:""}},select:{storyId:true,id:true}});
  assert(novel);
  await navigate("/read/"+novel.storyId+"/"+novel.id);
  await page.waitForFunction(()=>document.querySelectorAll('[id^="word-"]').length>=20 && !!document.querySelector("audio"));
  console.log("KARAOKE DOM",await page.$$eval('[id^="word-"]',els=>els.length));
}
async function coverFallback(){
  const card="a.group.relative.block img";
  await page.waitForSelector(card);
  await page.$eval(card,img=>{img.scrollIntoView();img.dispatchEvent(new Event("error"));});
  await page.waitForFunction(sel=>{
    const img=document.querySelector(sel);
    return img?.src.includes("placeholder-cover.jpg") && img.complete && img.naturalWidth>0;
  },{},card);
  console.log("NovelCard fallback OK");
}

try {
  await setup();
  if(mode==="produce") {await produce(0);await produce(1);}
  if(mode==="legacy"){await mobile();await navigate("/");await coverFallback();await karaoke();}
  if(mode==="mobile") await mobile();
  if(mode==="zombie"){ await zombie(); await produce(0); await produce(1); }
  if(mode==="active") await active();
  if(mode==="verify") await verify();
  await demos();
  console.log("PAGE/HTTP errors",errors);
  assert.equal(errors.length,0);
} catch(e){
  console.error(e);
  if(page) {
    console.log((await page.evaluate(()=>document.body.innerText)).slice(0,800));
    await shot("error").catch(()=>{});
  }
  process.exitCode=1;
} finally {await browser?.close();await db.$disconnect();}
