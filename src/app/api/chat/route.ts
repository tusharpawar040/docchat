import { and, asc, eq, gte } from "drizzle-orm";
import { google } from "@ai-sdk/google";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type TextStreamPart,
  type ToolSet,
  type UIMessage,
} from "ai";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { CHAT_MODELS, CHAT_MODEL } from "@/lib/rag/config";
import { buildSystemPrompt } from "@/lib/rag/prompt";
import { retrieveChunks } from "@/lib/rag/retrieve";

const REQUEST_LIMIT = 20;
const WINDOW_MS = 60_000;
type ChatTextStreamPart = TextStreamPart<ToolSet>;

async function isRateLimited(userId: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - WINDOW_MS);
  // Use persisted user messages so the limit survives restarts and applies across app instances.
  const recentUserMessages = await db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(conversations, eq(messages.conversationId, conversations.id))
    .where(
      and(
        eq(conversations.userId, userId),
        eq(messages.role, "user"),
        gte(messages.createdAt, windowStart),
      ),
    )
    .limit(REQUEST_LIMIT);
  return recentUserMessages.length >= REQUEST_LIMIT;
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

function logStageError(label: string, error: unknown) {
  if (error instanceof Error) {
    console.error(
      `[api/chat] ${label}`,
      { message: error.message, cause: error.cause, stack: error.stack },
      error,
    );
    return;
  }
  console.error(
    `[api/chat] ${label}`,
    { message: String(error), cause: undefined, stack: undefined },
    error,
  );
}

function isRetryableModelError(
  error: unknown,
  timeoutSignal: AbortSignal,
  requestSignal: AbortSignal,
): boolean {
  if (requestSignal.aborted) return false;
  if (timeoutSignal.aborted) return true;

  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current !== "object") break;
    const value = current as {
      cause?: unknown;
      message?: unknown;
      name?: unknown;
      status?: unknown;
      statusCode?: unknown;
    };
    if (value.status === 503 || value.statusCode === 503 || value.status === 429 || value.statusCode === 429) {
      return true;
    }
    if (
      value.name === "TimeoutError" ||
      value.name === "AbortError" ||
      (typeof value.message === "string" && /timed?\s*out|timeout|deadline exceeded/i.test(value.message))
    ) {
      return true;
    }
    current = value.cause;
  }
  return false;
}

export async function POST(request: Request) {
  console.info("[api/chat] request", {
    model: CHAT_MODEL,
    googleGenerativeAiApiKeySet: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
  });

  let userId: string;
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return Response.json({ error: "Please sign in to use chat." }, { status: 401 });
    }
    userId = user.id;
  } catch (error) {
    logStageError("auth", error);
    return Response.json({ error: "Please sign in to use chat." }, { status: 500 });
  }

  try {
    if (await isRateLimited(userId)) {
      return Response.json(
        { error: "You’ve sent a lot of questions. Please wait a minute and try again." },
        { status: 429 },
      );
    }
  } catch (error) {
    logStageError("rate limit lookup", error);
    return Response.json({ error: "Chat is temporarily unavailable. Please try again." }, { status: 503 });
  }

  let conversationId: string;
  let question: string;
  try {
    const body = (await request.json()) as {
      conversationId?: unknown;
      messages?: unknown;
    };
    if (
      typeof body.conversationId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        body.conversationId,
      )
    ) {
      return Response.json({ error: "The conversation could not be found." }, { status: 400 });
    }
    const latestQuestion = extractLatestQuestion(body.messages);
    if (!latestQuestion) {
      return Response.json(
        { error: "Enter a question of 4,000 characters or fewer." },
        { status: 400 },
      );
    }
    conversationId = body.conversationId;
    question = latestQuestion;
  } catch (error) {
    logStageError("validate body", error);
    return Response.json({ error: "The chat request was invalid." }, { status: 400 });
  }

  let conversation: {
    id: string;
    title: string | null;
    documentIds: string[] | null;
  };
  try {
    const [loadedConversation] = await db
      .select({
        id: conversations.id,
        title: conversations.title,
        documentIds: conversations.documentIds,
      })
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
      .limit(1);
    if (!loadedConversation) {
      return Response.json({ error: "The conversation could not be found." }, { status: 404 });
    }
    conversation = loadedConversation;
  } catch (error) {
    logStageError("load conversation", error);
    return Response.json(
      { error: "The conversation could not be loaded. Please try again." },
      { status: 500 },
    );
  }

  let retrieved: Awaited<ReturnType<typeof retrieveChunks>>;
  try {
    retrieved = await retrieveChunks({
      userId,
      question,
      documentIds: conversation.documentIds,
    });
  } catch (error) {
    logStageError("retrieveChunks", error);
    return Response.json(
      { error: "Sorry, chat is temporarily unavailable. Please try again." },
      { status: 500 },
    );
  }

  // Keep this order: buildSystemPrompt numbers the same retrieved array, so [n] maps to citations[n - 1].
  const citationChunkIds = retrieved.map((chunk) => chunk.id);

  let history: UIMessage[];
  try {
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
        .where(
          and(
            eq(conversations.id, conversation.id),
            eq(conversations.userId, userId),
            eq(conversations.title, "New chat"),
          ),
        );
    }

    const savedMessages = await db
      .select({ id: messages.id, role: messages.role, content: messages.content })
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
      .orderBy(asc(messages.createdAt));
    history = savedMessages
      .filter((message): message is typeof message & { role: "user" | "assistant" } =>
        message.role === "user" || message.role === "assistant",
      )
      .slice(-10)
      .map((message) => ({
        id: message.id,
        role: message.role,
        parts: [{ type: "text" as const, text: message.content }],
      })) satisfies UIMessage[];
  } catch (error) {
    logStageError("save user message", error);
    return Response.json(
      { error: "Your message could not be saved. Please try again." },
      { status: 500 },
    );
  }

  try {
    const modelMessages = await convertToModelMessages(history);
    const assistantMessageId = crypto.randomUUID();
    const answerStream = new ReadableStream<ChatTextStreamPart>({
      start(controller) {
        void (async () => {
          modelAttempts: for (let modelIndex = 0; modelIndex < CHAT_MODELS.length; modelIndex += 1) {
            const modelName = CHAT_MODELS[modelIndex];
            const timeoutSignal = AbortSignal.timeout(30_000);
            const abortSignal = AbortSignal.any([request.signal, timeoutSignal]);
            const bufferedParts: ChatTextStreamPart[] = [];
            let textHasStreamed = false;

            try {
              const result = streamText({
                model: google(modelName),
                system: buildSystemPrompt(retrieved),
                messages: modelMessages,
                maxRetries: 1,
                abortSignal,
                onError: ({ error }) => {
                  logStageError("streamText onError", error);
                },
                onFinish: async ({ text }) => {
                  if (!text.trim()) return;
                  await db.insert(messages).values({
                    id: assistantMessageId,
                    conversationId: conversation.id,
                    role: "assistant",
                    content: text,
                    citations: citationChunkIds,
                  });
                },
              });

              for await (const part of result.stream) {
                if (part.type === "error") {
                  const hasFallback = modelIndex + 1 < CHAT_MODELS.length;
                  if (
                    !textHasStreamed &&
                    hasFallback &&
                    isRetryableModelError(part.error, timeoutSignal, request.signal)
                  ) {
                    logStageError(`model ${modelName} failed before text; trying fallback`, part.error);
                    console.info("[api/chat] retrying with fallback model", {
                      model: CHAT_MODELS[modelIndex + 1],
                    });
                    continue modelAttempts;
                  }
                  for (const bufferedPart of bufferedParts) controller.enqueue(bufferedPart);
                  controller.enqueue(part);
                  controller.close();
                  return;
                }

                if (part.type === "abort" && timeoutSignal.aborted && !request.signal.aborted) {
                  const timeoutError = new Error("The model request timed out.");
                  const hasFallback = modelIndex + 1 < CHAT_MODELS.length;
                  if (!textHasStreamed && hasFallback) {
                    logStageError(`model ${modelName} timed out before text`, timeoutError);
                    console.info("[api/chat] retrying with fallback model", {
                      model: CHAT_MODELS[modelIndex + 1],
                    });
                    continue modelAttempts;
                  }
                  for (const bufferedPart of bufferedParts) controller.enqueue(bufferedPart);
                  controller.enqueue({ type: "error", error: timeoutError });
                  controller.close();
                  return;
                }

                if (!textHasStreamed && part.type === "text-delta" && part.text.length > 0) {
                  for (const bufferedPart of bufferedParts) controller.enqueue(bufferedPart);
                  bufferedParts.length = 0;
                  textHasStreamed = true;
                  console.info("[api/chat] model answered", { model: modelName });
                  controller.enqueue(part);
                } else if (textHasStreamed) {
                  controller.enqueue(part);
                } else {
                  bufferedParts.push(part);
                }
              }

              for (const bufferedPart of bufferedParts) controller.enqueue(bufferedPart);
              controller.close();
              return;
            } catch (error) {
              const hasFallback = modelIndex + 1 < CHAT_MODELS.length;
              if (
                !textHasStreamed &&
                hasFallback &&
                isRetryableModelError(error, timeoutSignal, request.signal)
              ) {
                logStageError(`model ${modelName} failed before text; trying fallback`, error);
                console.info("[api/chat] retrying with fallback model", {
                  model: CHAT_MODELS[modelIndex + 1],
                });
                continue modelAttempts;
              }
              for (const bufferedPart of bufferedParts) controller.enqueue(bufferedPart);
              controller.enqueue({ type: "error", error });
              controller.close();
              return;
            }
          }
        })().catch((error: unknown) => controller.error(error));
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: answerStream,
        generateMessageId: () => assistantMessageId,
        onError: () => "The AI service is busy right now. Please try again in a minute.",
      }),
    });
  } catch (error) {
    logStageError("streamText", error);
    return Response.json(
      { error: "Sorry, chat is temporarily unavailable. Please try again." },
      { status: 500 },
    );
  }
}
