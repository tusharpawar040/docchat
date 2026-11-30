import { extractText, getDocumentProxy } from "unpdf";

export type ExtractedPage = {
  pageNumber: number;
  text: string;
};

export async function extractPages(buffer: Uint8Array): Promise<{
  pages: ExtractedPage[];
  pageCount: number;
}> {
  const pdf = await getDocumentProxy(buffer);
  const { text, totalPages } = await extractText(pdf, { mergePages: false });
  const pages = text.map((pageText, index) => ({
    pageNumber: index + 1,
    text: pageText
      .replace(/\r\n?/g, "\n")
      .replace(/[\t\f\v ]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  }));

  if (!pages.some((page) => page.text.length > 0)) {
    throw new Error("This PDF has no selectable text. Scanned PDFs are not supported yet.");
  }

  return { pages, pageCount: totalPages };
}
