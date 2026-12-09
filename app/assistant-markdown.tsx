import { useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import highlight from "rehype-highlight";

function CodeBlock({children}: {children?: ReactNode}) {
  const code = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState("Copy");
  return <div className="min-w-0">
    <button type="button" className="text-sm text-teal-800 underline" onClick={async () => {
      try { await navigator.clipboard.writeText(code.current?.textContent ?? ""); setStatus("Copied"); }
      catch { setStatus("Select code to copy"); }
    }}>{status}</button>
    <pre ref={code}>{children}</pre>
  </div>;
}
export default function AssistantMarkdown({text}: {text:string}) {
  return <div className="assistant-markdown">
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[highlight]} skipHtml
      components={{pre: ({children}) => <CodeBlock>{children}</CodeBlock>, img: ({alt}) => <span>{alt || "Image"}</span>}}>
      {text}
    </Markdown>
  </div>;
}
