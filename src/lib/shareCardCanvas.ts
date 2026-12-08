// Draws a print-quality Swiss Field Instrument "Reality Check Dossier" PNG
// straight onto an HTML5 <canvas> (1200x675, ideal for LinkedIn, X, and WhatsApp).
// Archival Stock (#EFECE4) + Obsidian Masthead (#111110) + Signal Vermilion (#D9381E).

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

  // 1. Archival drafting stock background
  ctx.fillStyle = '#EFECE4';
  ctx.fillRect(0, 0, W, H);

  // Outer architectural ink border
  ctx.strokeStyle = '#111110';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  // 2. Full-width Obsidian Instrument Header Band
  ctx.fillStyle = '#111110';
  ctx.fillRect(20, 20, W - 40, 62);

  // Vermilion indicator dot
  ctx.fillStyle = '#D9381E';
  ctx.beginPath();
  ctx.arc(54, 51, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F9F7F2';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText('JOBPILOT // RESUME REALITY CHECK', 72, 56);

  const rightMeta = `${report.editionNumber} · ${report.totalJobsScanned} LIVE ROLES`;
  const rightMetaW = ctx.measureText(rightMeta).width;
  ctx.fillStyle = '#B8B2A6';
  ctx.fillText(rightMeta, W - 52 - rightMetaW, 56);

  const padX = 56;
  const contentW = W - padX * 2;

  // 3. Role kicker
  ctx.fillStyle = '#D9381E';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  const kicker = `${(candidate.roles[0] ?? 'Software Engineer').toUpperCase()}${
    candidate.yearsOfExperience !== null ? ` // ${candidate.yearsOfExperience} YRS EXP` : ''
  } // ${candidate.skills.length} SKILLS PARSED`;
  ctx.fillText(kicker, padX, 126);

  // 4. Big Fraunces Optical Serif Verdict Headline
  ctx.fillStyle = '#111110';
  ctx.font = '600 54px "Fraunces", Georgia, serif';
  const afterHeadlineY = wrapText(ctx, report.verdictHeadline, padX, 188, contentW, 60, 2);

  // 5. Subline
  ctx.fillStyle = '#4A4741';
  ctx.font = '400 19px "Plus Jakarta Sans", sans-serif';
  wrapText(ctx, report.verdictSubline, padX, afterHeadlineY + 8, contentW, 28, 2);

  // Strong Swiss Rule
  const midY = 340;
  ctx.fillStyle = '#111110';
  ctx.fillRect(padX, midY, contentW, 1.5);

  // 6. Left column: 3 crisp numbers; Right column: Top 3 Missing Skills bars
  const leftW = 470;
  const rightX = padX + leftW + 52;
  const rightW = contentW - leftW - 52;

  // Vertical rule
  ctx.fillStyle = '#CFC9BC';
  ctx.fillRect(padX + leftW + 24, midY + 14, 1, 224);

  // Left heading
  ctx.fillStyle = '#767168';
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText('01 // LIVE MARKET STANDING', padX, midY + 34);

  const stats = [
    { num: String(report.strongFitCount), label: 'Strong fits', accent: '#0D6847' },
    { num: String(report.goodFitCount), label: 'Good fits', accent: '#111110' },
    { num: String(report.directEmailFitCount), label: 'Direct emails', accent: '#111110' },
  ];

  const colW = leftW / 3;
  stats.forEach((st, idx) => {
    const sx = padX + idx * colW;
    ctx.fillStyle = st.accent;
    ctx.font = '600 52px "Fraunces", Georgia, serif';
    ctx.fillText(st.num, sx, midY + 102);

    ctx.fillStyle = '#4A4741';
    ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(st.label, sx, midY + 128);
  });

  ctx.fillStyle = '#767168';
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText('02 // STRONGEST DETECTED STACK', padX, midY + 178);

  ctx.fillStyle = '#111110';
  ctx.font = '600 15px "Plus Jakarta Sans", sans-serif';
  const stackPreview = candidate.skills.slice(0, 7).join(' · ') || 'No stack tools parsed';
  wrapText(ctx, stackPreview, padX, midY + 206, leftW, 24, 2);

  // Right: Top 3 Missing Skills
  ctx.fillStyle = '#D9381E';
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText('03 // TOP MISSING SKILLS BY LIVE DEMAND', rightX, midY + 34);

  if (report.topMissingSkills.length === 0) {
    ctx.fillStyle = '#0D6847';
    ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('No glaring skill gaps across matching roles.', rightX, midY + 90);
  } else {
    report.topMissingSkills.forEach((gap, idx) => {
      const gy = midY + 74 + idx * 60;
      ctx.fillStyle = '#111110';
      ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`0${idx + 1} ${gap.skill}`, rightX, gy);

      const pctText = `${gap.demandPct}% (${gap.demandCount} roles)`;
      ctx.fillStyle = '#4A4741';
      ctx.font = '500 12px "JetBrains Mono", monospace';
      const pw = ctx.measureText(pctText).width;
      ctx.fillText(pctText, rightX + rightW - pw, gy);

      const barY = gy + 12;
      ctx.fillStyle = '#DDD7CA';
      ctx.fillRect(rightX, barY, rightW, 8);
      ctx.fillStyle = idx === 0 ? '#D9381E' : '#111110';
      const fillW = Math.max(12, Math.round((Math.min(100, gap.demandPct) / 100) * rightW));
      ctx.fillRect(rightX, barY, fillW, 8);
    });
  }

  // 7. Bottom Footer Rule
  const footY = H - 72;
  ctx.fillStyle = '#111110';
  ctx.fillRect(padX, footY, contentW, 1.5);

  ctx.fillStyle = '#4A4741';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText('PARSED 100% LOCALLY IN BROWSER · ZERO UPLOAD', padX, footY + 28);

  const brandUrl = 'sajal-malhotra.github.io/jobpilot';
  ctx.fillStyle = '#111110';
  ctx.font = '600 12px "JetBrains Mono", monospace';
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
