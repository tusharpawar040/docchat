import { and, asc, desc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import type { UIMessage } from "ai";
import { db } from "@/db";
import { conversations, documents, messages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { ChatHistory } from "@/components/chat-history";
import { Chat } from "./chat";

async function ChatContent({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [conversation] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, user.id)))
    .limit(1);
  if (!conversation) notFound();

  const ownedDocuments = await db
    .select({ id: documents.id, title: documents.title, status: documents.status })
    .from(documents)
    .where(eq(documents.userId, user.id));
  const readyDocuments = ownedDocuments
    .filter((document) => document.status === "ready")
    .map(({ id, title }) => ({ id, title }));
  const coveredDocuments = conversation.documentIds === null
    ? readyDocuments
    : ownedDocuments.filter((document) => conversation.documentIds?.includes(document.id));

  const userConversations = await db
    .select({ id: conversations.id, title: conversations.title })
    .from(conversations)
    .where(eq(conversations.userId, user.id))
    .orderBy(desc(conversations.createdAt));

  const savedMessages = await db
    .select({ id: messages.id, role: messages.role, content: messages.content })
    .from(messages)
    .where(eq(messages.conversationId, conversation.id))
    .orderBy(asc(messages.createdAt));
  const initialMessages = savedMessages
    .filter((message): message is typeof message & { role: "user" | "assistant" } =>
      message.role === "user" || message.role === "assistant",
    )
    .map((message) => ({
      id: message.id,
      role: message.role,
      parts: [{ type: "text" as const, text: message.content }],
    })) satisfies UIMessage[];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[90rem] flex-col md:flex-row">
      <ChatHistory
        conversations={userConversations}
        readyDocuments={readyDocuments}
        currentConversationId={conversation.id}
      />
      <Chat
        key={`${conversation.id}-${conversation.title ?? "New chat"}`}
        conversationId={conversation.id}
        title={conversation.title ?? "New chat"}
        documentTitles={coveredDocuments.map((document) => document.title)}
        allDocuments={conversation.documentIds === null}
        initialMessages={initialMessages}
      />
    </div>
  );
}

export default function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col p-6" aria-label="Loading chat"><div className="h-8 w-48 animate-pulse rounded bg-muted" /></main>}>
      <ChatContent params={params} />
    </Suspense>
  );
}
