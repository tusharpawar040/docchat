"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { conversations, documents } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";

async function getUserId() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  return error || !user ? null : user.id;
}

export async function createConversation(documentIds: string[] | null): Promise<never> {
  const userId = await getUserId();
  if (!userId) redirect("/login");

  if (documentIds !== null) {
    if (documentIds.length === 0 || documentIds.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
      throw new Error("Choose at least one ready document to chat about.");
    }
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

export async function deleteConversation(id: string): Promise<{ ok: boolean }> {
  const userId = await getUserId();
  if (!userId) return { ok: false };

  const deleted = await db
    .delete(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .returning({ id: conversations.id });
  if (deleted.length === 0) return { ok: false };
  revalidatePath("/dashboard");
  return { ok: true };
}
