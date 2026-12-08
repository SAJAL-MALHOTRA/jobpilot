// 100% in-browser PDF & text extraction.
// Dynamically loads pdfjs-dist only when a PDF is dropped so the initial bundle stays small.
// Zero network calls: the file ArrayBuffer never leaves the user's tab.

import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export interface FileExtractResult {
  text: string;
  pageCount: number;
  isLikelyScanned: boolean;
  hasMultiColumnLayout: boolean;
  isLikelyNonEnglish: boolean;
}

interface PdfTextItemLike {
  str?: string;
  width?: number;
  transform?: number[];
  hasEOL?: boolean;
}

function detectNonEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 30) return false;
  const nonAsciiLetters = letters.filter((ch) => ch.charCodeAt(0) > 127).length;
  if (nonAsciiLetters / letters.length >= 0.08) return true;
  const nonEnglishMarkers =
    /\b(experiencia|educaci[oó]n|habilidades|a[nñ]os|comp[eé]tences|berufserfahrung|kenntnisse|lebenslauf|formaci[oó]n)\b/i;
  return nonEnglishMarkers.test(text);
}

export async function extractTextFromFile(file: File): Promise<FileExtractResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.txt') || lower.endsWith('.md') || file.type === 'text/plain') {
    const text = (await file.text()).trim();
    return {
      text,
      pageCount: 1,
      isLikelyScanned: false,
      hasMultiColumnLayout: false,
      isLikelyNonEnglish: detectNonEnglish(text),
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
  let wideGapLines = 0;

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;
    const rowSpans = new Map<number, Array<{ x: number; right: number }>>();

    for (const rawItem of content.items) {
      const item = rawItem as PdfTextItemLike;
      const str = item.str ?? '';
      if (!str) continue;

      const x = Array.isArray(item.transform) ? (item.transform[4] ?? null) : null;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5] ?? 0) : null;
      const width = typeof item.width === 'number' && item.width > 0 ? item.width : str.length * 4.5;

      if (str.trim().length > 1 && x !== null && y !== null) {
        const yBucket = Math.round(y / 4) * 4;
        const arr = rowSpans.get(yBucket) ?? [];
        arr.push({ x, right: x + width });
        rowSpans.set(yBucket, arr);
      }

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

    for (const spans of rowSpans.values()) {
      if (spans.length < 2) continue;
      spans.sort((a, b) => a.x - b.x);
      for (let i = 1; i < spans.length; i += 1) {
        if (spans[i].x - spans[i - 1].right > 45) {
          wideGapLines += 1;
          break;
        }
      }
    }

    pageTexts.push(lines.join('\n'));
  }

  const fullText = pageTexts.join('\n\n').trim();
  const isLikelyScanned = fullText.replace(/\s+/g, '').length < 80;

  return {
    text: fullText,
    pageCount: pdf.numPages,
    isLikelyScanned,
    hasMultiColumnLayout: wideGapLines >= 3,
    isLikelyNonEnglish: detectNonEnglish(fullText),
  };
}
