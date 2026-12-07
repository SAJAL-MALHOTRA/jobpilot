// 100% in-browser PDF & text extraction.
// Dynamically loads pdfjs-dist only when a PDF is dropped so the initial bundle stays small.
// Zero network calls: the file ArrayBuffer never leaves the user's tab.

import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export interface FileExtractResult {
  text: string;
  pageCount: number;
  isLikelyScanned: boolean;
}

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

export async function extractTextFromFile(file: File): Promise<FileExtractResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.txt') || lower.endsWith('.md') || file.type === 'text/plain') {
    const text = await file.text();
    return {
      text: text.trim(),
      pageCount: 1,
      isLikelyScanned: false,
    };
  }

  if (!lower.endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('Please upload a PDF or plain-text (.txt / .md) resume, or paste your resume text.');
  }

  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const maxPages = Math.min(pdf.numPages, 8);
  const pageTexts: string[] = [];

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const rawItem of content.items) {
      const item = rawItem as PdfTextItemLike;
      const str = item.str ?? '';
      if (!str) continue;

      const y = Array.isArray(item.transform) ? Math.round(item.transform[5] ?? 0) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = str;
      } else {
        currentLine += (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
      }
      if (item.hasEOL) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
        lastY = null;
      } else {
        lastY = y;
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pageTexts.push(lines.join('\n'));
  }

  const fullText = pageTexts.join('\n\n').trim();
  const isLikelyScanned = fullText.replace(/\s+/g, '').length < 80;

  return {
    text: fullText,
    pageCount: pdf.numPages,
    isLikelyScanned,
  };
}
