// Draws a crisp, print-quality "Newspaper Clipping / Report Card" PNG
// straight onto an HTML5 <canvas> (1200x675, ideal for LinkedIn, X, and WhatsApp).
// Zero external html2canvas bugs, instant export, 100% client-side.

import type { CandidateResume, RealityCheckReport } from '../types';

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;
  let lineCount = 0;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lineCount++;
      if (lineCount === maxLines) {
        ctx.fillText(`${line.slice(0, Math.max(0, line.length - 1))}…`, x, currentY);
        return currentY + lineHeight;
      }
      ctx.fillText(line, x, currentY);
      line = words[i];
      currentY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

export async function renderShareCardBlob(
  report: RealityCheckReport,
  candidate: CandidateResume,
): Promise<Blob> {
  // Ensure web fonts (Instrument Serif, Inter, JetBrains Mono) are ready before drawing
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const W = 1200;
  const H = 675;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // 1. Warm editorial paper background
  ctx.fillStyle = '#F7F5F0';
  ctx.fillRect(0, 0, W, H);

  // Subtle editorial outer frame
  ctx.strokeStyle = '#D8D2C5';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  const padX = 64;
  const contentW = W - padX * 2;

  // 2. Newspaper masthead
  ctx.fillStyle = '#57534E';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText(`JOBPILOT · RESUME REALITY CHECK`, padX, 68);

  const rightMeta = `${report.editionNumber} · ${report.totalJobsScanned} LIVE HN POSTS`;
  const rightMetaW = ctx.measureText(rightMeta).width;
  ctx.fillText(rightMeta, W - padX - rightMetaW, 68);

  // Double ink rule
  ctx.fillStyle = '#141413';
  ctx.fillRect(padX, 82, contentW, 2.5);
  ctx.fillRect(padX, 88, contentW, 1);

  // 3. Role kicker
  ctx.fillStyle = '#0F5132';
  ctx.font = '600 14px "JetBrains Mono", monospace';
  const kicker = `${(candidate.roles[0] ?? 'Software Engineer').toUpperCase()}${
    candidate.yearsOfExperience !== null ? ` · ${candidate.yearsOfExperience} YRS EXP` : ''
  } · ${candidate.skills.length} SKILLS DETECTED`;
  ctx.fillText(kicker, padX, 128);

  // 4. Big Instrument Serif Verdict Headline
  ctx.fillStyle = '#141413';
  ctx.font = '400 58px "Instrument Serif", Georgia, serif';
  const afterHeadlineY = wrapText(ctx, report.verdictHeadline, padX, 192, contentW, 64, 2);

  // 5. Subline
  ctx.fillStyle = '#44403C';
  ctx.font = '400 20px "Inter", sans-serif';
  wrapText(ctx, report.verdictSubline, padX, afterHeadlineY + 8, contentW, 30, 2);

  // Mid divider
  const midY = 342;
  ctx.fillStyle = '#DCD6C9';
  ctx.fillRect(padX, midY, contentW, 1);

  // 6. Left column: 3 crisp numbers; Right column: Top 3 Missing Skills bars
  const leftW = 470;
  const rightX = padX + leftW + 56;
  const rightW = contentW - leftW - 56;

  // Vertical hairline separator
  ctx.fillStyle = '#DCD6C9';
  ctx.fillRect(padX + leftW + 28, midY + 18, 1, 214);

  // Left: Section heading
  ctx.fillStyle = '#78716C';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillText('LIVE MARKET STANDING', padX, midY + 34);

  const stats = [
    { num: String(report.strongFitCount), label: 'Strong fits', accent: '#0F5132' },
    { num: String(report.goodFitCount), label: 'Good fits', accent: '#141413' },
    { num: String(report.directEmailFitCount), label: 'Direct emails', accent: '#141413' },
  ];

  const colW = leftW / 3;
  stats.forEach((st, idx) => {
    const sx = padX + idx * colW;
    ctx.fillStyle = st.accent;
    ctx.font = '400 54px "Instrument Serif", Georgia, serif';
    ctx.fillText(st.num, sx, midY + 102);

    ctx.fillStyle = '#57534E';
    ctx.font = '500 14px "Inter", sans-serif';
    ctx.fillText(st.label, sx, midY + 128);
  });

  // Top matched stack chips (text line)
  ctx.fillStyle = '#78716C';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillText('STRONGEST SIGNALS', padX, midY + 178);

  ctx.fillStyle = '#141413';
  ctx.font = '500 16px "Inter", sans-serif';
  const stackPreview = candidate.skills.slice(0, 7).join(' · ') || 'No stack tools parsed';
  wrapText(ctx, stackPreview, padX, midY + 206, leftW, 24, 2);

  // Right: Top 3 Missing Skills
  ctx.fillStyle = '#9A3412';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillText('TOP MISSING SKILLS (BY LIVE DEMAND)', rightX, midY + 34);

  if (report.topMissingSkills.length === 0) {
    ctx.fillStyle = '#0F5132';
    ctx.font = '500 18px "Inter", sans-serif';
    ctx.fillText('No glaring skill gaps across matching posts.', rightX, midY + 90);
  } else {
    report.topMissingSkills.forEach((gap, idx) => {
      const gy = midY + 74 + idx * 60;
      ctx.fillStyle = '#141413';
      ctx.font = '600 18px "Inter", sans-serif';
      ctx.fillText(gap.skill, rightX, gy);

      const pctText = `${gap.demandPct}% of matching posts (${gap.demandCount})`;
      ctx.fillStyle = '#57534E';
      ctx.font = '500 13px "JetBrains Mono", monospace';
      const pw = ctx.measureText(pctText).width;
      ctx.fillText(pctText, rightX + rightW - pw, gy);

      // Clean editorial bar
      const barY = gy + 12;
      ctx.fillStyle = '#E8E3D8';
      ctx.fillRect(rightX, barY, rightW, 8);
      ctx.fillStyle = idx === 0 ? '#9A3412' : '#57534E';
      const fillW = Math.max(12, Math.round((Math.min(100, gap.demandPct) / 100) * rightW));
      ctx.fillRect(rightX, barY, fillW, 8);
    });
  }

  // 7. Bottom Footer Rule
  const footY = H - 74;
  ctx.fillStyle = '#141413';
  ctx.fillRect(padX, footY, contentW, 1.5);

  ctx.fillStyle = '#57534E';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('PARSED 100% IN BROWSER · RESUME NEVER UPLOADED TO A SERVER', padX, footY + 28);

  const brandUrl = 'sajal-malhotra.github.io/jobpilot';
  ctx.fillStyle = '#141413';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  const bw = ctx.measureText(brandUrl).width;
  ctx.fillText(brandUrl, W - padX - bw, footY + 28);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to render PNG'));
    }, 'image/png');
  });
}

export async function downloadShareCard(report: RealityCheckReport, candidate: CandidateResume): Promise<void> {
  const blob = await renderShareCardBlob(report, candidate);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `jobpilot-reality-check-${report.editionNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
