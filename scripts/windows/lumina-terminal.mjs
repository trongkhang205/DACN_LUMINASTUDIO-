import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import {execFile} from 'node:child_process';
import {promisify, stripVTControlCharacters} from 'node:util';
import {emitKeypressEvents} from 'node:readline';
import width from 'string-width';

const dir = path.resolve(import.meta.dirname, '../../backups/service');
const execute = promisify(execFile);
const run = async (exe, args) => {
  try { return (await execute(exe, args, {windowsHide:true, timeout:3000})).stdout; }
  catch { return ''; }
};
const groups = [['web','ai','renderer','worker'], ['ollama','relay','gpu','supervisor']];
const names = ['Web · Next.js','AI · OCR / TTS','Vẽ truyện · SDXL','Worker · Chương','Ollama','GPU Relay','Sự kiện GPU','Supervisor'];
const time = date => date.toLocaleTimeString('en-GB');
const mib = n => Math.round(n / 1048576);
const flag = v => v == null ? '—' : v ? 'Có' : 'Không';
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));

export function clean(s) {
  return stripVTControlCharacters(String(s)).normalize('NFC')
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/((?:authorization|cookie|api[_-]?key|password|token)["']?\s*[:=]\s*).*/ig,'$1[ẩn]');
}

export function fit(text, size) {
  text = clean(text);
  const length = width(text);
  if (length <= size) return text.padEnd(text.length + size - length);
  let out = '', used = 0;
  for (const ch of text) {
    const w = width(ch);
    if (used + w >= size) break;
    used += w;
    out += ch;
  }
  return out + '…' + ' '.repeat(size-used-1);
}

// Read only the tail on startup or rotation. Keep incomplete UTF-8 bytes for the next poll.
export function pollFile(file, cursor) {
  const stat = fs.statSync(file, {throwIfNoEntry:false});
  if (!stat || (cursor.size === stat.size && cursor.modified === stat.mtimeMs)) return [];
  const same = cursor.birth === stat.birthtimeMs && cursor.size < stat.size;
  const start = Math.max(same ? cursor.pos : 0, stat.size - 32768);
  const fd = fs.openSync(file,'r');
  const buf = Buffer.alloc(stat.size-start);
  let count;
  try { count = fs.readSync(fd,buf,0,buf.length,start); } finally { fs.closeSync(fd); }
  const slice = buf.subarray(0,count);
  const last = Math.max(slice.lastIndexOf(10),slice.lastIndexOf(13));
  const end = last < 0 ? 0 : last+1;
  const lines = slice.toString('utf8',0,end).split(/[\r\n]+/);
  if (start > (same ? cursor.pos : 0)) lines.shift();
  Object.assign(cursor,{birth:stat.birthtimeMs,modified:stat.mtimeMs,size:start+count,pos:start+end});
  return lines.filter(Boolean).slice(-100).map(clean);
}

let state = {};
const panes = groups.flat().map(() => ({lines:[], files:{}}));
function readLogs() {
  try {
    const next = JSON.parse(fs.readFileSync(path.join(dir,'processes.json'),'utf8').replace(/^\uFEFF/,''));
    if (!/^[a-f0-9-]{36}$/i.test(next.run)) return;
    if (state.run !== next.run) for (const p of panes) Object.assign(p,{lines:[],files:{},time:''});
    state = next;
  } catch { /* keep the last valid snapshot during file replacement */ }
  for (const [i,key] of groups.flat().entries()) {
    const pane = panes[i];
    if (!state.run && key !== 'supervisor') continue;
    const base = key === 'supervisor' ? key : key+'-'+state.run;
    const updates = [];
    for (const ext of key === 'gpu' ? ['jsonl'] : ['out','err']) {
      const cursor = pane.files[ext] ??= {};
      try {
        const lines = pollFile(path.join(dir,base+'.'+ext),cursor);
        if (lines.length) updates.push({ext, lines, at:cursor.modified});
      } catch { pane.time = 'Chờ đọc tệp'; }
    }
    for (const {ext,lines,at} of updates.sort((a,b)=>a.at-b.at)) {
      pane.lines.push(...lines.map(line => (ext==='err'?'! ':'  ')+line));
      pane.lines = pane.lines.slice(-160);
      pane.time = new Date(at).toLocaleString('en-GB').replace(/\/\d{4},/,'');
    }
  }
}

function health(port,route) {
  return new Promise(resolve => {
    const request = http.get({host:'127.0.0.1',port,path:route,signal:AbortSignal.timeout(3200)}, response=>{
      let data = '';
      response.setEncoding('utf8');
      response.on('data',chunk=>{ data+=chunk; if(data.length>262144) request.destroy(); });
      response.on('error',()=>resolve(null));
      response.on('close',()=>{
        try { resolve(response.complete ? JSON.parse(data) : null); } catch { resolve(null); }
      });
    });
    request.on('error',()=>resolve(null));
  });
}
function listening(port) {
  return new Promise(resolve=>{
    const socket = net.connect(port,'127.0.0.1');
    const finish = ok => { socket.destroy(); resolve(ok); };
    socket.setTimeout(900,()=>finish(false));
    socket.once('connect',()=>finish(true)).once('error',()=>finish(false));
  });
}
function cpuTotals() {
  let idle=0, total=0;
  for (const {times} of os.cpus()) {
    idle += times.idle;
    for (const n of Object.values(times)) total += n;
  }
  return {idle,total};
}
let prior = cpuTotals();
let summary = ['Đang lấy mẫu…'];
async function measure() {
  const [web,ai,ren,ol,relay,sql,gpu,tasks,sockets] = await Promise.all([
    health(3000,'/api/health'),health(8001,'/health'),health(8002,'/health'),health(11434,'/api/ps'),
    listening(18093),listening(1433),
    run('nvidia-smi.exe',['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw','--format=csv,noheader,nounits']),
    run('tasklist.exe',['/FO','CSV','/NH']),
    run('netstat.exe',['-ano','-p','TCP'])
  ]);
  // A venv launcher and the Python process actually serving requests have different PIDs.
  const owners = new Map();
  for (const line of sockets.split(/\r?\n/)) {
    const m = line.match(/^\s*TCP\s+(?:127\.0\.0\.1|0\.0\.0\.0):(\d+)\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$/);
    if (m) owners.set(+m[1],+m[2]);
  }
  const processes = new Map();
  for (const line of tasks.split(/\r?\n/)) {
    const cols = line.slice(1,-1).split('","');
    if (cols.length===5) processes.set(+cols[1],[cols[0].toLowerCase(),Math.round(Number(cols[4].replace(/\D/g,''))/1024)]);
  }
  function row(name,key,port,ok,extra='',portOnly=false) {
    const entry = key==='parent' ? state.parent : state.children?.[key];
    const pid = owners.get(port) ?? entry?.pid;
    const proc = processes.get(pid);
    const alive = proc && (owners.has(port) || proc[0]===path.basename(entry.path || '').toLowerCase());
    const status = ok ? (portOnly?'Mở cổng':'Phản hồi') : alive ? (port?'Chờ phản hồi':'Đang chạy') :
      !port && tasks ? 'Đã tắt' : 'Chưa xác nhận';
    return [fit(name,13),fit(port||'—',6),fit(status,14),fit(alive ? pid+' / '+proc[1]+' MiB':'—',17),extra].join(' ');
  }
  const now=cpuTotals();
  const cpu=now.total>prior.total ? Math.round(100*(1-(now.idle-prior.idle)/(now.total-prior.total)))+'%' : '—';
  prior=now;
  const [name,load,used,total,temp,watt]=gpu.trim().split(/\r?\n/)[0].split(/,\s*/);
  const db=web?.services?.database, c=web?.capabilities;
  const pending=fs.existsSync(path.join(process.env.LOCALAPPDATA||'','Lumina/gpu/ollama.pending'));
  summary=[
    'CPU '+cpu+'    RAM '+mib(os.totalmem()-os.freemem())+' / '+mib(os.totalmem())+' MiB    Bảng '+mib(process.memoryUsage.rss())+' MiB    '+time(new Date()),
    watt ? name+'   '+load+'%   VRAM '+used+' / '+total+' MiB   '+temp+' °C   '+watt+' W' : 'GPU   Chưa có số liệu',
    [fit('DỊCH VỤ',13),fit('CỔNG',6),fit('TRẠNG THÁI',14),fit('PID / RAM',17),'CHI TIẾT'].join(' '),
    row('Web','web',3000,web,web?'Đã chạy '+web.uptimeSec+'s   Đọc '+flag(c?.read)+'   Dịch '+flag(c?.translate)+'   Vẽ '+flag(c?.render)+'   Local '+flag(c?.localAI):''),
    row('AI','ai',8001,ai,ai?'TTS '+flag(ai.engines?.kokoro_vi_tts_ready)+'   Detector '+flag(ai.engines?.manga_detector_loaded)+'   Số khóa G/Q '+ai.gemini_keys_pool+'/'+ai.groq_keys_pool:''),
    row('Vẽ truyện','renderer',8002,ren,ren?[ren.model,ren.placement_mode,'Đã nạp '+flag(ren.pipeline_loaded)].join('   '):''),
    row('Ollama','ollama',11434,ol,ol?.models?.map(m=>m.name).join(', ') || (ol?'Chưa nạp model':'')),
    row('SQL Server','',1433,db?.online||sql,db?.online?db.latencyMs+' ms':'Chưa xác minh từ Web',!db?.online),
    row('GPU Relay','relay',18093,relay,'ollama.pending '+flag(pending),true),
    row('Worker','worker',0,false,'Sản xuất chương'),
    row('Supervisor','parent',0,false,'Phiên ghi nhận '+(state.run||'—'))
  ];
}

const ui={group:0,focus:-1,offset:0,paused:false,logsOnly:process.argv.includes('--logs')};
const ansi=(color,s)=>'\x1b['+color+'m'+s+'\x1b[0m';
export function frame(columns,rows) {
  const w=Math.max(1,columns-1);
  if(w<48 || rows<12) return [fit('Phóng to Terminal · Q thoát',w),...Array(Math.max(0,rows-1)).fill('')];
  const out=[ansi(95,fit('LUMINA  /  '+(ui.group?'Hệ thống':'Ứng dụng')+(ui.paused?'   [TẠM DỪNG]':'   [TRỰC TIẾP]')+'   '+(state.run?.slice(0,8)||''),w))];
  const count=ui.logsOnly?0:rows>=21?11:2;
  for(let i=0;i<count;i++) out.push(ansi(i<2?96:i===2?93:37,fit(summary[i]||'',w)));
  const hint=w>=84?'Q Thoát · P Dừng/tiếp · G Nhóm · M Thông số · 1–4 Phóng to · 0 Thu lại · ↑↓ Cuộn':'Q Thoát  P Dừng  G Nhóm  M Số liệu  1–4/0  ↑↓';
  const single=ui.focus>=0;
  const left=Math.floor((w-3)/2);
  function pane(index,size,height) {
    const n=ui.group*4+index, p=panes[n];
    const header=ansi([94,92,95,93][index],fit((index+1)+'  '+names[n]+'   '+(p.time||'—'),size));
    const end=Math.max(0,p.lines.length-ui.offset);
    const lines=p.lines.slice(Math.max(0,end-height+1),end);
    if (!lines.length) lines.push(p.lines.length?'Đầu nhật ký':'Chờ nhật ký…');
    return [header,...Array.from({length:height-1},(_,j)=>fit(lines[j]||'',size))];
  }
  const space=rows-out.length-1;
  if(single) out.push(...pane(ui.focus,w,space));
  else for(const i of [0,2]) {
    const h=i?Math.ceil(space/2):Math.floor(space/2);
    const a=pane(i,left,h), b=pane(i+1,w-left-3,h);
    out.push(...a.map((line,j)=>line+' │ '+b[j]));
  }
  out.push(ansi(96,fit(hint,w)));
  return out;
}

export function diff(before,after) {
  let result='';
  after.forEach((line,i)=>{
    if(line!==before[i]) result+='\x1b['+(i+1)+';1H'+line+'\x1b[K';
  });
  return result;
}
async function main() {
  const {stdin,stdout,argv}=process;
  readLogs();
  if(argv.includes('--benchmark') || argv.includes('--once') || !stdout.isTTY || !stdin.isTTY) {
    const rounds=argv.includes('--benchmark')?4:1;
    for(let i=0;i<rounds;i++) {
      await measure();
      readLogs();
      frame(150,40);
      console.log(summary.join('\n'));
      if(i+1<rounds) await sleep(3000);
    }
    return;
  }
  let previous=[], busy=false, next=0;
  const draw=()=>{
    const lines=frame(stdout.columns,stdout.rows);
    const changes=diff(previous,lines);
    if(changes) stdout.write(changes);
    previous=lines;
  };
  const tick=()=>{
    if(!ui.paused) readLogs();
    if(!busy && Date.now()>=next) {
      busy=true;
      measure().catch(()=>{summary=['Chưa đo được, đang thử lại…'];})
        .finally(()=>{busy=false;next=Date.now()+3000;draw();});
    }
    draw();
  };
  stdin.setRawMode(true);
  emitKeypressEvents(stdin);
  stdout.write('\x1b[?1049h\x1b[?25l');
  process.once('exit',()=>{stdin.setRawMode(false);stdout.write('\x1b[0m\x1b[?25h\x1b[?1049l');});
  stdout.on('resize',()=>{previous=[];draw();});
  stdin.on('keypress',(_,key)=>{
    const k=key?.name;
    if(k==='q'||(key?.ctrl&&k==='c')) process.exit(0);
    if(k==='g') ui.group=1-ui.group;
    if(k==='p'||k==='space') ui.paused=!ui.paused;
    if(k==='m') ui.logsOnly=!ui.logsOnly;
    if(/^[0-4]$/.test(k)) ui.focus=Number(k)-1;
    if(k==='escape') ui.focus=-1;
    if(k==='up'||k==='down') {
      ui.paused=true;
      const longest=Math.max(...panes.slice(ui.group*4,ui.group*4+4).map(p=>p.lines.length));
      ui.offset=Math.max(0,Math.min(longest-1,ui.offset+(k==='up'?1:-1)));
    } else ui.offset=0;
    draw();
  });
  tick();
  setInterval(tick,1000);
}
if (process.argv[1] && path.resolve(process.argv[1])===import.meta.filename) await main();

