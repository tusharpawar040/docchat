"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useChat } from "@ai-sdk/react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";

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

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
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
            return (
              <article key={message.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[90%] rounded-2xl px-4 py-3 sm:max-w-[80%] ${isUser ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                  <p className="mb-1 text-xs font-medium opacity-70">{isUser ? "You" : "Assistant"}</p>
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words text-sm">{text}</p>
                  ) : (
                    <div className="prose prose-sm max-w-none break-words text-foreground dark:prose-invert">
                      <ReactMarkdown>{text}</ReactMarkdown>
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
    </main>
  );
}
