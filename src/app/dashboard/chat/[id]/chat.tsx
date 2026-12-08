"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useChat } from "@ai-sdk/react";
import ReactMarkdown from "react-markdown";
import type { CitationSource } from "@/app/dashboard/chat-actions";
import { getCitationSources } from "@/app/dashboard/chat-actions";
import { getDocumentUrl } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { PdfViewer } from "@/components/pdf-viewer";

type MarkdownNode = {
  type: string;
  value?: string;
  url?: string;
  children?: MarkdownNode[];
};

function remarkCitationReferences() {
  return (tree: MarkdownNode) => {
    function visit(node: MarkdownNode) {
    if (node.type === "link" || node.type === "inlineCode" || node.type === "code") return;
    if (!node.children) return;

    node.children = node.children.flatMap((child) => {
      if (child.type !== "text" || typeof child.value !== "string") {
        visit(child);
        return [child];
      }

      const result: MarkdownNode[] = [];
      const pattern = /\[(\d+)\]/g;
      let lastIndex = 0;
      for (const match of child.value.matchAll(pattern)) {
        const start = match.index ?? 0;
        if (start > lastIndex) result.push({ type: "text", value: child.value.slice(lastIndex, start) });
        result.push({
          type: "link",
          url: `citation-ref:${match[1]}`,
          children: [{ type: "text", value: match[0] }],
        });
        lastIndex = start + match[0].length;
      }
      if (lastIndex < child.value.length) result.push({ type: "text", value: child.value.slice(lastIndex) });
      return result.length > 0 ? result : [child];
    });
  }

  visit(tree);
};
}

function extractCitationIndices(text: string): number[] {
  return Array.from(new Set(Array.from(text.matchAll(/\[(\d+)\]/g), (match) => Number(match[1]))))
    .filter((index) => Number.isSafeInteger(index) && index > 0);
}

const starterQuestions = [
  "What are the main ideas in these documents?",
  "Summarize the key findings.",
  "What should I know from these documents?",
];

export function Chat({
  conversationId,
  title,
  documentTitles,
  allDocuments,
  initialMessages,
}: {
  conversationId: string;
  title: string;
  documentTitles: string[];
  allDocuments: boolean;
  initialMessages: UIMessage[];
}) {
  const [input, setInput] = useState("");
  const [chatTitle, setChatTitle] = useState(title);
  const [sourcesByMessage, setSourcesByMessage] = useState<Record<string, CitationSource[]>>({});
  const requestedSourceMessages = useRef(new Set<string>());
  const [selectedSource, setSelectedSource] = useState<CitationSource | null>(null);
  const [signedUrl, setSignedUrl] = useState<{ chunkId: string; url: string } | null>(null);
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<{ chunkId: string; message: string } | null>(null);
  const signedUrlRefreshes = useRef(0);
  const citationPanelRef = useRef<HTMLElement>(null);
  const selectedChunkId = selectedSource?.chunkId;
  const selectedDocumentId = selectedSource?.documentId;
  const endOfMessages = useRef<HTMLDivElement>(null);
  const transport = useMemo(
    () => new DefaultChatTransport({ api: "/api/chat", body: { conversationId } }),
    [conversationId],
  );
  const { messages, sendMessage, status, stop, error, regenerate, clearError } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport,
  });
  const isStreaming = status === "submitted" || status === "streaming";

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  useEffect(() => {
    if (status !== "ready") return;
    for (const message of messages) {
      if (message.role !== "assistant" || requestedSourceMessages.current.has(message.id)) continue;
      requestedSourceMessages.current.add(message.id);
      void getCitationSources(message.id)
        .then((sources) => setSourcesByMessage((current) => ({ ...current, [message.id]: sources })))
        .catch(() => setSourcesByMessage((current) => ({ ...current, [message.id]: [] })));
    }
  }, [messages, status]);

  useEffect(() => {
    if (!selectedSource) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = citationPanelRef.current;
    const getFocusable = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? []);
    getFocusable()[0]?.focus();

    function trapFocus(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedSource(null);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", trapFocus);
    return () => {
      document.removeEventListener("keydown", trapFocus);
      previousFocus?.focus();
    };
  }, [selectedSource]);

  useEffect(() => {
    if (!selectedChunkId || !selectedDocumentId) return;

    let cancelled = false;
    signedUrlRefreshes.current = 0;
    void getDocumentUrl(selectedDocumentId)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) setSignedUrl({ chunkId: selectedChunkId, url: result.url });
        else setUrlError({ chunkId: selectedChunkId, message: result.error });
      })
      .catch(() => {
        if (!cancelled) {
          setUrlError({ chunkId: selectedChunkId, message: "A link for this document could not be created." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedChunkId, selectedDocumentId]);

  async function refreshSignedUrl() {
    if (!selectedSource) return;
    if (signedUrlRefreshes.current >= 1) {
      setUrlError({
        chunkId: selectedSource.chunkId,
        message: "The PDF link expired or could not be loaded. Please close and reopen this citation to try again.",
      });
      setSignedUrl(null);
      return;
    }
    signedUrlRefreshes.current += 1;
    setUrlLoading(true);
    setUrlError(null);
    try {
      const result = await getDocumentUrl(selectedSource.documentId);
      if (result.ok) setSignedUrl({ chunkId: selectedSource.chunkId, url: result.url });
      else setUrlError({ chunkId: selectedSource.chunkId, message: result.error });
    } catch {
      setUrlError({ chunkId: selectedSource.chunkId, message: "A link for this document could not be created." });
    } finally {
      setUrlLoading(false);
    }
  }

  function sendQuestion(question: string) {
    const text = question.trim();
    if (!text || status !== "ready") return;
    if (chatTitle === "New chat") setChatTitle(text.slice(0, 60));
    clearError();
    sendMessage({ text });
    setInput("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendQuestion(input);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendQuestion(input);
    }
  }

  const documentDescription = allDocuments
    ? "All ready documents"
    : documentTitles.length > 0
      ? documentTitles.join(", ")
      : "No ready documents";
  const currentSignedUrl = selectedSource && signedUrl?.chunkId === selectedSource.chunkId ? signedUrl.url : null;
  const currentUrlError = selectedSource && urlError?.chunkId === selectedSource.chunkId ? urlError.message : null;
  const isUrlLoading = Boolean(selectedSource && !currentSignedUrl && !currentUrlError) || urlLoading;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col px-4 py-5 sm:px-6">
      <header className="mb-5 border-b pb-4">
        <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to dashboard
        </Link>
        <div className="mt-3">
          <h1 className="text-xl font-semibold">{chatTitle}</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground" title={documentDescription}>
            Chat covers: {documentDescription}
          </p>
        </div>
      </header>

      <section className="flex flex-1 flex-col gap-4 pb-5" aria-label="Conversation" aria-live="polite">
        {messages.length === 0 ? (
          <div className="my-auto flex flex-col items-center gap-5 py-10 text-center">
            <div>
              <h2 className="text-lg font-medium">Ask about your documents</h2>
              <p className="mt-1 text-sm text-muted-foreground">Answers are based on the documents in this chat.</p>
            </div>
            <div className="flex max-w-xl flex-wrap justify-center gap-2">
              {starterQuestions.map((question) => (
                <Button key={question} type="button" variant="outline" onClick={() => sendQuestion(question)} disabled={isStreaming}>
                  {question}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const text = message.parts
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("");
            const isUser = message.role === "user";
            const messageSources = sourcesByMessage[message.id] ?? [];
            const sourcesByIndex = new Map(messageSources.map((source) => [source.index, source]));
            const citedSources = extractCitationIndices(text)
              .map((index) => sourcesByIndex.get(index))
              .filter((source): source is CitationSource => source !== undefined);
            const markdownComponents = {
              a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
                if (href?.startsWith("citation-ref:")) {
                  const index = Number(href.slice("citation-ref:".length));
                  const source = sourcesByIndex.get(index);
                  if (!source) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => setSelectedSource(source)}
                      aria-label={`Open source ${source.index}: ${source.documentTitle}, page ${source.pageNumber}`}
                      className="mx-0.5 inline-flex translate-y-[-0.15em] items-center rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 align-baseline text-[0.7em] font-semibold leading-none text-primary hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {children}
                    </button>
                  );
                }
                return <a href={href} className="text-primary underline underline-offset-2">{children}</a>;
              },
            };
            return (
              <article key={message.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[90%] rounded-2xl px-4 py-3 sm:max-w-[80%] ${isUser ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                  <p className="mb-1 text-xs font-medium opacity-70">{isUser ? "You" : "Assistant"}</p>
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words text-sm">{text}</p>
                  ) : (
                    <div className="prose prose-sm max-w-none break-words text-foreground dark:prose-invert">
                      <ReactMarkdown remarkPlugins={[remarkCitationReferences]} components={markdownComponents}>{text}</ReactMarkdown>
                    </div>
                  )}
                  {!isUser && citedSources.length > 0 && (
                    <div className="mt-3 border-t border-border/70 pt-2">
                      <p className="mb-1 text-xs font-semibold text-muted-foreground">Sources</p>
                      <div className="flex flex-wrap gap-1.5">
                        {citedSources.map((source) => (
                          <button
                            key={`${source.index}-${source.chunkId}`}
                            type="button"
                            onClick={() => setSelectedSource(source)}
                            className="rounded-full border bg-background/70 px-2 py-1 text-left text-xs text-foreground hover:border-primary/50 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          >
                            <span className="font-semibold text-primary">[{source.index}]</span> {source.documentTitle}, p. {source.pageNumber}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
        {status === "submitted" && (
          <div className="flex justify-start" role="status" aria-label="Assistant is thinking">
            <div className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">Thinking…</div>
          </div>
        )}
        <div ref={endOfMessages} />
      </section>

      {error && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
          <span>{error.message || "Sorry, your message could not be completed. Please try again."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => { clearError(); void regenerate(); }}>
            Retry
          </Button>
        </div>
      )}

      <form onSubmit={submit} className="flex items-end gap-2 border-t pt-4">
        <label className="sr-only" htmlFor="chat-message">Your message</label>
        <textarea
          id="chat-message"
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about your documents…"
          rows={2}
          maxLength={4000}
          disabled={isStreaming}
          className="min-h-12 flex-1 resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        />
        {isStreaming ? (
          <Button type="button" variant="outline" onClick={() => stop()}>Stop</Button>
        ) : (
          <Button type="submit" disabled={!input.trim() || status !== "ready"}>Send</Button>
        )}
      </form>
      <p className="mt-2 text-center text-xs text-muted-foreground">Enter to send · Shift+Enter for a new line</p>

      {selectedSource && (
        <div className="fixed inset-0 z-50 bg-black/40" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedSource(null);
        }}>
          <aside
            ref={citationPanelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="citation-panel-title"
            className="fixed inset-x-0 bottom-0 flex max-h-[94dvh] flex-col overflow-hidden rounded-t-2xl border bg-background shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[min(58rem,90vw)] sm:rounded-none sm:border-l sm:border-t-0"
          >
            <header className="flex shrink-0 items-start justify-between gap-4 border-b px-4 py-3 sm:px-6">
              <div className="min-w-0">
                <h2 id="citation-panel-title" className="truncate font-semibold">{selectedSource.documentTitle}</h2>
                <p className="text-sm text-muted-foreground">Page {selectedSource.pageNumber}</p>
              </div>
              <button type="button" onClick={() => setSelectedSource(null)} aria-label="Close citation panel" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Close</button>
            </header>
            <div className="shrink-0 border-b px-4 py-3 sm:px-6">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cited passage</p>
              <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">{selectedSource.content}</p>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-5">
              {isUrlLoading && <p role="status" className="py-8 text-center text-sm text-muted-foreground">Opening document…</p>}
              {currentUrlError && (
                <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center text-sm">
                  <p>{currentUrlError}</p>
                  <button type="button" onClick={() => { signedUrlRefreshes.current = 0; void refreshSignedUrl(); }} className="rounded border px-3 py-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Retry</button>
                </div>
              )}
              {currentSignedUrl && !isUrlLoading && (
                <PdfViewer
                  key={`${selectedSource.chunkId}-${currentSignedUrl}`}
                  signedUrl={currentSignedUrl}
                  pageNumber={selectedSource.pageNumber}
                  passage={selectedSource.content}
                  onError={() => void refreshSignedUrl()}
                />
              )}
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
