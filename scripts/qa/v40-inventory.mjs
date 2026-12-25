import fs from 'node:fs'
import path from 'node:path'

const groups = [
  [/admin|crawl|scanner|adapter/i,'07','Quản trị','Tác phẩm QA','Đúng trạng thái','Giữ bản cũ'],
  [/typeset|inpaint|translator|sorter|ocr|detector|pipeline/i,'06','Độc giả, tác giả','Trang và ngôn ngữ','Đúng vùng và thứ tự','Trả bản gốc'],
  [/tts|dubbing|kokoro|playback/i,'07','Độc giả, tác giả','Đoạn và giọng','Đọc đúng đoạn','Giữ vị trí'],
  [/chapterreader|myworks|chaptermanager/i,'01','Tác giả','Chap đã lưu','Đúng thứ tự trang','Hiển thị phần thiếu'],
  [/publish|canvas|bubble|merge/i,'05','Tác giả','Bản nháp và phiên sửa','Bản xuất khớp bản duyệt','Giữ phiên trước'],
  [/translate|translation|manga|ocr|inpainter|detector|typesetter|sorter|pipeline/i,'06','Độc giả, tác giả','Nguồn và ngôn ngữ','Đủ câu và đúng phiên','Hiện gốc, thử lại'],
  [/chapter-worker|jobs|productionqueue|prefetch/i,'03','Tác giả, worker','Mã đợt','Lưu đúng một lần','Tiếp tục checkpoint'],
  [/chapter-beat|beatReview|chapter-rules|productionmode/i,'02','Tác giả','Phong cách và số trang','Đúng số khung','Báo bố cục sai'],
  [/projects|pages|chapterManager|MyWorks/i,'01','Tác giả','Đích và ID trang','Đúng Chap','Không ghi nhầm'],
  [/novel-to-comic|novelwriter|noveltocomic|novels\/|character|cast|arc-planner|arcplanner|one-prompt/i,'04','Tác giả','Nguồn và nhân vật','Khớp tình tiết','Đưa ra duyệt'],
  [/gpu|renderer|image-gen/i,'08','Worker','Tác vụ GPU','Một tác vụ','Nhả khóa'],
  [/studio|create|creative/i,'09','Tác giả','Nháp và thiết lập','Lưu đúng dữ liệu','Khôi phục nháp'],
  [/./,'07','Khách, độc giả','Phiên và nội dung QA','Đúng quyền và dữ liệu','Giải thích lỗi']
]
const files=[]
for(const [dir,pattern] of [['src/app',/(^|\/)(route\.ts|page\.tsx)$/],['src/views',/tsx$/],['src/components/studio',/tsx$/],['src/services',/ts$/],['src/lib/studio',/worker\.ts$/],['ai-service',/^[^/]+\.py$/],['scripts/windows',/^(gpu_host\.py|lumina\.ps1)$/]]){
  for(const f of fs.readdirSync(dir,{recursive:dir!=='ai-service'})){
    const name=f.split(path.sep).join('/')
    if(pattern.test(name))files.push(dir+'/'+name)
  }
}
const list=[]
for(const file of files.sort()){
  const text=fs.readFileSync(file,'utf8')
  const actions=file.endsWith('route.ts')?[...text.matchAll(/(?:export\s+(?:async\s+)?(?:function|const)|handler as)\s+(GET|POST|PATCH|DELETE|PUT|OPTIONS|HEAD)\b/g)].map(m=>m[1]):
    file==='ai-service/main.py'?[...text.matchAll(/@app\.(get|post|patch|delete|put)\(["']([^"']+)/g)].map(m=>m[1]+' '+m[2]):[]
  if(file.endsWith('route.ts')&&!actions.length)throw Error('Check handlers in '+file)
  for(const action of actions.length?actions:['Mở / chạy']){
    const [,g,role,input,ok,error]=groups.find(([re])=>re.test(file+' '+action))
    list.push('| '+[file,action,role,input,ok,error,'G'+g,'Chưa kiểm chứng'].join(' | ')+' |')
  }
}
const title='# Kiểm kê V40\n\n'+files.length+' tệp, '+list.length+' dòng. Phân công ban đầu theo đường dẫn. Xác minh vai trò và hành động trong từng gói. Bằng chứng nằm trong gNN/README.md, test v40-gNN. Danh sách tự động chưa chứng minh độ bao phủ thao tác trong mỗi màn hình.\n\n'
const header='| Tệp | Hành động | Vai trò thử | Đầu vào | Kỳ vọng | Khi lỗi | Test | Bằng chứng |\n|---|---|---|---|---|---|---|---|\n'
const out='docs/qa/v40/coverage.md'
const old=fs.existsSync(out)?fs.readFileSync(out,'utf8'):''
if(old.split('\n').some(line=>line.startsWith('| ')&&!line.startsWith('| Tệp |')&&!line.endsWith('Chưa kiểm chứng |'))){
  throw Error('Existing evidence must be merged manually')
}
fs.writeFileSync(out,title+header+list.join('\n')+'\n')
console.log(title)
