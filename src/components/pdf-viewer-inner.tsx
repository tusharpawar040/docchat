"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import type { PDFDocumentProxy } from "pdfjs-dist";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const ignoredWords = new Set(["about", "after", "also", "because", "been", "being", "could", "from", "have", "into", "more", "that", "their", "there", "these", "they", "this", "those", "through", "under", "using", "were", "when", "where", "which", "while", "with", "would"]);

function getWords(value: string): Set<string> {
  return new Set(
    value
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((word) => word.length >= 4 && !ignoredWords.has(word)) ?? [],
  );
}

export default function PdfViewerInner({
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
  const [currentPage, setCurrentPage] = useState(pageNumber);
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const highlightWords = useMemo(() => getWords(passage), [passage]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setContainerWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const highlightTextLayer = useCallback(() => {
    try {
      const textLayer = containerRef.current?.querySelector<HTMLElement>(".textLayer");
      if (!textLayer || highlightWords.size === 0) return;
      const spans = textLayer.querySelectorAll<HTMLSpanElement>("span");
      for (const span of spans) {
        if (span.dataset.citationHighlight === "true") {
          span.style.removeProperty("background-color");
          span.style.removeProperty("border-radius");
          delete span.dataset.citationHighlight;
        }

        const normalizedText = span.textContent?.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
        if (normalizedText.some((word) => highlightWords.has(word))) {
          span.dataset.citationHighlight = "true";
          span.style.setProperty("background-color", "rgba(250, 204, 21, 0.65)");
          span.style.setProperty("border-radius", "2px");
        }
      }
    } catch {
      // Highlighting is best-effort; the citation passage remains visible in the panel.
    }
  }, [highlightWords]);

  const handleDocumentError = useCallback(() => {
    setLoadError(true);
    onError();
  }, [onError]);

  const options = useMemo(() => ({}), []);
  const pageWidth = containerWidth ? Math.min(containerWidth, 820) * zoom : undefined;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage <= 1} className="rounded border px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-40">Previous</button>
          <span className="text-sm tabular-nums">Page {currentPage}{pageCount ? ` of ${pageCount}` : ""}</span>
          <button type="button" onClick={() => setCurrentPage((page) => Math.min(pageCount || page, page + 1))} disabled={pageCount > 0 && currentPage >= pageCount} className="rounded border px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-40">Next</button>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setZoom((value) => Math.max(0.6, Math.round((value - 0.1) * 10) / 10))} disabled={zoom <= 0.6} aria-label="Zoom out" className="rounded border px-2.5 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-40">−</button>
          <span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom((value) => Math.min(1.8, Math.round((value + 0.1) * 10) / 10))} disabled={zoom >= 1.8} aria-label="Zoom in" className="rounded border px-2.5 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-40">+</button>
        </div>
      </div>

      <div ref={containerRef} className="min-h-72 overflow-auto rounded-md border bg-muted/30 p-2">
        {loadError ? (
          <p role="alert" className="p-6 text-center text-sm text-destructive">The PDF could not be loaded. Refresh the document link and try again.</p>
        ) : (
          <Document
            file={signedUrl}
            options={options}
            onLoadSuccess={(document: PDFDocumentProxy) => setPageCount(document.numPages)}
            onLoadError={handleDocumentError}
            loading={<p className="p-8 text-center text-sm text-muted-foreground">Loading PDF…</p>}
            error={<p className="p-8 text-center text-sm text-destructive">The PDF could not be rendered.</p>}
          >
            <Page
              pageNumber={Math.max(1, Math.min(currentPage, pageCount || currentPage))}
              width={pageWidth}
              onRenderTextLayerSuccess={highlightTextLayer}
              onRenderError={handleDocumentError}
              loading={<p className="p-8 text-center text-sm text-muted-foreground">Rendering page…</p>}
            />
          </Document>
        )}
      </div>
    </div>
  );
}
