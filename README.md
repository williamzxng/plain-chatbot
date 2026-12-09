# Plain Chatbot

A local-first chat app for learning how an LLM application works. Chat with an OpenAI model, watch its answer stream in, and inspect the tokens and estimated cost of each request. The interface uses Next.js, React, TypeScript and Tailwind CSS.

## What you can do

- Create, search, rename and delete conversations saved in your browser.
- Stop a reply, retry a failed request, or regenerate an answer and switch between versions.
- Set the system prompt, model and output limit. Adjust temperature and top-p on supported models.
- Read Markdown replies with highlighted code blocks and one-click copying.
- See the upcoming request’s context usage and the conversation’s cumulative token and cost estimates.

## How a message becomes a reply

1. The browser combines your question with earlier turns. It also selects relevant snippets from your other locally saved chats to send to OpenAI.
2. The Next.js route at `/api/chat` validates the request and checks shared limits in Redis or Valkey. The OpenAI key stays on the server.
3. The server reserves space for the reply, trims old turns if needed, then sends the instructions, conversation and model settings through the native OpenAI Responses API.
4. As text arrives, the server streams it back to the interface. The browser saves the result and updates analytics using provider usage when available.

The [interactive GitHub Pages demo](https://williamzxng.github.io/plain-chatbot/) runs entirely in your browser. Try the colour-memory and JavaScript examples. Replies are scripted, usage is estimated, and no API charges occur. Model and sampling controls illustrate the local app. Rebuild the static site with `sh scripts/build-demo.sh`. To generate real replies, run the full app locally with your own API key. OpenAI API usage is billed to that key.

## Configure and run

Use Node 24 or newer. Run `npm ci`, copy `.env.example` to `.env.local` without overwriting existing credentials, and supply each setting below. For a local single-machine setup, a loopback Redis or Valkey process is sufficient.

| Server environment variable | Purpose |
| --- | --- |
| OPENAI_API_KEY | OpenAI project credential with access to the selected models. |
| OPENAI_MODEL | Optional default. Defaults to gpt-5.4. |
| CHAT_ORIGIN | Exact browser origin with scheme and port, without a trailing slash. Use http://127.0.0.1:3114 locally. |
| CHAT_REDIS_URL | Redis-compatible connection URL. For example, redis://127.0.0.1:6379 locally. |
| CHAT_REQUESTS_PER_MINUTE | Positive integer admissions per rolling 60 seconds across the workspace. |
| CHAT_CONCURRENT | Positive integer maximum in-flight generations across the workspace. |
| CHAT_TOKENS_PER_DAY | Positive integer conservative reservation budget per UTC day. |

Run `npm run dev` and open http://127.0.0.1:3114. For a production build run `npm run build` followed by `npm start`. Both commands bind to the loopback interface.

### Sharing on GitHub

Share the source and the blank .env.example template. Each person who clones the project supplies their own OpenAI API key and local Redis-compatible store. For a local store using the standard port, set CHAT_REDIS_URL to redis://127.0.0.1:6379 (include the Redis password if configured). Browser chats live in that person's browser profile. Git ignores .env.local, the .local-chat store and the generated build. Public hosting of the API requires a separate access and spending policy. Keep this local server off public tunnels and reverse proxies.

### Request enforcement

The route checks the local Host and browser Origin before reading requests. Missing quota settings or an unavailable store prevent generation. A single atomic Redis script checks the rate, expiring concurrency lease and daily budget together. Normal completion, cancellation and failure release the lease. Crashed workers' leases expire after 150 seconds, beyond the 115-second server request timeout. The daily reservation uses UTF-8 input bytes plus framing allowance and the requested output cap. Reservations remain charged on short or failed generations. This conservative admission budget is separate from the UI's reported token counts and estimated USD charges.

### Request limits

JSON bodies are read incrementally up to 192 KiB. Limits include 101 alternating messages, 4,000 characters per user message, 32,000 per assistant message, 4,000 for instructions, four recall excerpts of up to 1,000 characters each, and 96,000 UTF-8 bytes of total input including instructions and recall. Output is capped at 4,096 tokens per request. Invalid settings return 400; size limits return 413. The native SDK retries only explicit context rejections through the application's whole-exchange trimming logic.

## Models and analytics

| Selectable model | Context window | Provider maximum output | Reasoning configuration | USD per million input / cached input / output |
| --- | ---: | ---: | --- | --- |
| GPT-5.4 mini | 400,000 | 128,000 | low, sampling controls disabled | 0.75 / 0.075 / 4.50 |
| GPT-5.4 | 1,050,000 | 128,000 | none, temperature and top-p available | 2.50 / 0.25 / 15.00 |

Standard text rates checked December 9, 2026. The app's input ceiling stays below the GPT-5.4 long-context pricing threshold. Earlier chats open with a supported model and retain their historical model IDs, usage and pricing. See the official [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini), [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4) and [parameter compatibility](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-5.4) documentation.

The o200k_base tokenizer estimates text sizes with a framing allowance. The server reserves output room, trims whole oldest exchanges and retries provider context-length rejections if another exchange can be dropped. Reported usage includes any reasoning tokens. Estimated usage counts available text when a stream ends without provider usage; requests with no measurements remain unavailable. Analytics price cached input separately and retain earlier attempts when a reply is replaced.

## Conversation controls

Stop preserves partial text. Later prompts exclude stopped or interrupted replies. Retry and Regenerate reuse the most recent question and preceding history with the current settings. A capped reply is labelled, including when the reasoning budget leaves no visible answer. Code blocks support highlighting and copying. Delete chat asks for confirmation and removes its local record and recall source. Previously generated answers in other conversations remain part of those transcripts. Cross-chat recall automatically sends relevant snippets from earlier user messages in other saved chats to OpenAI when a match is found.

## Verification

Run `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` and `npm audit`. With a local Valkey binary and Chromium installed, run `npm run test:browser` after the production build. Set VALKEY_SERVER and CHROME_BIN to their absolute executable paths if needed. The suite opens an isolated browser profile and launches an ephemeral production app, temporary local Valkey and simulated OpenAI SSE endpoint. It overrides the provider key and URL, uses synthetic conversations, and cleans up its processes.
