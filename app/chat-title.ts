// Choose the first substantive question so an opening greeting can give way to a topic.
export function automaticTitle(turns: { question: string }[]): string {
  const questions = turns.map(turn => turn.question.trim()).filter(Boolean);
  const question = questions.find(text => !/^(hi|hey|hello|good morning|good evening)[!.\s]*$/i.test(text)) ?? questions[0];
  if (!question) return "New chat";

  const plain = question.replace(/[`*_#]/g, "").replace(/\s+/g, " ").trim();
  const topic = plain
    .replace(/^(?:(?:hey|hello|hi)[,!]\s*)?(?:(?:could|can|would) you\s+)?(?:please\s+)?(?:explain(?: to me)?|help me (?:with|understand)|tell me about|give me an overview of)\s+/i, "")
    .replace(/[.!?]+$/, "").trim() || plain;
  const words = topic.split(" ");
  let short = words.slice(0, 9).join(" ");
  while (short.length > 56 && short.includes(" ")) short = short.slice(0, short.lastIndexOf(" "));
  if (short.length > 56) short = Array.from(short).slice(0, 55).join("");
  const label = short.charAt(0).toUpperCase() + short.slice(1);
  return (label || "New chat") + (short.length < topic.length ? "…" : "");
}
