import { Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { db } from "@/db";
import { conversations, documents } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { logout } from "@/app/login/actions";
import { DocumentList } from "./document-list";
import { ProcessingPoller } from "./processing-poller";
import { UploadForm } from "./upload-form";
import { ChatHistory } from "@/components/chat-history";

export const instant = false;
export const maxDuration = 60;

async function DashboardContent() {
  await connection();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const userDocuments = await db
    .select({
      id: documents.id,
      title: documents.title,
      status: documents.status,
      createdAt: documents.createdAt,
      processingStartedAt: documents.processingStartedAt,
      pageCount: documents.pageCount,
      errorMessage: documents.errorMessage,
    })
    .from(documents)
    .where(eq(documents.userId, user.id))
    .orderBy(desc(documents.createdAt));

  const userConversations = await db
    .select({ id: conversations.id, title: conversations.title })
    .from(conversations)
    .where(eq(conversations.userId, user.id))
    .orderBy(desc(conversations.createdAt));

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[90rem] flex-1 flex-col md:flex-row">
      <ChatHistory
        conversations={userConversations}
        readyDocuments={userDocuments
          .filter((document) => document.status === "ready")
          .map(({ id, title }) => ({ id, title }))}
      />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-8 sm:py-12">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Your documents</h1>
          <p className="mt-2 text-sm text-muted-foreground">Signed in as {user.email}</p>
        </div>
        <form action={logout}>
          <Button type="submit" variant="outline">Log out</Button>
        </form>
      </header>
      <ProcessingPoller
        processingSince={userDocuments
          .filter((document) => document.status === "processing")
          .flatMap((document) => {
            const startedAt = document.processingStartedAt ?? document.createdAt;
            return startedAt ? [startedAt.getTime()] : [];
          })}
      />
      <UploadForm />
      <section className="flex flex-col gap-4" aria-labelledby="documents-heading">
        <h2 id="documents-heading" className="text-xl font-semibold">Documents</h2>
        <DocumentList documents={userDocuments} />
      </section>
      </main>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12" aria-label="Loading dashboard">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-3">
          <div className="h-9 w-56 animate-pulse rounded bg-muted" />
          <div className="h-4 w-48 animate-pulse rounded bg-muted" />
        </div>
        <div className="h-9 w-20 animate-pulse rounded bg-muted" />
      </div>
      <Card><CardContent className="h-48 animate-pulse p-5" /></Card>
      <div className="flex flex-col gap-3">
        <div className="h-7 w-32 animate-pulse rounded bg-muted" />
        <Card><CardContent className="h-20 animate-pulse p-4" /></Card>
        <Card><CardContent className="h-20 animate-pulse p-4" /></Card>
      </div>
    </main>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
