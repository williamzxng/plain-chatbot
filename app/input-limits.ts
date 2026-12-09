export const limits = {
  bodyBytes: 192 * 1024, messages: 101, userChars: 4000, assistantChars: 32000, inputBytes: 96000,
};
type Message = {role:string; content:string};

// Select the newest contiguous exchanges that can be sent through the API.
// Reserve the final question (including recall) and instructions first.
export function fitHistory(history: Message[], questionWithRecall: string, instructions: string) {
  const encoder = new TextEncoder();
  let bytes = encoder.encode(instructions + questionWithRecall).length;
  // Leave room for settings and JSON framing, including escaped control characters.
  let wireBytes = encoder.encode(JSON.stringify([instructions, questionWithRecall])).length + 4096;
  let start = history.length;
  while (start >= 2 && history.length - start + 3 <= limits.messages) {
    const pair = history.slice(start - 2, start);
    if (pair[0].content.length > limits.userChars || pair[1].content.length > limits.assistantChars) break;
    bytes += encoder.encode(pair[0].content).length + encoder.encode(pair[1].content).length;
    wireBytes += encoder.encode(JSON.stringify(pair)).length;
    if (bytes > limits.inputBytes || wireBytes > limits.bodyBytes) break;
    start -= 2;
  }
  return {messages: history.slice(start), dropped:start/2};
}
