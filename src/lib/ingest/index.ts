import "server-only";
import { and, eq } from "drizzle-orm";
import { createAdminClient } from "@/lib/supabase/admin";
import { db } from "@/db";
import { chunks, documents } from "@/db/schema";
import { chunkPages } from "./chunk";
import { embedTexts } from "./embed";
import { extractPages } from "./extract";

const STORAGE_BUCKET = "documents";
const MAX_PAGE_COUNT = 100;
const INSERT_BATCH_SIZE = 100;
const NO_TEXT_MESSAGE = "This PDF has no selectable text. Scanned PDFs are not supported yet.";

function failureMessage(error: unknown): string {
  if (error instanceof Error && error.message === NO_TEXT_MESSAGE) return NO_TEXT_MESSAGE;
  if (error instanceof Error && error.message.includes("more than 100 pages")) {
    return "PDFs with more than 100 pages are not supported yet.";
  }
  return "We couldn't process this PDF. Please try again.";
}

export async function ingestDocument(documentId: string): Promise<void> {
  let documentUserId: string | undefined;

  try {
    const [document] = await db
      .select({
        id: documents.id,
        userId: documents.userId,
        filePath: documents.filePath,
      })
      .from(documents)
      .where(eq(documents.id, documentId))
      .limit(1);

    if (!document) throw new Error("Document not found.");
    documentUserId = document.userId;

    const { data: pdfFile, error: downloadError } = await createAdminClient()
      .storage.from(STORAGE_BUCKET)
      .download(document.filePath);
    if (downloadError || !pdfFile) throw new Error("Could not download the uploaded PDF.");

    const buffer = new Uint8Array(await pdfFile.arrayBuffer());
    const { pages, pageCount } = await extractPages(buffer);
    if (pageCount > MAX_PAGE_COUNT) {
      throw new Error(`PDFs with more than ${MAX_PAGE_COUNT} pages are not supported.`);
    }

    const textChunks = chunkPages(pages);
    const embeddings = await embedTexts(textChunks.map((chunk) => chunk.content));
    if (embeddings.length !== textChunks.length) {
      throw new Error("Embedding count did not match chunk count.");
    }

    await db
      .delete(chunks)
      .where(and(eq(chunks.documentId, document.id), eq(chunks.userId, document.userId)));

    for (let offset = 0; offset < textChunks.length; offset += INSERT_BATCH_SIZE) {
      const batch = textChunks.slice(offset, offset + INSERT_BATCH_SIZE);
      await db.insert(chunks).values(
        batch.map((chunk, batchIndex) => ({
          documentId: document.id,
          userId: document.userId,
          content: chunk.content,
          pageNumber: chunk.pageNumber,
          chunkIndex: chunk.chunkIndex,
          embedding: embeddings[offset + batchIndex],
        })),
      );
    }

    await db
      .update(documents)
      .set({ status: "ready", pageCount, errorMessage: null })
      .where(and(eq(documents.id, document.id), eq(documents.userId, document.userId)));
  } catch (error) {
    console.error("Document ingestion failed", { documentId, error });

    try {
      const whereClause = documentUserId
        ? and(eq(documents.id, documentId), eq(documents.userId, documentUserId))
        : eq(documents.id, documentId);
      await db
        .update(documents)
        .set({ status: "failed", errorMessage: failureMessage(error) })
        .where(whereClause);
    } catch (statusError) {
      console.error("Could not mark document ingestion as failed", { documentId, error: statusError });
    }
  }
}
