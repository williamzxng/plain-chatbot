"use client";

import { useState, useEffect, useRef, useMemo, useSyncExternalStore } from "react";

import { DEFAULT_SYSTEM_PROMPT, MAX_PROMPT_LENGTH } from "./system-prompt";

import { defaults, models, isModel, defaultModel, type Model } from "./model-settings";

import { automaticTitle } from "./chat-title";
import { recall, withRecall, type Excerpt } from "./recall";
import ChatRow from "./chat-row";
import AssistantMarkdown from "./assistant-markdown";
import { cost, estimate, plan, rates, type Usage } from "./analytics";

import { fitHistory } from "./input-limits";
import {beginAttempt, contextHistory, selectedAnswer, versions, type Turn} from "./attempt";
import {renameSavedChat, readChat, prefix, initialChat, refreshChats, getChats, subscribeChats} from "./chat-store";

import {demoResponse} from "./demo-response";

export default function Chat({ initialModel, demo = false }: { initialModel: Model; demo?: boolean }) {
  const [initial] = useState(initialChat);
  const boot = initial.chat;
  const [model, setModel] = useState<Model>(defaultModel(boot?.model ?? initialModel));
  const [temperature, setTemperature] = useState<number>(boot?.temperature ?? defaults.temperature);
  const [topP, setTopP] = useState<number>(boot?.topP ?? defaults.topP);
  const [maxOutputTokens, setMaxOutputTokens] = useState<number>(boot?.maxOutputTokens ?? defaults.maxOutputTokens);
  const sampling = models[model].sampling;
  const [turns, setTurns] = useState<Turn[]>(boot?.turns ?? []);
  const [systemPrompt, setSystemPrompt] = useState<string>(boot?.systemPrompt ?? DEFAULT_SYSTEM_PROMPT);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  const history = useMemo(() => contextHistory(turns), [turns]);
  const attempts = turns.flatMap(t => [...(t.prior ?? []), t]);
  const records = attempts.flatMap(t => t.usage ? [t.usage] : []);
  const sum = (key: "input"|"output"|"cached"|"total") => records.reduce((n,u) => n+u[key], 0);

  const [id, setId] = useState(initial.id);
  const lastSnapshot = useRef({id: "", content: ""});
  const {list:saved, notice:storageNotice} = useSyncExternalStore(subscribeChats, getChats);
  const [notice, setNotice] = useState("");
  const [customTitle, setCustomTitle] = useState<string>(boot?.customTitle ?? "");
  const [search, setSearch] = useState("");
  const title = customTitle || automaticTitle(turns);
  const visibleChats = saved.filter(chat => chat.title.toLowerCase().includes(search.trim().toLowerCase()));
  const candidates = useMemo(() => {
    const items: Excerpt[] = [];
    for (const chat of saved) {
      if (chat.id === id) continue;
      try {
        const record = JSON.parse(localStorage.getItem(prefix + chat.id) || "null");
        for (const turn of [...(record?.turns ?? [])].reverse()) {
          if (typeof turn.question === "string" && turn.question.trim()) {
            items.push({title: chat.title.slice(0,100), text: turn.question.slice(0,1000)});
          }
        }
      } catch { continue; }
    }
    return items;
  }, [saved, id]);
  const draftExcerpts = draft.trim() ? recall(draft, candidates) : [];
  const instructions = systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT;
  const previewQuestion = withRecall(draft.trim(), draftExcerpts);
  const previewHistory = fitHistory(history, previewQuestion, instructions);
  const preview = plan(instructions, [...previewHistory.messages, {role:"user", content:previewQuestion}], maxOutputTokens, rates[model].window);

  function openChat(key: string) {
    const chat = readChat(key);
    const {turns, systemPrompt, temperature, topP, maxOutputTokens} = chat;
    const model = defaultModel(chat.model);
    lastSnapshot.current = {id: key, content: JSON.stringify({
      customTitle: typeof chat.customTitle === "string" ? chat.customTitle : "",
      turns, model, systemPrompt, temperature, topP, maxOutputTokens,
    })};
    setCustomTitle(typeof chat.customTitle === "string" ? chat.customTitle : "");
    setTurns(chat.turns);
    setModel(model);
    setSystemPrompt(chat.systemPrompt);
    setTemperature(chat.temperature);
    setTopP(chat.topP);
    setMaxOutputTokens(chat.maxOutputTokens);
    setDraft("");
    setId(key);
  }

  useEffect(() => {
    if (initial.chat) {
      const {customTitle = "", turns, systemPrompt, temperature, topP, maxOutputTokens} = initial.chat;
      lastSnapshot.current = {id:initial.id, content:JSON.stringify({customTitle, turns, model:defaultModel(initial.chat.model), systemPrompt, temperature, topP, maxOutputTokens})};
    }
    refreshChats();
  }, [initial]);

  useEffect(() => {
    if (!id || pending) return;
    try {
      localStorage.setItem("plain-chat.v1.active", id);
      const record = {customTitle, turns, model, systemPrompt, temperature, topP, maxOutputTokens};
      const content = JSON.stringify(record);
      if (lastSnapshot.current.id === id && lastSnapshot.current.content === content) return;
      const modifiedAt = Date.now();
      localStorage.setItem(prefix + id, JSON.stringify({...record, title, modifiedAt}));
      lastSnapshot.current = {id, content};
      refreshChats();
    } catch {
      refreshChats("Could not save this chat. Browser storage may be full or disabled.");
    }
  }, [id, title, customTitle, turns, model, systemPrompt, temperature, topP, maxOutputTokens, pending]);

  function newChat() {
    setSearch("");
    setCustomTitle("");
    setTurns([]);
    setDraft("");
    setModel(initialModel);
    setSystemPrompt(DEFAULT_SYSTEM_PROMPT);
    setTemperature(defaults.temperature);
    setTopP(defaults.topP);
    setMaxOutputTokens(defaults.maxOutputTokens);
    setId(crypto.randomUUID());
  }

  function renameChat(key: string, name: string) {
    if (key === id) { setCustomTitle(name); return; }
    try {
      renameSavedChat(key, name);
    } catch { setNotice("Could not rename this chat."); }
  }

  function deleteChat(key: string, chatTitle: string) {
    if (pending || !window.confirm(`Delete “${chatTitle}” from this browser? This cannot be undone.`)) return;
    try {
      localStorage.removeItem(prefix + key);
      refreshChats();
      if (key !== id) return;
      const next = getChats().list[0];
      if (next) openChat(next.id); else newChat();
    } catch { setNotice("Could not delete this chat."); }
  }

  async function send(question: string, replaceLatest = false) {
    if (!question || !id || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;

    const {preceding, turn} = beginAttempt(turns, question, replaceLatest);
    const excerpts = recall(question, candidates);
    const fitted = fitHistory(contextHistory(preceding), withRecall(question, excerpts), instructions);
    const messages = [...fitted.messages, {role:"user", content:question}];

    setTurns([...preceding, turn]);
    if (!replaceLatest) setDraft("");
    setPending(true);
    let status: Turn["status"];
    let reply = "";
    let estimatedInput: number | undefined;
    let dropped = fitted.dropped;
    let usage: Usage | undefined;
    const timeout = AbortSignal.timeout(120_000);
    try {
      const signal = AbortSignal.any([timeout, controller.signal]);
      const response = demo ? demoResponse(messages, excerpts.map(e => e.text), plan(instructions, [...fitted.messages, {role:"user",content:withRecall(question, excerpts)}], maxOutputTokens, rates[model].window).input, model, signal) : await fetch("/api/chat", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages, excerpts, systemPrompt, model, maxOutputTokens, ...(sampling && { temperature, topP }) }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(typeof data?.error === "string" ? data.error : "The chat server could not complete this request. Try again.");
      }
      if (!response.body) throw new Error("The server returned no response body.");

      // Decode across chunk boundaries so characters such as é and 👋 stay intact.
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.type === "context") {
            estimatedInput = event.estimatedInput;
            dropped = fitted.dropped + event.dropped;
          } else if (event.type === "text") reply += event.text;
          else if (event.type === "end") {
            usage = event.usage;
            status = event.status;
          }
        }
        setTurns([...preceding, { ...turn, reply, dropped, usage }]);
      }
      if (!status || status === "interrupted") throw new Error("The model stream ended early.");
      if (status === "capped" && !reply.trim()) throw new Error("The output limit was reached before visible text. Increase the cap and retry.");
      if (!reply.trim()) throw new Error("No text was returned. Try increasing the output token limit.");
      setTurns([...preceding, {...turn, reply, dropped, usage, status}]);
    } catch (cause) {
      let error = cause instanceof Error ? cause.message : "Could not contact the chat server.";
      if (controller.signal.aborted) error = "Reply stopped.";
      else if (timeout.aborted) error = "The reply timed out. Try again or request a shorter answer.";
      else if (reply) error = "The reply was interrupted. The partial text is shown above.";
      else if (cause instanceof TypeError) error = "Could not reach the chat server. Check your connection and try again.";
      else if (cause instanceof SyntaxError) error = "The chat server returned an unreadable reply. Try again.";
      if (!usage && estimatedInput !== undefined) {
        const output = estimate(reply);
        usage = {model, reported:false, input:estimatedInput, cached:0, output, total:estimatedInput+output};
      }
      setTurns([...preceding, { ...turn, reply, error, dropped, usage, status:controller.signal.aborted ? "stopped" : status ?? "interrupted" }]);
    } finally {
      activeRequest.current = null;
      setPending(false);
    }
  }

  return (
    <div className="studio-shell min-h-screen md:grid md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-4 border-b border-stone-200 bg-stone-100 p-4 md:sticky md:top-0 md:h-screen md:border-r">
        <p className="text-xl font-semibold tracking-tight text-stone-900">Plain Chatbot</p>
        {demo && <p className="text-sm text-teal-800">Demo · simulated replies</p>}
        <button type="button" disabled={!id || pending} onClick={newChat}
          className="new-chat-button">
          + New chat
        </button>
        <input type="search" aria-label="Search chat titles" placeholder="Search chats" value={search}
          onChange={e => setSearch(e.target.value)} className="min-w-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
        <nav aria-label="Chat history" className="max-h-40 overflow-y-auto md:max-h-none">
          <h2 className="mb-2 px-2 text-sm font-medium text-stone-600">Chats</h2>
          {!id && <p role="status" className="px-2 text-sm">Loading chats…</p>}
          {search && !visibleChats.length && <p className="px-2 text-sm">No matching chats.</p>}
          {visibleChats.map(chat => (
            <ChatRow key={chat.id} title={chat.title} active={chat.id === id} disabled={pending}
              onOpen={() => {
                try { openChat(chat.id); } catch { setNotice("Could not open that conversation."); }
              }}
              onRename={name => renameChat(chat.id, name)} onDelete={() => deleteChat(chat.id, chat.title)} />
          ))}
        </nav>
      </aside>
      <main className="chat-workspace mx-auto w-full min-w-0">
      <h1 className="conversation-title">{!turns.length && !customTitle ? "What’s on your mind?" : title}</h1>
      {(notice || storageNotice) && <p role="status" className="text-amber-800">{notice || storageNotice}</p>}
      <section aria-label="Chat controls" className="pinned-controls">
      <section aria-label="Chat usage" className="usage-card">
        <div className="usage-overview">
          <div aria-label="Next request context" role="group" className="context-preview">
            <h2>Next request</h2>
            <p><strong>~{preview.input.toLocaleString()}</strong> input tokens</p>
            <progress aria-label="Estimated context usage after trimming" max={rates[model].window} value={preview.input + maxOutputTokens} />
            <small>{((preview.input + maxOutputTokens) / rates[model].window * 100).toFixed(2)}% of context reserved</small>
          </div>
          <div className="usage-to-date">
            <h2>{demo ? "Simulated usage" : "This conversation"}</h2>
            <p><strong>{sum("total").toLocaleString()}</strong> tokens used</p>
            <small>Est. cost <span className="tabular-nums">USD ${records.reduce((n,u)=>n+cost(u),0).toFixed(6)}</span></small>
          </div>
        </div>
        <details name="chat-inspector" className="request-details"><summary>Usage details</summary>
          <div className="request-list">
            <p>Next request: {preview.input.toLocaleString()} estimated input + {maxOutputTokens.toLocaleString()} reserved output of {rates[model].window.toLocaleString()} tokens. Oldest turns to omit: {previewHistory.dropped + preview.skip/2}.</p>
            <p>Conversation: {sum("input").toLocaleString()} input ({sum("cached").toLocaleString()} cached) · {sum("output").toLocaleString()} output.</p>
          <small>{records.some(u=>!u.reported) ? "Includes estimated usage. Hidden reasoning and cache discounts may be missing." : "Token totals use API-reported usage."} Requests without measurements are excluded.</small>
            {!attempts.length && <small>Send a message to see its token usage here.</small>}
            <ol className="divide-y divide-stone-200 text-sm">
              {attempts.map((t,i) => <li key={i} className="space-y-1 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><b>Request {i+1}</b>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs text-stone-700">{t.usage ? t.usage.reported ? "API reported" : "Estimated" : pending && i === attempts.length-1 ? "Pending" : "Usage unavailable"}</span></div>
                {t.usage && <><p>{t.usage.model} · {t.usage.total.toLocaleString()} tokens · est. USD ${cost(t.usage).toFixed(6)}</p>
                  <small>{t.usage.input} input ({t.usage.cached} cached) · {t.usage.output} output</small></>}
                <small>{t.dropped ?? 0} old turns omitted</small>
              </li>)}
            </ol>
            </div>
          </details>
      </section>
      <details name="chat-inspector" className="chat-panel">
        <summary><span>Settings</span><small>{model}</small></summary>
        <div className="panel-body">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="system-prompt" className="font-medium">System prompt</label>
              <button type="button" onClick={() => setSystemPrompt(DEFAULT_SYSTEM_PROMPT)} className="text-xs font-medium text-teal-800 hover:underline">Reset to default</button>
            </div>
            <textarea id="system-prompt" rows={3} value={systemPrompt} maxLength={MAX_PROMPT_LENGTH}
              onChange={e => setSystemPrompt(e.target.value)} aria-describedby="prompt-help" />
            <small id="prompt-help">Set the tone and format of your next reply. Leave blank to use the tutor prompt.</small>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="panel-field">Model
              <select value={model} onChange={e => { if (isModel(e.target.value)) setModel(e.target.value); }}>
                {Object.keys(models).map(id => <option key={id}>{id}</option>)}
              </select>
              <small>{models[model].description}</small>
            </label>
            <label className="panel-field">Maximum output tokens
              <select value={maxOutputTokens} onChange={e => setMaxOutputTokens(Number(e.target.value))}>
                {[16, 64, 256, 1024, 4096].map(n => <option key={n} value={n}>{n.toLocaleString()}</option>)}
              </select>
              <small>Includes reasoning tokens. Shorter limits can cut a reply short.</small>
            </label>
          </div>
          <section aria-label="Sampling controls" className="panel-inset">
            <small>{sampling ? "Change one slider at a time to compare results." : "Choose gpt-5.4 to adjust temperature and top-p."}</small>
            <fieldset disabled={!sampling} className="mt-2 grid grid-cols-2 gap-4 disabled:opacity-60">
              <label className="panel-field"><span>Temperature <output>{sampling ? temperature.toFixed(1) : "—"}</output></span>
                <input type="range" min="0" max="2" step="0.1" value={temperature} onChange={e => setTemperature(Number(e.target.value))} />
                <small>Higher values give replies more variety.</small>
              </label>
              <label className="panel-field"><span>Top-p <output>{sampling ? topP.toFixed(2) : "—"}</output></span>
                <input type="range" min="0.01" max="1" step="0.01" value={topP} onChange={e => setTopP(Number(e.target.value))} />
                <small>Lower values narrow the choice of next tokens.</small>
              </label>
            </fieldset>
          </section>

        </div>
      </details>
      </section>
      {preview.near && <p role="status" className="mt-3 text-amber-800">This request could use over 80% of the context window. Older turns may be omitted.</p>}
      <section aria-label="Messages" className="transcript">
        {turns.map((turn, index) => {
          const answers = versions(turn);
          const position = turn.selectedVersion ?? answers.length - 1;
          const answer = selectedAnswer(turn);
          const select = (version: number) => setTurns(items => items.map((item,i) => i === index ? {...item, selectedVersion:version} : item));
          return (
          <article key={index} className="conversation-turn">
            <div className="user-message"><span className="sr-only">You: </span><p className="whitespace-pre-wrap">{turn.question}</p></div>
            {(answer.reply || !answer.error) && <div className="assistant-message"><span className="sr-only">Assistant: </span>
              {answer.reply ? <AssistantMarkdown text={answer.reply} /> : <p className="text-stone-600">Waiting for a reply…</p>}
            </div>}
            {answer.status === "capped" && answer.reply && <p role="status">Output limit reached. Increase the cap for a longer reply.</p>}
            {answers.length > 1 && <div role="group" aria-label="Reply versions" className="mr-3 inline-flex items-center gap-1 text-sm text-stone-600">
              <button type="button" aria-label="Previous version" disabled={pending || position === 0}
                className="size-8 rounded-md hover:bg-stone-100 disabled:opacity-30" onClick={() => select(position-1)}>‹</button>
              <span aria-live="polite" className="tabular-nums">{position+1} / {answers.length}</span>
              <button type="button" aria-label="Next version" disabled={pending || position === answers.length-1}
                className="size-8 rounded-md hover:bg-stone-100 disabled:opacity-30" onClick={() => select(position+1)}>›</button>
            </div>}
            {index === turns.length - 1 && !pending && !answer.error && <button type="button"
              onClick={() => send(turn.question, true)} className="reply-action">Regenerate</button>}
            {answer.error && <div className="rounded-lg bg-red-50 p-3 text-red-800">
              <p role="alert">{answer.error}</p>
              {index === turns.length - 1 && <button type="button" disabled={pending}
                onClick={() => send(turn.question, true)} className="mt-2 font-medium underline">Retry message</button>}
            </div>}
          </article>
        );})}
      </section>
      <p role="status" className="mb-2 text-sm text-teal-800">
        {pending && (turns.at(-1)?.reply ? "Receiving reply…" : "Sending message…")}
      </p>
      {pending && <button type="button" onClick={() => activeRequest.current?.abort()} className="text-teal-800 underline">Stop</button>}
      {demo && <div className="mb-3 flex flex-wrap gap-2" aria-label="Example prompts">
        {["My favourite colour is blue", "What is my favourite colour?", "Show me a JavaScript example"].map(example =>
          <button key={example} disabled={pending} onClick={() => setDraft(example)} className="rounded-lg border border-stone-300 px-3 py-1 text-sm">{example}</button>)}
      </div>}
      <form className="composer" onSubmit={event => { event.preventDefault(); void send(draft.trim()); }}>
        <label htmlFor="message" className="sr-only">Your message</label>
        <div className="flex items-center gap-2">
          <input id="message" className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2" placeholder="Write a message…" maxLength={4000} value={draft} onChange={e => setDraft(e.target.value)} />
          <button className="rounded-lg bg-teal-800 px-5 text-white disabled:opacity-50" disabled={!id || pending || !draft.trim()}>{pending ? "Sending…" : "Send"}</button>
        </div>
      </form>
      </main>
    </div>
  );
}
