import { and, asc, cosineDistance, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chunks, documents } from "@/db/schema";
import { embedQuery } from "@/lib/ingest/embed";
import { MIN_SIMILARITY, TOP_K } from "./config";

export type RetrievedChunk = {
  id: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  content: string;
  similarity: number;
};

export async function retrieveChunks({
  userId,
  question,
  documentIds,
}: {
  userId: string;
  question: string;
  documentIds?: string[] | null;
}): Promise<RetrievedChunk[]> {
  const embedding = await embedQuery(question);
  if (documentIds && documentIds.length === 0) return [];

  const distance = cosineDistance(chunks.embedding, embedding);
  const filters = [
    eq(chunks.userId, userId),
    eq(documents.status, "ready"),
  ];
  if (documentIds) filters.push(inArray(chunks.documentId, documentIds));

  const results = await db
    .select({
      id: chunks.id,
      documentId: chunks.documentId,
      documentTitle: documents.title,
      pageNumber: chunks.pageNumber,
      content: chunks.content,
      similarity: sql<number>`1 - (${distance})`,
    })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(and(...filters))
    .orderBy(asc(distance))
    .limit(TOP_K);

  return results.filter((result) => result.similarity >= MIN_SIMILARITY);
}
