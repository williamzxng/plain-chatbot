# Plain Chatbot

[Try the free demo](https://williamzxng.github.io/plain-chatbot/)

Plain Chatbot shows how an AI chat app works. The demo runs in your browser and uses scripted replies. You can try it without an account or an API key.

## Try it

1. Type **My favourite colour is green** and press **Send**.
2. Ask **What is my favourite colour?** to see how the chat uses an earlier message.
3. Ask **Show me a JavaScript example**, then use **Copy** to copy the code.

You can also save and rename chats, stop a reply, or ask for another version and compare the two.

## How the full app works

When you run the app on your computer, it sends your question to OpenAI. It includes earlier messages so you can ask follow-up questions. Your browser saves your chats, and the app can send relevant parts of other saved chats too.

The answer appears a few words at a time. In Settings, you can choose a model and give it instructions like “Explain things in one sentence.” The chat shows how many **tokens** it used and roughly what the reply cost. Tokens are small pieces of text, such as a word or part of a word.

## Run it on your computer

You need Node.js 24 or newer, a running copy of Redis or Valkey, and your own OpenAI API key. Redis or Valkey helps the app limit requests. OpenAI charges your account for real replies.

1. Download this project and open a terminal in its folder.
2. Run `npm ci` to install what the app needs.
3. Copy `.env.example` to `.env.local`. Put your key next to `OPENAI_API_KEY=`. Keep this file private.
4. Set `CHAT_REDIS_URL` to your Redis or Valkey address. The usual local address is `redis://127.0.0.1:6379`.
5. Run `npm run dev` and open [Plain Chatbot on your computer](http://127.0.0.1:3114/).
