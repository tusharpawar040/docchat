import { google } from "@ai-sdk/google";
import { embed, embedMany } from "ai";

const EMBEDDING_BATCH_SIZE = 50;
const MAX_ATTEMPTS = 3;
const EMBEDDING_DIMENSIONS = 1536;
const embeddingModel = google.textEmbeddingModel("gemini-embedding-001");

// Chunk and query embeddings must use the same model and dimensions. Changing
// the model requires re-embedding every document so stored chunks stay compatible.
function isRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { statusCode?: number; status?: number; message?: string };
  return (
    value.statusCode === 429 ||
    value.status === 429 ||
    value.message?.includes("429") === true
  );
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const { embeddings } = await embedMany({
        model: embeddingModel,
        values: texts,
        providerOptions: {
          google: {
            outputDimensionality: EMBEDDING_DIMENSIONS,
            taskType: "RETRIEVAL_DOCUMENT",
          },
        },
      });
      return embeddings;
    } catch (error) {
      if (attempt === MAX_ATTEMPTS - 1) throw error;
      const delay = isRateLimitError(error)
        ? 2_000 * 2 ** attempt
        : 250 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw new Error("Could not create text embeddings.");
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const embeddings: number[][] = [];
  for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    embeddings.push(...(await embedBatch(batch)));
  }
  return embeddings;
}

export async function embedQuery(text: string): Promise<number[]> {
  const { embedding } = await embed({
    model: embeddingModel,
    value: text,
    providerOptions: {
      google: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_QUERY",
      },
    },
  });
  return embedding;
}
