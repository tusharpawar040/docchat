"use server";

import { and, count, eq, gte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { ingestDocument } from "@/lib/ingest";

const STORAGE_BUCKET = "documents";
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_DAILY_UPLOADS = 10;

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}

async function ensurePrivateBucket() {
  const admin = createAdminClient();
  const { data: bucket, error } = await admin.storage.getBucket(STORAGE_BUCKET);

  if (error && error.status === 404) {
    const { data: created, error: createError } = await admin.storage.createBucket(
      STORAGE_BUCKET,
      {
        public: false,
        fileSizeLimit: MAX_FILE_SIZE,
        allowedMimeTypes: ["application/pdf"],
      },
    );

    if (createError && createError.status !== 409) {
      throw new Error("Could not prepare private document storage.");
    }

    if (created) return admin;

    const { data: existing, error: lookupError } = await admin.storage.getBucket(STORAGE_BUCKET);
    if (lookupError || !existing || existing.public) {
      throw new Error("The documents bucket must be configured as a private bucket.");
    }
    return admin;
  }

  if (error || !bucket) throw new Error("Could not access document storage.");
  if (bucket.public) throw new Error("The documents bucket must be configured as a private bucket.");
  return admin;
}

export async function uploadDocument(formData: FormData): Promise<
  { ok: true } | { ok: false; error: string }
> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return { ok: false, error: "Please sign in to upload a document." };

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Choose a PDF file to upload." };
    }
    if (file.type !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) {
      return { ok: false, error: "Only PDF files can be uploaded." };
    }
    if (file.size > MAX_FILE_SIZE) {
      return { ok: false, error: "The PDF must be 10 MB or smaller." };
    }

    const utcDayStart = new Date();
    utcDayStart.setUTCHours(0, 0, 0, 0);
    const [dailyUploads] = await db
      .select({ total: count() })
      .from(documents)
      .where(and(eq(documents.userId, user.id), gte(documents.createdAt, utcDayStart)));
    if ((dailyUploads?.total ?? 0) >= MAX_DAILY_UPLOADS) {
      return { ok: false, error: "You have reached the limit of 10 PDF uploads per day. Please try again tomorrow." };
    }

    const filePath = `${user.id}/${crypto.randomUUID()}.pdf`;
    const storage = await ensurePrivateBucket();
    const { error: uploadError } = await storage.storage
      .from(STORAGE_BUCKET)
      .upload(filePath, file, { contentType: "application/pdf", upsert: false });

    if (uploadError) return { ok: false, error: "The PDF could not be uploaded. Please try again." };

    const title = file.name.replace(/\.pdf$/i, "").trim() || "Untitled document";
    try {
      const [document] = await db
        .insert(documents)
        .values({
          userId: user.id,
          title,
          filePath,
          status: "processing",
        })
        .returning({ id: documents.id });

      if (!document) throw new Error("The document record could not be saved.");
      after(() => ingestDocument(document.id));
    } catch {
      await storage.storage.from(STORAGE_BUCKET).remove([filePath]);
      return { ok: false, error: "The document record could not be saved. Please try again." };
    }

    revalidatePath("/dashboard");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The upload failed. Please try again.",
    };
  }
}

export async function deleteDocument(id: string): Promise<
  { ok: true } | { ok: false; error: string }
> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return { ok: false, error: "Please sign in to delete documents." };

    const [document] = await db
      .select({ id: documents.id, filePath: documents.filePath })
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.userId, user.id)))
      .limit(1);

    if (!document) return { ok: false, error: "Document not found." };

    const admin = createAdminClient();
    const { error: storageError } = await admin.storage
      .from(STORAGE_BUCKET)
      .remove([document.filePath]);
    if (storageError) return { ok: false, error: "The document file could not be deleted." };

    await db.delete(documents).where(and(eq(documents.id, document.id), eq(documents.userId, user.id)));
    revalidatePath("/dashboard");
    return { ok: true };
  } catch {
    return { ok: false, error: "The document could not be deleted. Please try again." };
  }
}

export async function getDocumentUrl(id: string): Promise<
  { ok: true; url: string } | { ok: false; error: string }
> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return { ok: false, error: "Please sign in to open documents." };

    const [document] = await db
      .select({ filePath: documents.filePath })
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.userId, user.id)))
      .limit(1);

    if (!document) return { ok: false, error: "Document not found." };

    const { data, error } = await createAdminClient()
      .storage.from(STORAGE_BUCKET)
      .createSignedUrl(document.filePath, 60);
    if (error || !data?.signedUrl) {
      return { ok: false, error: "A link for this document could not be created." };
    }
    return { ok: true, url: data.signedUrl };
  } catch {
    return { ok: false, error: "A link for this document could not be created." };
  }
}

export async function retryIngestion(id: string): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const user = await getAuthenticatedUser();
  if (!user) return { ok: false, error: "Please sign in to retry document processing." };

  try {
    const [document] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.userId, user.id)))
      .limit(1);

    if (!document) return { ok: false, error: "Document not found." };

    await db
      .update(documents)
      .set({ status: "processing", errorMessage: null, processingStartedAt: new Date() })
      .where(and(eq(documents.id, document.id), eq(documents.userId, user.id)));

    after(() => ingestDocument(document.id));
    revalidatePath("/dashboard");
    return { ok: true };
  } catch {
    return { ok: false, error: "Document processing could not be restarted." };
  }
}
