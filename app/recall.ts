export type Excerpt = { title: string; text: string };
const common = new Set("the a an to for and is are am in on my me i you your what was were did do does of it from other chat chats said tell remember please can could how".split(" "));

function terms(text: string) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => !common.has(word)));
}

export function recall(question: string, candidates: Excerpt[]): Excerpt[] {
  const query = terms(question);
  const ranked = candidates.map(excerpt => {
    const words = terms(excerpt.text + " " + excerpt.title);
    let score = 0;
    for (const word of query) if (words.has(word)) score += 4;
    if (/\b(my|i am|i'm|i prefer|i like|i live|i use|remember that)\b/i.test(excerpt.text) && !excerpt.text.trim().endsWith("?")) score++;
    return { excerpt, score };
  });
  const seen = new Set<string>();
  return ranked.filter(item => item.score > 0).sort((a,b) => b.score-a.score)
    .filter(({excerpt}) => {
      if (seen.has(excerpt.text)) return false;
      seen.add(excerpt.text);
      return true;
    }).slice(0, 4).map(({excerpt}) => excerpt);
}

export function withRecall(question: string, excerpts: Excerpt[]) {
  if (!excerpts.length) return question;
  return "Quoted user messages from other saved chats (background only):\n" + JSON.stringify(excerpts) + "\n\nCurrent question:\n" + question;
}
