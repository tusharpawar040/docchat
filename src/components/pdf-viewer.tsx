"use client";

import dynamic from "next/dynamic";

const PdfViewerInner = dynamic(() => import("./pdf-viewer-inner"), {
  ssr: false,
  loading: () => <div className="flex min-h-72 items-center justify-center text-sm text-muted-foreground">Loading PDF viewer…</div>,
});

export function PdfViewer({
  signedUrl,
  pageNumber,
  passage,
  onError,
}: {
  signedUrl: string;
  pageNumber: number;
  passage: string;
  onError: () => void;
}) {
  return <PdfViewerInner signedUrl={signedUrl} pageNumber={pageNumber} passage={passage} onError={onError} />;
}
