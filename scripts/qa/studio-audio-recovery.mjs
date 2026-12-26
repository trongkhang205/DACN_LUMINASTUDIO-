// Run the actual players in an offline browser with deterministic interrupted HTTP responses.
import {build} from "esbuild";
import puppeteer from "puppeteer";
import assert from "node:assert/strict";

const {outputFiles}=await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client';
 import {AudioPlayer} from './src/components/AudioPlayer';
 import {StudioDubbingPlayer} from './src/components/studio/StudioDubbingPlayer';
 const lines=["An đến.", "Tàu đi."].map((text,i)=>({id:String(i),text,sectionIndex:0,defaultVoiceId:"kokoro:ngoc_huyen",speaker:"An",gender:"female",isNarrator:false}));
 window.ends=0;
 createRoot(document.querySelector("main")).render(location.hash==="#studio"?
 <StudioDubbingPlayer lines={lines} mode="comic" language="vi"/>:
 <AudioPlayer chapterId="qa" title="Audio QA" language="vi" content="An đến. Tàu đi." onEnded={()=>window.ends++}/>);
`,loader:"tsx",resolveDir:process.cwd()},jsx:"automatic",bundle:true,platform:"browser",write:false,
 plugins:[{name:"qa-router",setup(b){
   b.onResolve({filter:/^next\/navigation$/},a=>({path:a.path,namespace:"qa"}));
   b.onLoad({filter:/.*/,namespace:"qa"},()=>({contents:'export const useRouter=()=>({}),useSearchParams=()=>new URLSearchParams(),usePathname=()=>"/";'}));
 }}],
 define:{"process.env":"{}","process.env.NODE_ENV":'"production"'}});
// A short silent PCM container exercises the browser's actual decoder and ended events.
const wav=Buffer.alloc(44+8000);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);
wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(8000,40);
const audio='data:audio/wav;base64,'+wav.toString('base64');
const browser=await puppeteer.launch({headless:true,args:['--disable-gpu','--autoplay-policy=no-user-gesture-required']});
try{
 for(const mode of ["studio","reader"]){
  const p=await browser.newPage(),calls=[],errors=[];
  p.setDefaultTimeout(4500);
  p.on("pageerror",err=>{errors.push(err.message);console.error(err.message);});
  await p.setRequestInterception(true);
  p.on("request",r=>{
    const u=new URL(r.url());
    if(u.protocol==="blob:"||u.protocol==="data:")return r.continue();
    if(u.origin!=="http://qa.invalid")return r.abort();
    if(u.pathname==="/")return r.respond({contentType:"text/html",body:"<main></main>"});
    if(u.pathname==="/api/studio/dubbing"){
      calls.push(JSON.parse(r.postData()).text);
      return r.respond({contentType:"application/json",body:JSON.stringify({success:true,audioBase64:audio,provider:"kokoro:ngoc_huyen",pauseAfterMs:10})});
    }
    if(u.pathname==="/api/translation/audio/qa" && !u.search){
      const {startFromChunk}=JSON.parse(r.postData());
      calls.push(startFromChunk);
      const line=(i,failed)=>JSON.stringify({chunkIndex:i,totalChunks:2,audio:failed?"":audio,failed,metadata:[],durationMs:500,baseOffset:i*500,chunkText:i?"Tàu đi.":"An đến.",engine:"kokoro:ngoc_huyen"})+"\n";
      return r.respond({contentType:"application/x-ndjson",body:calls.length===1?line(0,false)+line(1,true):line(1,false)});
    }
    return r.abort();
  });
  await p.goto("http://qa.invalid/#"+mode);
  await p.addScriptTag({content:outputFiles[0].text});
  const btn=mode==="studio"?'[data-testid="dubbing-play-btn"]':'[data-testid="reader-play"]';
  await p.waitForSelector(btn);
  await p.click(btn);
  if(mode==="studio"){
    await p.waitForFunction(()=>document.body.innerText.includes("Nghe lồng tiếng"));
    assert.deepEqual(calls,["An đến.","Tàu đi."]);
  }else{
    await p.waitForFunction(()=>window._currentPlayingIndex===0);
    await p.waitForFunction(()=>!document.querySelector('audio').hasAttribute('src'));
    assert.equal(await p.evaluate(()=>window.ends),0);
    await p.click(btn);
    await p.waitForFunction(()=>window.ends===1);
    assert.deepEqual(calls,[0,1]);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS",mode,calls);
  await p.close();
 }
}finally{await browser.close();}

