export const models = {
  "gpt-5.4-mini": {sampling:false, effort:"low", description:"Compact reasoning model for everyday questions."},
  "gpt-5.4": {sampling:true, effort:"none", description:"General-purpose model with adjustable sampling and reasoning disabled."},
} as const;
export type Model = keyof typeof models;
export const defaults = {temperature:1, topP:1, maxOutputTokens:1024};
export function isModel(value: unknown): value is Model {
  return typeof value === "string" && Object.hasOwn(models, value);
}
export function defaultModel(value: unknown): Model {
  return isModel(value) ? value : "gpt-5.4";
}
export function savedModel(value: unknown) {
  return isModel(value) || value === "gpt-5-mini" || value === "gpt-4.1-mini";
}
