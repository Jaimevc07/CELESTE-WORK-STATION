import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openLink } from "../lib/api";

function CodeBlock(props: any) {
  const { children, className, node, ...rest } = props;
  const [copied, setCopied] = useState(false);
  const isBlock = /language-/.test(className || "") || String(children).includes("\n");
  if (!isBlock) return <code className="inline-code" {...rest}>{children}</code>;
  const lang = /language-(\w+)/.exec(className || "")?.[1];
  const text = extractText(children);
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{lang ?? "texto"}</span>
        <button
          className="ghost tiny"
          onClick={() => {
            navigator.clipboard.writeText(text.replace(/\n$/, ""));
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      <pre><code className={className} {...rest}>{children}</code></pre>
    </div>
  );
}

function extractText(node: any): string {
  if (node == null || node === false) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node.props) return extractText(node.props.children);
  return "";
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          code: CodeBlock,
          pre: ({ children }) => <>{children}</>,
          a: ({ href, children }) => (
            <a
              href={href}
              onClick={(e) => {
                e.preventDefault();
                if (href && /^https?:/.test(href)) openLink(href, openUrl);
              }}
            >
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
