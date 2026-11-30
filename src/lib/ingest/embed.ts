import { openai } from "@ai-sdk/openai";
import { embedMany } from "ai";

const EMBEDDING_BATCH_SIZE = 96;
const MAX_ATTEMPTS = 3;

async function embedBatch(texts: string[]): Promise<number[][]> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const { embeddings } = await embedMany({
        model: openai.embedding("text-embedding-3-small"),
        values: texts,
      });
      return embeddings;
    } catch (error) {
      if (attempt === MAX_ATTEMPTS - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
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
