import {estimate, type Message, type Usage} from "./analytics";

export function demoResponse(messages: Message[], snippets: string[], input: number, model: Usage["model"], signal: AbortSignal) {
  const question = messages.at(-1)?.content ?? "";
  const declaration = /(?:my )?(?:favou?rite|fav) colou?r is ([a-z]+)\b/i;
  const colour = [...snippets, ...messages.filter(m => m.role === "user").map(m => m.content)]
    .reverse().map(text => text.match(declaration)?.[1]).find(Boolean);
  let reply = "This demo has a few scripted examples. Tell me **“My favourite colour is blue”**, then ask **“What is my favourite colour?”** Or ask for a **JavaScript example**.";
  if (declaration.test(question)) reply = `Got it! Your favourite colour is **${colour}**. Ask me what it is in your next message.`;
  else if (/colou?r/i.test(question)) reply = colour ? `You told me your favourite colour is **${colour}**.` : "What is your favourite colour? Try saying **“My favourite colour is green.”**";
  else if (/javascript|code/i.test(question)) reply = "Here’s a JavaScript function that greets someone by name. Try the Copy button to take it with you.\n\n```javascript\nfunction greet(name) {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet('Ada'));\n```";
  const output = estimate(reply);
  const usage: Usage = {model, input, output, cached:0, total:input+output, reported:false};
  const chunks = reply.match(/[\s\S]{1,9}/g) ?? [];
  const encoder = new TextEncoder();
  const event = (value: object) => encoder.encode(JSON.stringify(value) + "\n");
  return new Response(new ReadableStream({
    start(controller) { controller.enqueue(event({type:"context", estimatedInput:input, dropped:0})); },
    async pull(controller) {
      await new Promise(resolve => setTimeout(resolve, 45));
      signal.throwIfAborted();
      const text = chunks.shift();
      if (text) controller.enqueue(event({type:"text", text}));
      else { controller.enqueue(event({type:"end", status:"complete", usage})); controller.close(); }
    }
  }));
}
