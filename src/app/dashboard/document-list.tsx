"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { createConversation } from "./chat-actions";
import { deleteDocument, retryIngestion } from "./actions";

type DocumentItem = {
  id: string;
  title: string;
  status: "processing" | "ready" | "failed" | null;
  createdAt: Date | null;
  pageCount: number | null;
  errorMessage: string | null;
};

const statusStyles = {
  processing: "bg-yellow-100 text-yellow-800",
  ready: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
};

export function DocumentList({ documents }: { documents: DocumentItem[] }) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function removeDocument(id: string) {
    if (!window.confirm("Delete this document and its uploaded file?")) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteDocument(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function retryDocument(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await retryIngestion(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  const hasReadyDocuments = documents.some((document) => document.status === "ready");
  return (
    <div className="flex flex-col gap-3">
      <form action={createConversation.bind(null, null)}>
        <Button type="submit" disabled={!hasReadyDocuments}>
          Chat with all documents
        </Button>
      </form>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {documents.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            No documents yet, upload your first PDF
          </CardContent>
        </Card>
      )}
      {documents.map((document) => {
        const status = document.status ?? "processing";
        return (
          <Card key={document.id}>
            <CardContent className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{document.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {document.createdAt ? new Date(document.createdAt).toLocaleDateString() : "Date unavailable"}
                  {status === "ready" && document.pageCount !== null && ` · ${document.pageCount} pages`}
                </p>
                {status === "failed" && document.errorMessage && (
                  <p className="mt-1 text-sm text-red-600">{document.errorMessage}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusStyles[status]}`}>
                  {status}
                </span>
                {status === "ready" && (
                  <form action={createConversation.bind(null, [document.id])}>
                    <Button type="submit" variant="outline" size="sm" disabled={isPending}>
                      Chat
                    </Button>
                  </form>
                )}
                {status === "failed" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isPending}
                    onClick={() => retryDocument(document.id)}
                  >
                    Retry
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => removeDocument(document.id)}
                  aria-label={`Delete ${document.title}`}
                >
                  Delete
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
