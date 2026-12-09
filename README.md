# Plain Chatbot

[Try the free demo](https://williamzxng.github.io/plain-chatbot/)

Plain Chatbot shows how an AI chat app works. The demo runs in your browser and uses scripted replies. You can try it without an account or an API key.

## Try it

1. Type **My favourite colour is green** and press **Send**.
2. Ask **What is my favourite colour?** to see how the chat uses an earlier message.
3. Ask **Show me a JavaScript example**, then use **Copy** to copy the code.

## What I built and learnt

### Phase 1 — Basic setup

- **Project setup.** I set up Node.js, created a project folder, and used Codex to help edit and test the app. Next.js and TypeScript handle the app code. React and Tailwind CSS give the chat its layout and style.
- **First chat screen.** I built a text box, a Send button, and a place for the reply. This taught me how a message travels from the browser to my server and back.
- **API key and credits.** The server reads my key from a private file called `.env.local`. This keeps it out of the browser and GitHub. I learnt that running the app on my computer still uses OpenAI API credits when I ask for a real reply.

### Phase 2 — Core AI functionality

- **Live, streaming replies.** I tested the connection by sending a question through the local app and getting a real answer from OpenAI. Streaming lets the reader see the first words while the rest are still arriving.
- **Conversation history.** The app sends earlier messages with each follow-up. That’s how the model knows what “it” means when I ask “Can you explain it again?”
- **Instructions and models.** I can edit the system prompt to guide how the model answers, choose a model, and set a reply length limit. On models that support them, temperature changes how much answers vary, and top-p narrows the set of likely next words.
- **Tokens and cost.** Models read and write small pieces of text called tokens. The app shows token use for each reply and the whole chat. It uses the model’s prices to estimate cost. Sending a longer chat history can make even a short follow-up cost more.
- **Context window.** Each model can only fit so much text in one request. The app shows how much room the next request needs. When space runs low, it leaves out the oldest exchanges and keeps the system prompt and newest question.

### Phase 3 — Application functionality

- **Readable replies.** Markdown turns plain text into headings, lists, and code blocks. Code has coloured highlights and a Copy button so it’s easy to reuse.
- **Saved chats and sidebar.** Browser storage keeps chats after a refresh. The sidebar lets me start, find, rename, and delete chats. Saving history and choosing what to send are separate steps. The app can also send relevant snippets from other saved chats.
- **Waiting, stopping, and retrying.** The screen shows when a reply is on its way. If it stops early, the words already shown stay visible. I can retry a failed reply or generate another version and compare them.

## Run it on your computer

You need Node.js 24 or newer, a running copy of Redis or Valkey, and your own OpenAI API key. Redis or Valkey helps the app limit requests. OpenAI charges your account for real replies.

1. Download this project and open a terminal in its folder.
2. Run `npm ci` to install what the app needs.
3. Copy `.env.example` to `.env.local`. Put your key next to `OPENAI_API_KEY=`. Keep this file private.
4. Set `CHAT_REDIS_URL` to your Redis or Valkey address. The usual local address is `redis://127.0.0.1:6379`.
5. Run `npm run dev` and open [Plain Chatbot on your computer](http://127.0.0.1:3114/).
