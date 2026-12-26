// A structural gate, not a substitute for human review of meaning.
const numbers = (value: string) => value.normalize("NFKC").match(/\d+/g)?.join("|") ?? "";
const measures = (value: string) => Array.from(value.toLowerCase().matchAll(/\d\s*(km|cm|mm|kg|ml|m|g|l)(?![a-z])/g), m=>m[1]).join("|");
// Các từ ghép tiếng Trung chứa chữ 不/没/无/别 nhưng mang nghĩa khẳng định/chuyển tiếp tự nhiên trong tiếng Việt
// (vd 不过=tuy nhiên, 不错=rất khá, 无数=vô số, 别人=người khác) -> loại ra trước khi kiểm tra phủ định!
const nonNegCjkIdioms =
  /不过|不錯|不错|不如|不管|不论|不論|不仅|不僅|不但|不止|不少|不时|不時|不断|不斷|不停|不知不觉|不知不覺|不由得|不由|忍不住|迫不及待|不觉|不覺|不禁|不免|不得不|不愧|不凡|不俗|不顾|不顧|不堪重负|不堪重負|不约而同|不約而同|不计其数|不計其數|不绝于耳|不絕於耳|毫不|无比|無比|无数|無數|无限|無限|无尽|無盡|无声|無聲|无力|無力|无情|無情|无意|無意|无所谓|無所謂|无可奈何|無可奈何|没事|沒事|没关系|沒關係|没想到|沒想到|没料到|沒料到|不要紧|不要緊|别致|別緻|别人|別人|别处|別處|别样|別樣|告别|告別|分别|分別|特别|特別|区别|區別/gu;
const negative = /\b(?:no|never|not|cannot|without)\b|n['’]t\b|[不没無别勿]|ない|なかった|ません|ずに|지\s*마|아니|않|없|못\s/iu;
const negativeVi = /(?:^|[^\p{L}])(?:không|đừng|chưa|chẳng|chớ|cấm|chả|chớ có|khỏi|tránh|chối|thôi|ngừng|vô|bất|thiếu|mất|nào|đâu|miễn)(?!\p{L})/iu;

export function paragraphs(text: string) {
  return text.split(/\r?\n+/).map(s=>s.trim()).filter(Boolean);
}

export interface GlossaryPair {
  sourceTerm: string;
  targetTerm: string;
}

function stripMatchedGlossary(from: string, to: string, glossary?: readonly GlossaryPair[]): [string, string] {
  if (!glossary || glossary.length === 0) return [from, to];
  let s = from;
  let t = to;
  for (const g of glossary) {
    const src = g.sourceTerm?.trim();
    const tgt = g.targetTerm?.trim();
    if (!src || !tgt) continue;
    if (s.toLowerCase().includes(src.toLowerCase()) && t.toLowerCase().includes(tgt.toLowerCase())) {
      s = s.replaceAll(src, " ");
      t = t.replaceAll(tgt, " ");
    }
  }
  return [s, t];
}

export function checkTranslation(
  source: string[],
  output: string[],
  targetLang: string,
  glossary?: readonly GlossaryPair[]
): number[] {
  const failed: number[] = [];
  for (let i=0; i<Math.max(source.length, output.length); i++) {
    const from=source[i]?.trim(), to=output[i]?.trim();
    if (!from || !to) {
      failed.push(i);
      continue;
    }
    const [fromNum, toNum] = stripMatchedGlossary(from, to, glossary);
    const fromForNeg = from.replace(nonNegCjkIdioms, " ");
    if (numbers(fromNum)!==numbers(toNum) ||
        (measures(from) && measures(from)!==measures(to)) ||
        (/\p{L}/u.test(from) && (!/\p{L}/u.test(to) || from===to)) ||
        (targetLang==="vi" && (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(to) ||
          (negative.test(fromForNeg) && !negativeVi.test(to))))) failed.push(i);
  }
  return failed;
}
