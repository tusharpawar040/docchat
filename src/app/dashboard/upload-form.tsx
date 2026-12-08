"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { uploadDocument } from "./actions";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function UploadForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function selectFile(file?: File) {
    setError(null);
    if (!file) return;
    if (file.type !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) {
      setSelectedFile(null);
      setError("Choose a PDF file to upload.");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setSelectedFile(null);
      setError("The PDF must be 10 MB or smaller.");
      return;
    }
    setSelectedFile(file);
  }

  function submitUpload() {
    if (!selectedFile) {
      setError("Choose a PDF file to upload.");
      return;
    }
    const formData = new FormData();
    formData.set("file", selectedFile);
    setError(null);
    startTransition(async () => {
      const result = await uploadDocument(formData);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    });
  }

  return (
    <Card>
      <CardContent className="p-5">
        <div
          className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            selectFile(event.dataTransfer.files[0]);
          }}
        >
          <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="font-medium">Drop a PDF here</p>
            <p className="text-sm text-muted-foreground">PDF files up to 10 MB · up to 10 PDFs each UTC day</p>
          </div>
          <input
            ref={inputRef}
            className="sr-only"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => selectFile(event.target.files?.[0])}
            aria-label="Choose a PDF file"
          />
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
            Choose PDF
          </Button>
          {selectedFile && <p className="text-sm" aria-live="polite">Selected: {selectedFile.name}</p>}
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <Button type="button" onClick={submitUpload} disabled={isPending || !selectedFile}>
            {isPending ? "Uploading…" : "Upload PDF"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
