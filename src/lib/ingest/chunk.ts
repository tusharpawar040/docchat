import type { ExtractedPage } from "./extract";

export const CHUNK_SIZE = 1500;
export const CHUNK_OVERLAP = 200;
const MIN_CHUNK_SIZE = 50;

export type TextChunk = {
  content: string;
  pageNumber: number;
  chunkIndex: number;
};

function chooseChunkEnd(text: string, start: number, target: number): number {
  const minimum = start + Math.floor(CHUNK_SIZE * 0.6);
  const paragraphEnd = text.lastIndexOf("\n\n", target);
  if (paragraphEnd >= minimum) return paragraphEnd + 2;

  const sentenceMatches = [...text.slice(start, target).matchAll(/[.!?][\"')\]]*\s+/g)];
  const sentenceEnd = sentenceMatches.at(-1);
  if (sentenceEnd?.index !== undefined) {
    const end = start + sentenceEnd.index + sentenceEnd[0].length;
    if (end >= minimum) return end;
  }

  const whitespaceEnd = Math.max(text.lastIndexOf(" ", target), text.lastIndexOf("\n", target));
  return whitespaceEnd >= minimum ? whitespaceEnd : target;
}

export function chunkPages(pages: ExtractedPage[]): TextChunk[] {
  const chunks: TextChunk[] = [];

  for (const page of pages) {
    const text = page.text.trim();
    let start = 0;

    while (start < text.length) {
      const target = Math.min(start + CHUNK_SIZE, text.length);
      const end = target === text.length ? target : chooseChunkEnd(text, start, target);
      const content = text.slice(start, end).trim();
      if (content.length >= MIN_CHUNK_SIZE) {
        chunks.push({ content, pageNumber: page.pageNumber, chunkIndex: chunks.length });
      }
      if (end >= text.length) break;
      start = Math.max(start + 1, end - CHUNK_OVERLAP);
    }
  }

  return chunks;
}
