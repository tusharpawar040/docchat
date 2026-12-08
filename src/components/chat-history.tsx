"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createConversation, deleteConversation, renameConversation } from "@/app/dashboard/chat-actions";

export type ConversationSummary = { id: string; title: string | null };
export type ReadyDocumentSummary = { id: string; title: string };

export function ChatHistory({
  conversations,
  readyDocuments,
  currentConversationId,
}: {
  conversations: ConversationSummary[];
  readyDocuments: ReadyDocumentSummary[];
  currentConversationId?: string;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function startNewChat() {
    setDrawerOpen(false);
    setSelectedDocumentIds([]);
    setError(null);
    setNewChatOpen(true);
  }

  function toggleDocument(id: string) {
    setSelectedDocumentIds((current) =>
      current.includes(id) ? current.filter((documentId) => documentId !== id) : [...current, id],
    );
  }

  function submitNewChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      await createConversation(selectedDocumentIds);
    });
  }

  function submitRename(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await renameConversation(id, editingTitle);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditingId(null);
      router.refresh();
    });
  }

  function removeConversation(id: string, title: string) {
    if (!window.confirm(`Delete “${title}” and its messages?`)) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteConversation(id);
      if (!result.ok) {
        setError("This conversation could not be deleted.");
        return;
      }
      if (currentConversationId === id) router.push("/dashboard");
      router.refresh();
    });
  }

  function renderConversationList() {
    return (
      <>
        {conversations.length === 0 ? (
          <p className="px-3 py-6 text-sm text-muted-foreground">No conversations yet. Start a chat with your documents.</p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Conversations">
            {conversations.map((conversation) => {
              const title = conversation.title?.trim() || "New chat";
              const active = currentConversationId === conversation.id;
              return (
                <li key={conversation.id} className={`rounded-lg px-2 py-2 ${active ? "bg-muted" : "hover:bg-muted/60"}`}>
                  {editingId === conversation.id ? (
                    <form onSubmit={(event) => submitRename(event, conversation.id)} className="flex flex-col gap-2">
                      <label className="sr-only" htmlFor={`rename-${conversation.id}`}>Conversation title</label>
                      <input
                        id={`rename-${conversation.id}`}
                        autoFocus
                        maxLength={80}
                        value={editingTitle}
                        onChange={(event) => setEditingTitle(event.currentTarget.value)}
                        className="min-w-0 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <div className="flex justify-end gap-1">
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditingId(null)}>Cancel</Button>
                        <Button type="submit" size="sm" disabled={isPending || !editingTitle.trim()}>Save</Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex items-center gap-1">
                      <Link
                        href={`/dashboard/chat/${conversation.id}`}
                        onClick={() => setDrawerOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className="min-w-0 flex-1 truncate rounded px-1 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title={title}
                      >
                        {title}
                      </Link>
                      <button
                        type="button"
                        aria-label={`Rename ${title}`}
                        title={`Rename ${title}`}
                        onClick={() => { setEditingId(conversation.id); setEditingTitle(title); setError(null); }}
                        className="rounded p-1.5 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${title}`}
                        title={`Delete ${title}`}
                        disabled={isPending}
                        onClick={() => removeConversation(conversation.id, title)}
                        className="rounded p-1.5 text-muted-foreground hover:bg-background hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  }

  function renderSidebarContents() {
    return (
      <>
        <div className="flex items-center justify-between gap-2 border-b p-4">
          <h2 className="font-semibold">Chat history</h2>
          <Button type="button" size="sm" onClick={startNewChat} aria-label="Start a new chat">
            <Plus aria-hidden="true" /> New chat
          </Button>
        </div>
        {error && <p className="mx-3 mt-3 rounded-md bg-destructive/10 p-2 text-sm text-destructive" role="alert">{error}</p>}
        <nav className="min-h-0 flex-1 overflow-y-auto p-2">{renderConversationList()}</nav>
      </>
    );
  }

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b p-3 md:hidden">
        <Button type="button" variant="outline" size="sm" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>
          Chat history
        </Button>
        <Button type="button" size="sm" onClick={startNewChat} aria-label="Start a new chat">
          <Plus aria-hidden="true" /> New chat
        </Button>
      </div>

      <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 flex-col border-r bg-background md:flex">
        {renderSidebarContents()}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDrawerOpen(false);
        }}>
          <aside role="dialog" aria-modal="true" aria-label="Chat history" className="fixed inset-y-0 left-0 flex w-[min(22rem,88vw)] flex-col bg-background shadow-xl">
            <div className="flex justify-end border-b p-2">
              <button type="button" aria-label="Close chat history" onClick={() => setDrawerOpen(false)} className="rounded p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X aria-hidden="true" />
              </button>
            </div>
            {renderSidebarContents()}
          </aside>
        </div>
      )}

      {newChatOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setNewChatOpen(false);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="new-chat-title" className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl border bg-background p-5 shadow-2xl sm:max-w-lg sm:rounded-2xl">
            <header className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 id="new-chat-title" className="text-lg font-semibold">Start a new chat</h2>
                <p className="mt-1 text-sm text-muted-foreground">Choose one or more ready documents.</p>
              </div>
              <button type="button" aria-label="Close new chat dialog" onClick={() => setNewChatOpen(false)} className="rounded p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X aria-hidden="true" />
              </button>
            </header>
            {readyDocuments.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No ready documents yet. Upload and process a PDF first.</p>
            ) : (
              <form onSubmit={submitNewChat}>
                <fieldset className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto">
                  <legend className="sr-only">Documents to include in this chat</legend>
                  {readyDocuments.map((document) => (
                    <label key={document.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-muted/50 focus-within:ring-2 focus-within:ring-ring">
                      <input type="checkbox" checked={selectedDocumentIds.includes(document.id)} onChange={() => toggleDocument(document.id)} className="size-4 accent-primary" />
                      <span className="min-w-0 truncate text-sm">{document.title}</span>
                    </label>
                  ))}
                </fieldset>
                <p className="mt-2 text-xs text-muted-foreground">{selectedDocumentIds.length} selected</p>
                {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
                <footer className="mt-5 flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setNewChatOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={isPending || selectedDocumentIds.length === 0}>
                    {isPending ? "Creating…" : "Create chat"}
                  </Button>
                </footer>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
