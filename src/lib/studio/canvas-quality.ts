import type {TextBubble} from "@/models/mangaStudio";

export function canvasDraftKey(owner?:string){
  return "lumina_canvas_v2:"+(owner || "guest");
}

export type CanvasBox = Pick<TextBubble,"x"|"y"|"width"|"height">;
const segmenter=new Intl.Segmenter("vi",{granularity:"grapheme"});
export const graphemes=(text:string)=>Array.from(segmenter.segment(text),g=>g.segment);

/** The renderer supplies the actual font metrics, in original image pixels. */
export function layoutDialogue(text:string,width:number,height:number,preferred:number,min:number,
  measure:(s:string,size:number)=>number,vertical=false) {
  const paragraphs=text.replace(/\r\n?/g,"\n").split("\n").map(graphemes);
  for(let size=Math.max(min,preferred);;size=Math.max(min,size-1)){
    const pitch=size*1.18;
    const lines:string[]=[];
    let tooWide=false;
    for(const chars of paragraphs){
      let row="",count=0;
      for(const char of chars){
        const fits=vertical ? (count+1)*pitch<=height : measure(row+char,size)<=width;
        if(!fits && row){
          const space=vertical ? -1 : row.lastIndexOf(" ");
          const split=space>0 && measure(row.slice(space+1)+char,size)<=width ? space+1 : row.length;
          lines.push(row.slice(0,split));
          row=row.slice(split);
          count=0;
        }
        if(vertical ? pitch>height || measure(char,size)>pitch : measure(char,size)>width) tooWide=true;
        row+=char;
        count++;
      }
      lines.push(row);
    }
    const overflow=tooWide || lines.length*pitch>(vertical ? width : height);
    if(!overflow || size===min) return {lines,size,pitch,overflow};
  }
}

const strip=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/gi,"d").toLowerCase();
export function checkCanvas(bubbles:TextBubble[],faces:CanvasBox[]){
  const issues:{id:string;code:string;message:string}[]=[];
  const orders=new Set<number>();
  for(const b of bubbles){
    const add=(code:string,message:string)=>issues.push({id:b.id,code,message});
    if(b.x<0 || b.y<0 || b.width<=0 || b.height<=0 || b.x+b.width>100 || b.y+b.height>100)
      add("edge","Bóng thoại vượt mép trang");
    if(!Number.isInteger(b.readingOrder) || b.readingOrder<1 || b.readingOrder>bubbles.length || orders.has(b.readingOrder))
      add("order","Kiểm tra thứ tự đọc");
    orders.add(b.readingOrder);
    if(b.speakerSide && b.speakerSide!=="center" && b.tail && b.tail!=="none" && !b.tail.endsWith(b.speakerSide))
      add("tail","Đuôi bóng khác phía người nói");
    if(faces.some(f=>b.x<f.x+f.width && b.x+b.width>f.x && b.y<f.y+f.height && b.y+b.height>f.y))
      add("face","Bóng thoại che vùng mặt");
    const before=b.originalText || "", after=b.translatedText || "";
    if(after.includes("�") || (strip(before)===strip(after) && before.normalize()!==after.normalize() &&
        before.normalize("NFD").length>after.normalize("NFD").length))
      add("accent","Kiểm tra dấu và ký tự bị mất");
  }
  return issues;
}
