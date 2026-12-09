import OpenAI from "openai";

import { DEFAULT_SYSTEM_PROMPT, MAX_PROMPT_LENGTH } from "../../system-prompt";

import { defaults, models, isModel, defaultModel } from "../../model-settings";

import { plan, rates, estimate } from "../../analytics";

import { withRecall } from "../../recall";

import { limits } from "../../input-limits";
import { checkLocalOrigin } from "../../../lib/access";
import { readBody, RequestError } from "../../../lib/body";
import { acquire } from "../../../lib/limits";

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const denied = checkLocalOrigin(request);
  if (denied) return denied;
  let body;
  try { body = await readBody(request); }
  catch (cause) {
    return cause instanceof RequestError ? error(cause.message, cause.status) : error("Could not read request.", 400);
  }
  const prompt = body?.systemPrompt;
  if (prompt !== undefined && (typeof prompt !== "string" || prompt.length > MAX_PROMPT_LENGTH)) {
    return error("System prompt must be text of up to 4,000 characters.", 400);
  }
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length % 2 !== 1) {
    return error("Send a conversation ending with a user message.", 400);
  }
  if (messages.length > limits.messages) return error("A request can contain at most 101 messages.", 413);
  const input: { role: "user" | "assistant"; content: string }[] = [];
  for (const [index, message] of messages.entries()) {
    const role = index % 2 === 0 ? "user" : "assistant";
    if (message?.role !== role || typeof message.content !== "string" ||
        !message.content.trim()) {
      return error("Expected alternating user and assistant text. User messages can contain up to 4,000 characters.", 400);
    }
    if (message.content.length > (role === "user" ? limits.userChars : limits.assistantChars)) return error("Message exceeds its size limit.", 413);
    input.push({ role, content: message.content });
  }
  const excerpts = body.excerpts ?? [];
  if (!Array.isArray(excerpts) || excerpts.length > 4 || excerpts.some(item =>
      typeof item?.text !== "string" || item.text.length > 1000 ||
      typeof item.title !== "string" || item.title.length > 100)) {
    return error("Invalid cross-chat excerpts.", 400);
  }
  const latest = input[input.length - 1];
  latest.content = withRecall(latest.content, excerpts);
  const { model = defaultModel(process.env.OPENAI_MODEL), maxOutputTokens = defaults.maxOutputTokens,
    temperature = defaults.temperature, topP = defaults.topP } = body;
  if (!isModel(model)) return error("Choose a supported model.", 400);
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 16 || maxOutputTokens > 4096) {
    return error("Choose a whole-number output limit from 16 to 4096.", 400);
  }
  const sampling = models[model].sampling;
  if (!sampling && (body.temperature !== undefined || body.topP !== undefined)) return error("Sampling settings are unavailable for this model configuration.", 400);
  if (sampling && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2 ||
      !Number.isFinite(topP) || topP < 0.01 || topP > 1)) {
    return error("Temperature must be 0–2 and top-p must be 0.01–1.", 400);
  }
  if (!process.env.OPENAI_API_KEY) {
    return error("Set OPENAI_API_KEY in .env.local and restart the server.", 503);
  }

  let release: (() => Promise<void>) | undefined;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(115_000)]);
  try {
    const client = new OpenAI({maxRetries:0});
    const instructions = prompt?.trim() || DEFAULT_SYSTEM_PROMPT;
    const inputBytes = Buffer.byteLength(instructions) + input.reduce((n,m) => n + Buffer.byteLength(m.content), 0);
    if (inputBytes > limits.inputBytes) return error("Combined input exceeds 96,000 UTF-8 bytes.", 413);
    const budget = plan(instructions, input, maxOutputTokens, rates[model].window);
    if (!budget.fits) return error("Shorten the latest message or system prompt, or lower the output cap.", 400);
    // UTF-8 bytes bound text tokens conservatively, with room for message framing.
    let admission;
    try { admission = await acquire(inputBytes + 64 + input.length * 16 + maxOutputTokens); }
    catch { return error("Request limits are unavailable. Contact the server administrator.", 503); }
    if (!admission.release) return error(admission.denied || "Request limit reached.", 429);
    release = admission.release;
    let kept = input.slice(budget.skip);
    const generate = () => client.responses.create({
      model,
      reasoning: {effort: models[model].effort},
      max_output_tokens: maxOutputTokens,
      ...(sampling && { temperature, top_p: topP }),
      instructions,
      input: kept,
      truncation: "disabled",
      store: false,
      stream: true,
    }, { signal });

    // If our estimate was low, retry a rejected input with fewer whole exchanges.
    let events;
    for (;;) {
      try { events = await generate(); break; }
      catch (e) {
        if (!(e instanceof OpenAI.APIError && e.code === "context_length_exceeded") || kept.length < 3) throw e;
        kept = kept.slice(2 * Math.max(1, Math.ceil((kept.length - 1) / 8)));
      }
    }
    const source = events;
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (data: object) => controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
        let output = "";
        const estimatedInput = plan(instructions, kept, maxOutputTokens, rates[model].window).input;
        try {
          emit({type: "context", dropped: (input.length-kept.length)/2, estimatedInput});
          for await (const event of source) {
            if (event.type === "response.output_text.delta" || event.type === "response.refusal.delta") {
              output += event.delta;
              emit({type: "text", text: event.delta});
            } else if (event.type === "response.completed" || event.type === "response.incomplete" || event.type === "response.failed") {
              const u = event.response.usage;
              const capped = event.response.incomplete_details?.reason === "max_output_tokens";
              const status = event.type === "response.completed" ? "complete" : capped ? "capped" : "interrupted";
              emit({type:"end", status, usage: {model, reported:!!u, input:u?.input_tokens ?? estimatedInput,
                cached:u?.input_tokens_details?.cached_tokens ?? 0, output:u?.output_tokens ?? estimate(output),
                total:u?.total_tokens ?? estimatedInput + estimate(output)}});
              return;
            } else if (event.type === "error") break;
          }
          emit({type:"end", status:"interrupted"});
        } catch {
          if (!cancelled) emit({type:"end", status:"interrupted"});
        } finally {
          if (!cancelled) controller.close();
          await release?.();
        }
      },
      cancel() {
        cancelled = true;
        source.controller.abort();
      },
    });

    return new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
    });
  } catch (cause) {
    await release?.();
    if (cause instanceof OpenAI.APIError && cause.code === "context_length_exceeded") {
      return error("This conversation is too long for the model. Choose New chat or shorten the prompt.", 400);
    }
    if (cause instanceof OpenAI.APIError && cause.status === 401) {
      return error("OpenAI rejected the server API key. Update OPENAI_API_KEY and restart the chatbot.", 502);
    }
    if (cause instanceof OpenAI.APIError && (cause.status === 403 || cause.status === 404)) {
      return error("This API project cannot access the selected model. Choose another model in Settings.", 502);
    }
    if (cause instanceof OpenAI.APIError && cause.status === 429) {
      return error("OpenAI hit a usage limit. Check API quota or try again later.", 429);
    }
    return error("Could not get a reply. Check the server's API key, model access and connection.", 502);
  }
}
