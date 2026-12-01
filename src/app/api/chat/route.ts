import { and, asc, eq } from "drizzle-orm";
import { google } from "@ai-sdk/google";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { CHAT_MODEL } from "@/lib/rag/config";
import { buildSystemPrompt } from "@/lib/rag/prompt";
import { retrieveChunks } from "@/lib/rag/retrieve";

const REQUEST_LIMIT = 20;
const WINDOW_MS = 60_000;
// In-memory throttling is per process and resets on restart; use shared storage in production.
const requestWindows = new Map<string, { count: number; startedAt: number }>();

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const window = requestWindows.get(userId);
  if (!window || now - window.startedAt >= WINDOW_MS) {
    requestWindows.set(userId, { count: 1, startedAt: now });
    return false;
  }
  if (window.count >= REQUEST_LIMIT) return true;
  window.count += 1;
  return false;
}

function extractLatestQuestion(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const latest = value[value.length - 1];
  if (!latest || typeof latest !== "object" || latest.role !== "user") return null;
  if (!Array.isArray(latest.parts)) return null;
  const text = latest.parts
    .filter((part: unknown): part is { type: "text"; text: string } =>
      !!part &&
      typeof part === "object" &&
      "type" in part &&
      part.type === "text" &&
      "text" in part &&
      typeof part.text === "string",
    )
    .map((part: { text: string }) => part.text)
    .join("\n")
    .trim();
  return text && text.length <= 4000 ? text : null;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return Response.json({ error: "Please sign in to use chat." }, { status: 401 });
  }
  if (isRateLimited(user.id)) {
    return Response.json(
      { error: "You’ve sent a lot of questions. Please wait a minute and try again." },
      { status: 429 },
    );
  }

  let body: { conversationId?: unknown; messages?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The chat request was invalid." }, { status: 400 });
  }
  if (
    typeof body.conversationId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.conversationId)
  ) {
    return Response.json({ error: "The conversation could not be found." }, { status: 400 });
  }
  const question = extractLatestQuestion(body.messages);
  if (!question) {
    return Response.json({ error: "Enter a question of 4,000 characters or fewer." }, { status: 400 });
  }

  const [conversation] = await db
    .select({ id: conversations.id, title: conversations.title, documentIds: conversations.documentIds })
    .from(conversations)
    .where(and(eq(conversations.id, body.conversationId), eq(conversations.userId, user.id)))
    .limit(1);
  if (!conversation) {
    return Response.json({ error: "The conversation could not be found." }, { status: 404 });
  }

  try {
    const retrieved = await retrieveChunks({
      userId: user.id,
      question,
      documentIds: conversation.documentIds,
    });

    const [priorCount] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
      .limit(1);

    await db.insert(messages).values({
      conversationId: conversation.id,
      role: "user",
      content: question,
    });
    if (!priorCount && conversation.title === "New chat") {
      await db
        .update(conversations)
        .set({ title: question.slice(0, 60) })
        .where(and(eq(conversations.id, conversation.id), eq(conversations.userId, user.id), eq(conversations.title, "New chat")));
    }

    const savedMessages = await db
      .select({ id: messages.id, role: messages.role, content: messages.content })
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
      .orderBy(asc(messages.createdAt));
    const history = savedMessages
      .filter((message): message is typeof message & { role: "user" | "assistant" } =>
        message.role === "user" || message.role === "assistant",
      )
      .slice(-10)
      .map((message) => ({
        id: message.id,
        role: message.role,
        parts: [{ type: "text" as const, text: message.content }],
      })) satisfies UIMessage[];

    const result = streamText({
      model: google(CHAT_MODEL),
      system: buildSystemPrompt(retrieved),
      messages: await convertToModelMessages(history),
      onFinish: async ({ text }) => {
        if (!text.trim()) return;
        await db.insert(messages).values({
          conversationId: conversation.id,
          role: "assistant",
          content: text,
          citations: retrieved.map((chunk) => chunk.id),
        });
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        onError: () => "Sorry, I couldn’t generate an answer. Please try again.",
      }),
    });
  } catch {
    return Response.json(
      { error: "Sorry, chat is temporarily unavailable. Please try again." },
      { status: 500 },
    );
  }
}
