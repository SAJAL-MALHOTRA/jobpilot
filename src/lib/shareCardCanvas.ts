// Renders a crisp Apple / Stripe clean white & electric blue PNG report card (1200x675).
// Pure client-side HTML5 Canvas — zero server upload, no personal email or phone leaked.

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

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function strokeRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.stroke();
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

  // 1. Flat warm off-white spec-sheet canvas (no gradients)
  ctx.fillStyle = '#F6F5F1';
  ctx.fillRect(0, 0, W, H);

  // Outer crisp white paper card with hairline border
  ctx.fillStyle = '#FFFFFF';
  fillRoundedRect(ctx, 32, 32, W - 64, H - 64, 12);
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1.5;
  strokeRoundedRect(ctx, 32, 32, W - 64, H - 64, 12);

  const padX = 76;
  const contentW = W - padX * 2;

  // 2. Top Brand Row — Vector Wing J mark (flat cobalt)
  ctx.save();
  ctx.translate(padX, 66);
  ctx.scale(1.06, 1.06);
  ctx.fillStyle = '#1D4ED8';
  ctx.fill(
    new Path2D(
      'M19 4H25.5V20C25.5 25.25 21.25 29 15.5 29C10.9 29 7.5 26.6 6.2 22.6L11.8 20.5C12.4 22.5 13.7 23.6 15.6 23.6C17.9 23.6 19 22.2 19 19.9V4Z',
    ),
  );
  ctx.fill(new Path2D('M5.5 16.5L16.5 5.5V13.8H11.8L5.5 16.5Z'));
  ctx.restore();

  ctx.fillStyle = '#111111';
  ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('JobPilot', padX + 42, 91);

  // Right mono data badge
  const pillText = `${report.totalJobsScanned.toLocaleString()} STARTUP ROLES`;
  ctx.font = '600 12px "JetBrains Mono", monospace';
  const pillW = ctx.measureText(pillText).width + 26;
  ctx.fillStyle = '#F6F5F1';
  fillRoundedRect(ctx, W - padX - pillW, 70, pillW, 28, 6);
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 1;
  strokeRoundedRect(ctx, W - padX - pillW, 70, pillW, 28, 6);
  ctx.fillStyle = '#1D4ED8';
  ctx.fillText(pillText, W - padX - pillW + 13, 88);

  // 3. Role kicker
  ctx.fillStyle = '#2563EB';
  ctx.font = '600 14px "Inter", sans-serif';
  const kicker = `${candidate.roles[0] ?? 'Software Engineer'}${
    candidate.yearsOfExperience !== null ? ` · ${candidate.yearsOfExperience} yrs exp` : ''
  } · ${candidate.skills.length} skills detected`;
  ctx.fillText(kicker, padX, 144);

  // 4. Bold Sans Verdict Headline
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 46px "Plus Jakarta Sans", sans-serif';
  const afterHeadlineY = wrapText(ctx, report.verdictHeadline, padX, 200, contentW, 54, 2);

  // 5. Calm Subline
  ctx.fillStyle = '#475569';
  ctx.font = '400 19px "Inter", sans-serif';
  wrapText(ctx, report.verdictSubline, padX, afterHeadlineY + 8, contentW, 28, 2);

  // Divider
  const midY = 342;
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(padX, midY, contentW, 1);

  // 6. Left: 3 Stat Cards | Right: Top 3 Missing Skills
  const leftW = 470;
  const rightX = padX + leftW + 48;
  const rightW = contentW - leftW - 48;

  const stats = [
    { num: String(report.strongFitCount), label: 'Strong fits', color: '#059669', bg: '#ECFDF5' },
    { num: String(report.goodFitCount), label: 'Good fits', color: '#2563EB', bg: '#EFF6FF' },
    { num: String(report.directEmailFitCount), label: 'Direct emails', color: '#0F172A', bg: '#F8FAFC' },
  ];

  const cardW = (leftW - 24) / 3;
  stats.forEach((st, idx) => {
    const sx = padX + idx * (cardW + 12);
    ctx.fillStyle = st.bg;
    fillRoundedRect(ctx, sx, midY + 24, cardW, 108, 16);
    ctx.fillStyle = st.color;
    ctx.font = '700 40px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(st.num, sx + 18, midY + 78);
    ctx.fillStyle = '#475569';
    ctx.font = '500 13px "Inter", sans-serif';
    ctx.fillText(st.label, sx + 18, midY + 106);
  });

  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px "Inter", sans-serif';
  ctx.fillText('Top detected skills', padX, midY + 168);

  ctx.fillStyle = '#0F172A';
  ctx.font = '500 15px "Inter", sans-serif';
  const stackPreview = candidate.skills.slice(0, 7).join(' · ') || 'No stack tools parsed';
  wrapText(ctx, stackPreview, padX, midY + 194, leftW, 24, 2);

  // Right: Top 3 Missing Skills
  ctx.fillStyle = '#64748B';
  ctx.font = '600 13px "Inter", sans-serif';
  ctx.fillText('Top skills to add next', rightX, midY + 40);

  if (report.topMissingSkills.length === 0) {
    ctx.fillStyle = '#059669';
    ctx.font = '600 17px "Inter", sans-serif';
    ctx.fillText('No major skill gaps across matching roles.', rightX, midY + 86);
  } else {
    report.topMissingSkills.forEach((gap, idx) => {
      const gy = midY + 78 + idx * 56;
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 16px "Inter", sans-serif';
      ctx.fillText(gap.skill, rightX, gy);

      const pctText = `${gap.demandPct}% of matching roles`;
      ctx.fillStyle = '#64748B';
      ctx.font = '500 13px "Inter", sans-serif';
      const pw = ctx.measureText(pctText).width;
      ctx.fillText(pctText, rightX + rightW - pw, gy);

      const barY = gy + 12;
      ctx.fillStyle = '#F1F5F9';
      fillRoundedRect(ctx, rightX, barY, rightW, 9, 4.5);
      ctx.fillStyle = idx === 0 ? '#2563EB' : '#94A3B8';
      const fillW = Math.max(16, Math.round((Math.min(100, gap.demandPct) / 100) * rightW));
      fillRoundedRect(ctx, rightX, barY, fillW, 9, 4.5);
    });
  }

  // 7. Footer
  const footY = H - 82;
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(padX, footY, contentW, 1);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 13px "Inter", sans-serif';
  ctx.fillText('Parsed privately in browser · Resume never leaves your device', padX, footY + 30);

  const brandUrl = 'sajal-malhotra.github.io/jobpilot';
  ctx.fillStyle = '#2563EB';
  ctx.font = '600 13px "Inter", sans-serif';
  const bw = ctx.measureText(brandUrl).width;
  ctx.fillText(brandUrl, W - padX - bw, footY + 30);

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
  a.download = `jobpilot-resume-match-${report.editionNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
