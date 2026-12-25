// A structural gate, not a substitute for human review of meaning.
const numbers = (value: string) => value.normalize("NFKC").match(/\d+/g)?.join("|") ?? "";
const measures = (value: string) => Array.from(value.toLowerCase().matchAll(/\d\s*(km|cm|mm|kg|ml|m|g|l)(?![a-z])/g), m=>m[1]).join("|");
const negative = /\b(?:no|never|not|cannot|without)\b|n['’]t\b|[不没無别勿]|ない|なかった|ません|ずに|지\s*마|아니|않|없|못\s/iu;
const negativeVi = /(?:^|[^\p{L}])(?:không|đừng|chưa|chẳng|chớ|cấm|chả|chớ có)(?!\p{L})/iu;

export function paragraphs(text: string) {
  return text.split(/\r?\n+/).map(s=>s.trim()).filter(Boolean);
}

export function checkTranslation(source: string[], output: string[], targetLang: string): number[] {
  const failed: number[] = [];
  for (let i=0; i<Math.max(source.length, output.length); i++) {
    const from=source[i]?.trim(), to=output[i]?.trim();
    if (!from || !to || numbers(from)!==numbers(to) ||
        (measures(from) && measures(from)!==measures(to)) ||
        (/\p{L}/u.test(from) && (!/\p{L}/u.test(to) || from===to)) ||
        (targetLang==="vi" && (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(to) ||
          (negative.test(from) && !negativeVi.test(to))))) failed.push(i);
  }
  return failed;
}
