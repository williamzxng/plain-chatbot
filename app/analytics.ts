import { countTokens } from "gpt-tokenizer/encoding/o200k_base";

// Standard USD rates per million text tokens, checked 2026-12-09.
export const rates = {
  "gpt-5.4": {window:1050000, input:2.50, cached:.25, output:15},
  "gpt-5.4-mini": {window:400000, input:.75, cached:.075, output:4.5},
  "gpt-4.1-mini": { window: 1047576, input: .40, cached: .10, output: 1.60 },
  "gpt-5-mini": { window: 400000, input: .25, cached: .025, output: 2 },
};
export type Message = {role: string; content: string};
export type Usage = { model: keyof typeof rates; input: number; cached: number; output: number; total: number; reported: boolean };
export function cost(u: Usage) {
  const r = rates[u.model];
  return ((u.input-u.cached)*r.input + u.cached*r.cached + u.output*r.output)/1e6;
}
export function estimate(text: string) {
  return countTokens(text, {disallowedSpecial: new Set()});
}
export function plan(prompt: string, messages: Message[], reserve: number, limit: number) {
  const sizes = messages.map(m => 6 + estimate(m.content));
  let input = 12 + estimate(prompt) + sizes.reduce((a,b) => a+b, 0);
  const near = (input + reserve) / limit >= .8;
  let skip = 0;
  while (input + reserve > limit && skip + 2 < messages.length) {
    input -= sizes[skip] + sizes[skip+1];
    skip += 2;
  }
  return {input, near, skip, fits: input + reserve <= limit};
}
