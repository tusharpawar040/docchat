"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { chunks, conversations, documents, messages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";

async function getUserId() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  return error || !user ? null : user.id;
}

export type CitationSource = {
  index: number;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  content: string;
};

export async function getCitationSources(messageId: string): Promise<CitationSource[]> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) {
    return [];
  }

  const userId = await getUserId();
  if (!userId) return [];

  const [message] = await db
    .select({ citations: messages.citations })
    .from(messages)
    .innerJoin(conversations, eq(messages.conversationId, conversations.id))
    .where(and(eq(messages.id, messageId), eq(conversations.userId, userId)))
    .limit(1);

  const citationIds = Array.isArray(message?.citations)
    ? message.citations.filter((id): id is string => typeof id === "string")
    : [];
  if (citationIds.length === 0) return [];

  const sourceRows = await db
    .select({
      chunkId: chunks.id,
      documentId: documents.id,
      documentTitle: documents.title,
      pageNumber: chunks.pageNumber,
      content: chunks.content,
    })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(
      and(
        eq(chunks.userId, userId),
        eq(documents.userId, userId),
        inArray(chunks.id, citationIds),
      ),
    );

  const sourceById = new Map(sourceRows.map((source) => [source.chunkId, source]));
  return citationIds.flatMap((chunkId, index) => {
    const source = sourceById.get(chunkId);
    return source ? [{ index: index + 1, ...source }] : [];
  });
}

export async function createConversation(documentIds: string[] | null): Promise<never> {
  const userId = await getUserId();
  if (!userId) redirect("/login");

  if (documentIds !== null) {
    if (documentIds.length === 0 || documentIds.some((id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) {
      throw new Error("Choose at least one ready document to chat about.");
    }
    documentIds = Array.from(new Set(documentIds));
    const ownedReadyDocuments = await db
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          eq(documents.userId, userId),
          eq(documents.status, "ready"),
          inArray(documents.id, documentIds),
        ),
      );
    if (ownedReadyDocuments.length !== new Set(documentIds).size) {
      throw new Error("One or more selected documents are unavailable.");
    }
  }

  const [conversation] = await db
    .insert(conversations)
    .values({ userId, documentIds, title: "New chat" })
    .returning({ id: conversations.id });
  if (!conversation) throw new Error("Could not create a conversation.");
  revalidatePath("/dashboard");
  redirect(`/dashboard/chat/${conversation.id}`);
}

export async function renameConversation(
  id: string,
  title: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "Please sign in to rename this conversation." };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return { ok: false, error: "Conversation not found." };
  }

  const nextTitle = title.trim().slice(0, 80);
  if (!nextTitle) return { ok: false, error: "Enter a conversation title." };

  const updated = await db
    .update(conversations)
    .set({ title: nextTitle })
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .returning({ id: conversations.id });
  if (updated.length === 0) return { ok: false, error: "Conversation not found." };

  revalidatePath("/dashboard");
  revalidatePath(`/dashboard/chat/${id}`);
  return { ok: true };
}

export async function deleteConversation(id: string): Promise<{ ok: boolean }> {
  const userId = await getUserId();
  if (!userId) return { ok: false };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return { ok: false };
  }

  const deleted = await db
    .delete(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .returning({ id: conversations.id });
  if (deleted.length === 0) return { ok: false };
  revalidatePath("/dashboard");
  return { ok: true };
}
