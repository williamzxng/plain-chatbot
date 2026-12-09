import Chat from "./chat-loader";
import { defaultModel } from "./model-settings";

export const dynamic = "force-dynamic";

export default function Page() {
  return <Chat initialModel={defaultModel(process.env.OPENAI_MODEL)} />;
}
