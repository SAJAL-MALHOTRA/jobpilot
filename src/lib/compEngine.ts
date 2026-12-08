// Honest Startup Compensation & ESOP Valuation Engine.
// Supports INR LPA and USD side-by-side with configurable FX conversion,
// stage-calibrated venture dilution, option strike friction, live market
// band parsing from real job postings, and calm counter-offer scripts.

import type { RealJob } from '../types';

export const DEFAULT_FX_RATE = 84.5; // Static manual reference rate (1 USD = 84.5 INR); editable, not a live FX feed
export const MIN_SALARY_BENCHMARK_SAMPLE = 10;

export interface ScenarioMultipliers {
  bear: number;
  base: number;
  bull: number;
}

export const DEFAULT_PRIVATE_MULTIPLIERS: ScenarioMultipliers = {
  bear: 0,
  base: 1.5,
  bull: 4.0,
};

export const DEFAULT_PUBLIC_MULTIPLIERS: ScenarioMultipliers = {
  bear: 0.6,
  base: 1.0,
  bull: 1.8,
};

export type CompCurrency = 'INR_LPA' | 'USD';
export type CompanyStage = 'seed' | 'series_a' | 'series_b_plus' | 'public';

export interface OfferInput {
  label: string; // e.g. "Offer A — Bengaluru Series A"
  currency: CompCurrency;
  baseCash: number; // LPA if INR_LPA, annual USD if USD
  annualBonus: number;
  signingBonus: number;
  equityGrantValue: number; // stated 4-year paper value in same currency
  vestingYears: number; // default 4
  stage: CompanyStage;
  strikeHaircutPct: number; // default 20% for options, 0% for RSUs
}

export interface ScenarioAnnualComp {
  scenario: 'bear_0x' | 'base_1_5x' | 'bull_4x';
  label: string;
  annualEquityUsd: number;
  annualTotalUsd: number;
  annualTotalInrLpa: number;
}

export interface OfferValuation {
  annualCashUsd: number;
  annualCashInrLpa: number;
  scenarios: ScenarioAnnualComp[];
  riskAdjustedAnnualUsd: number;
  riskAdjustedAnnualInrLpa: number;
  dilutionAssumedPct: number;
}

export interface LiveMarketBands {
  usdSampleCount: number;
  medianMinUsd: number;
  medianMaxUsd: number;
  inrSampleCount: number;
}

export interface LiveInrBands {
  inrSampleCount: number;
  medianMinInrLpa: number;
  medianMaxInrLpa: number;
}

export interface CounterOfferParams {
  company: string;
  role: string;
  currentOfferDisplay: string;
  targetOfferDisplay: string;
  competingOfferSummary: string;
  leveragePoint: string;
  candidateName: string;
}

interface StageConfig {
  label: string;
  shortLabel: string;
  dilutionPct: number;
  multipliers: { bear: number; base: number; bull: number };
  weights: { bear: number; base: number; bull: number };
  note: string;
}

export const STAGE_CONFIG: Record<CompanyStage, StageConfig> = {
  seed: {
    label: 'Seed / Pre-Series A',
    shortLabel: 'Seed',
    dilutionPct: 45,
    multipliers: { bear: 0, base: 1.5, bull: 4.0 },
    weights: { bear: 0.6, base: 0.3, bull: 0.1 },
    note: 'Assumes ~45% cumulative dilution through follow-on rounds and high binary wipeout risk.',
  },
  series_a: {
    label: 'Series A',
    shortLabel: 'Series A',
    dilutionPct: 32,
    multipliers: { bear: 0, base: 1.5, bull: 4.0 },
    weights: { bear: 0.45, base: 0.4, bull: 0.15 },
    note: 'Assumes ~32% future dilution across B/C rounds with meaningful illiquidity discount.',
  },
  series_b_plus: {
    label: 'Series B+ / Growth',
    shortLabel: 'Series B+',
    dilutionPct: 18,
    multipliers: { bear: 0, base: 1.5, bull: 4.0 },
    weights: { bear: 0.35, base: 0.5, bull: 0.15 },
    note: 'Assumes ~18% late-stage dilution with moderate preference stack overhang.',
  },
  public: {
    label: 'Public / Liquid RSUs',
    shortLabel: 'Public',
    dilutionPct: 0,
    multipliers: { bear: 0.6, base: 1.0, bull: 1.8 },
    weights: { bear: 0.3, base: 0.55, bull: 0.15 },
    note: 'Liquid public equity: 0% private dilution, modeled across 0.6x / 1.0x / 1.8x market swings.',
  },
};

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

export function sanitizeFxRate(fxRate?: number): number {
  if (typeof fxRate !== 'number' || !Number.isFinite(fxRate) || fxRate <= 0) {
    return DEFAULT_FX_RATE;
  }
  return fxRate;
}

export function inrLpaToUsd(lpa: number, fxRate: number = DEFAULT_FX_RATE): number {
  const safeFx = sanitizeFxRate(fxRate);
  return (sanitizeNonNegative(lpa) * 100_000) / safeFx;
}

export function usdToInrLpa(usd: number, fxRate: number = DEFAULT_FX_RATE): number {
  const safeFx = sanitizeFxRate(fxRate);
  return (sanitizeNonNegative(usd) * safeFx) / 100_000;
}

function toUsd(amount: number, currency: CompCurrency, fxRate: number): number {
  const safe = sanitizeNonNegative(amount);
  return currency === 'INR_LPA' ? inrLpaToUsd(safe, fxRate) : safe;
}

export function evaluateOffer(
  offer: OfferInput,
  fxRate: number = DEFAULT_FX_RATE,
  customPrivateMultipliers?: ScenarioMultipliers,
  customPublicMultipliers?: ScenarioMultipliers,
): OfferValuation {
  const safeFx = sanitizeFxRate(fxRate);
  const stageMeta = STAGE_CONFIG[offer.stage];
  const vestingYears = Math.max(1, sanitizeNonNegative(offer.vestingYears) || 4);
  const strikeHaircutPct = Math.min(100, sanitizeNonNegative(offer.strikeHaircutPct));

  const baseUsd = toUsd(offer.baseCash, offer.currency, safeFx);
  const bonusUsd = toUsd(offer.annualBonus, offer.currency, safeFx);
  const signingAnnualUsd = toUsd(offer.signingBonus, offer.currency, safeFx) / vestingYears;
  const annualCashUsd = baseUsd + bonusUsd + signingAnnualUsd;
  const annualCashInrLpa = usdToInrLpa(annualCashUsd, safeFx);

  // Annual paper grant value before exit multiple, dilution, and fixed option strike exercise cost.
  // Net realized equity = max(0, annualPaper * (1 - dilution) * multiple - annualPaper * (strikePct / 100))
  // Fixed option strike cost does NOT scale with exit multiple or dilution; underwater options expire at $0.
  const annualPaperEquityUsd = toUsd(offer.equityGrantValue, offer.currency, safeFx) / vestingYears;
  const dilutionRetention = 1 - stageMeta.dilutionPct / 100;
  const strikeCostAnnualUsd = annualPaperEquityUsd * (strikeHaircutPct / 100);

  const isPublic = offer.stage === 'public';
  const activeMult = isPublic
    ? {
        bear: sanitizeNonNegative(customPublicMultipliers?.bear ?? stageMeta.multipliers.bear),
        base: sanitizeNonNegative(customPublicMultipliers?.base ?? stageMeta.multipliers.base),
        bull: sanitizeNonNegative(customPublicMultipliers?.bull ?? stageMeta.multipliers.bull),
      }
    : {
        bear: sanitizeNonNegative(customPrivateMultipliers?.bear ?? stageMeta.multipliers.bear),
        base: sanitizeNonNegative(customPrivateMultipliers?.base ?? stageMeta.multipliers.base),
        bull: sanitizeNonNegative(customPrivateMultipliers?.bull ?? stageMeta.multipliers.bull),
      };

  const realizedForMultiple = (mult: number): number =>
    Math.max(0, annualPaperEquityUsd * dilutionRetention * mult - strikeCostAnnualUsd);

  const bearEquityUsd = realizedForMultiple(activeMult.bear);
  const baseEquityUsd = realizedForMultiple(activeMult.base);
  const bullEquityUsd = realizedForMultiple(activeMult.bull);

  const fmtMult = (n: number) => (Number.isInteger(n) ? `${n}x` : `${Number(n.toFixed(2))}x`);

  const scenarios: ScenarioAnnualComp[] = [
    {
      scenario: 'bear_0x',
      label: isPublic ? `Bear · ${fmtMult(activeMult.bear)} Drawdown` : `Bear · ${fmtMult(activeMult.bear)} Illiquid`,
      annualEquityUsd: Math.round(bearEquityUsd),
      annualTotalUsd: Math.round(annualCashUsd + bearEquityUsd),
      annualTotalInrLpa: Number(usdToInrLpa(annualCashUsd + bearEquityUsd, safeFx).toFixed(2)),
    },
    {
      scenario: 'base_1_5x',
      label: isPublic ? `Base · ${fmtMult(activeMult.base)} Flat` : `Base · ${fmtMult(activeMult.base)} Exit`,
      annualEquityUsd: Math.round(baseEquityUsd),
      annualTotalUsd: Math.round(annualCashUsd + baseEquityUsd),
      annualTotalInrLpa: Number(usdToInrLpa(annualCashUsd + baseEquityUsd, safeFx).toFixed(2)),
    },
    {
      scenario: 'bull_4x',
      label: isPublic ? `Bull · ${fmtMult(activeMult.bull)} Breakout` : `Bull · ${fmtMult(activeMult.bull)} Breakout`,
      annualEquityUsd: Math.round(bullEquityUsd),
      annualTotalUsd: Math.round(annualCashUsd + bullEquityUsd),
      annualTotalInrLpa: Number(usdToInrLpa(annualCashUsd + bullEquityUsd, safeFx).toFixed(2)),
    },
  ];

  const expectedEquityUsd =
    bearEquityUsd * stageMeta.weights.bear +
    baseEquityUsd * stageMeta.weights.base +
    bullEquityUsd * stageMeta.weights.bull;

  const riskAdjustedAnnualUsd = Math.round(annualCashUsd + expectedEquityUsd);
  const riskAdjustedAnnualInrLpa = Number(usdToInrLpa(riskAdjustedAnnualUsd, safeFx).toFixed(2));

  return {
    annualCashUsd: Math.round(annualCashUsd),
    annualCashInrLpa: Number(annualCashInrLpa.toFixed(2)),
    scenarios,
    riskAdjustedAnnualUsd,
    riskAdjustedAnnualInrLpa,
    dilutionAssumedPct: stageMeta.dilutionPct,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

// Parse explicit annual USD ranges such as "$140k-$190k", "$180,000 - $240,000", "$135-$155k", "$200-260K"
// Excludes non-USD prefixes (CA$, CAD $, AU$, NZ$, SG$, HK$) and non-annual units (/hr, /month, CAD, EUR, GBP).
const USD_RANGE_RE =
  /(?:^|[^A-Za-z£€₹])\$(\d{2,3}(?:,\d{3})+|\d{2,3}(?:\.\d+)?)\s*([kK])?\s*(?:[-–—]|to)\s*\$?(\d{2,3}(?:,\d{3})+|\d{2,3}(?:\.\d+)?)\s*([kK])?(?![\d])(?:\s*(USD|CAD|AUD|SGD|NZD|EUR|GBP|\/hr|\/hour|per\s*hour|\/mo|\/month|per\s*month))?/gi;

const NON_USD_PREFIX_RE = /(?:CA|CAD|AU|AUD|NZ|NZD|SG|SGD|HK|HKD|MX)\s*$/i;
const DISQUALIFY_SUFFIX_RE = /^(?:CAD|AUD|SGD|NZD|EUR|GBP|\/hr|\/hour|per\s*hour|\/mo|\/month|per\s*month)$/i;

function parseUsdToken(rawNum: string, hasK: boolean, partnerHasK: boolean): number {
  const cleaned = Number(rawNum.replace(/,/g, ''));
  if (!Number.isFinite(cleaned) || cleaned <= 0) return 0;
  if (hasK) return cleaned * 1000;
  if (cleaned < 1000 && partnerHasK) return cleaned * 1000;
  return cleaned;
}

function extractUsdRange(text: string): [number, number] | null {
  if (!text) return null;
  USD_RANGE_RE.lastIndex = 0;

  let match: RegExpExecArray | null = USD_RANGE_RE.exec(text);
  while (match !== null) {
    const matchStart = match.index;
    const prefixWindow = text.slice(Math.max(0, matchStart - 6), matchStart + 1);
    const suffix = (match[5] ?? '').trim();

    if (!NON_USD_PREFIX_RE.test(prefixWindow) && !DISQUALIFY_SUFFIX_RE.test(suffix)) {
      const k1 = Boolean(match[2]);
      const k2 = Boolean(match[4]);
      const rawA = parseUsdToken(match[1], k1, k2);
      const rawB = parseUsdToken(match[3], k2, k1);

      // Guard against trailing "/hr" or "/month" immediately following uncaptured whitespace/punctuation
      const trailingWindow = text.slice(match.index + match[0].length, match.index + match[0].length + 14);
      const isHourlyOrMonthly = /^\s*(?:\/|\bper\s+)(?:hr|hour|mo|month|wk|week|day)\b/i.test(trailingWindow);
      const isNonUsdTrailing = /^\s*\b(?:CAD|AUD|SGD|NZD|EUR|GBP)\b/i.test(trailingWindow);

      if (!isHourlyOrMonthly && !isNonUsdTrailing) {
        const low = Math.min(rawA, rawB);
        const high = Math.max(rawA, rawB);
        if (low >= 40_000 && high <= 900_000 && high >= low) {
          return [Math.round(low), Math.round(high)];
        }
      }
    }

    match = USD_RANGE_RE.exec(text);
  }

  return null;
}

// Matches INR LPA disclosures such as "₹12–22 LPA", "₹45-65 LPA", "INR 30-45 LPA", "25-40 LPA", "₹30L - ₹45L"
const INR_LPA_RANGE_RE =
  /(?:(?:₹|INR\s*|Rs\.?\s*)(\d{1,3}(?:\.\d+)?)\s*(?:L|Lakhs?|LPA)?\s*(?:[-–—]|to)\s*(?:₹|INR\s*|Rs\.?\s*)?(\d{1,3}(?:\.\d+)?)\s*(?:LPA|Lakhs?|L\b)|\b(\d{1,3}(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d{1,3}(?:\.\d+)?)\s*\bLPA\b)/i;

function extractInrLpaRange(text: string): [number, number] | null {
  if (!text) return null;
  const m = text.match(INR_LPA_RANGE_RE);
  if (!m) return null;
  const a = Number(m[1] ?? m[3]);
  const b = Number(m[2] ?? m[4]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  if (low >= 3 && high <= 300) {
    return [low, high];
  }
  return null;
}

export function extractLiveMarketBands(jobs: RealJob[]): LiveMarketBands {
  const usdMins: number[] = [];
  const usdMaxs: number[] = [];
  let inrSampleCount = 0;

  for (const job of jobs) {
    const primaryField = job.salary || '';
    const usdRange = extractUsdRange(primaryField);
    if (usdRange) {
      usdMins.push(usdRange[0]);
      usdMaxs.push(usdRange[1]);
    }

    const inrRange = extractInrLpaRange(primaryField) ?? extractInrLpaRange(job.text);
    if (inrRange) {
      inrSampleCount += 1;
    }
  }

  return {
    usdSampleCount: usdMins.length,
    medianMinUsd: Math.round(median(usdMins)),
    medianMaxUsd: Math.round(median(usdMaxs)),
    inrSampleCount,
  };
}

export function extractLiveInrBands(jobs: RealJob[]): LiveInrBands {
  const mins: number[] = [];
  const maxs: number[] = [];

  for (const job of jobs) {
    const range = extractInrLpaRange(job.salary || '') ?? extractInrLpaRange(job.text);
    if (range) {
      mins.push(range[0]);
      maxs.push(range[1]);
    }
  }

  return {
    inrSampleCount: mins.length,
    medianMinInrLpa: Number(median(mins).toFixed(1)),
    medianMaxInrLpa: Number(median(maxs).toFixed(1)),
  };
}

export function formatUsd(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}$${abs.toLocaleString('en-US')}`;
}

export function formatUsdCompact(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  if (abs >= 1000) {
    const k = abs / 1000;
    const formatted = k >= 100 || Number.isInteger(k) ? Math.round(k).toString() : k.toFixed(1);
    return `${sign}$${formatted}k`;
  }
  return `${sign}$${abs}`;
}

export function formatInrLpa(lpa: number): string {
  const safe = Number.isFinite(lpa) ? lpa : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  return `${sign}₹${abs.toFixed(1)} LPA`;
}

export function formatCompDisplay(
  usd: number,
  inrLpa: number,
  displayCurrency: CompCurrency,
): string {
  return displayCurrency === 'INR_LPA' ? formatInrLpa(inrLpa) : formatUsd(usd);
}

export function buildCounterOfferEmail(params: CounterOfferParams): {
  subject: string;
  body: string;
} {
  const company = params.company.trim() || 'your team';
  const role = params.role.trim() || 'Engineering';
  const currentOffer = params.currentOfferDisplay.trim() || 'the current package';
  const targetOffer = params.targetOfferDisplay.trim() || 'an adjusted cash/equity mix';
  const competing = params.competingOfferSummary.trim();
  const leverage = params.leveragePoint.trim();
  const signoff =
    params.candidateName.trim() && params.candidateName.trim() !== 'Candidate'
      ? params.candidateName.trim()
      : '[Your name]';

  const subject = `${role} offer — ${company} (compensation discussion)`;

  const paragraphs: string[] = [
    `Hi ${company} team,`,
    `Thank you for sending over the ${role} offer (${currentOffer}). After speaking with the team, ${company} is my first choice and I'd like to find a way to sign quickly.`,
  ];

  const rationaleParts: string[] = [];
  if (competing) {
    rationaleParts.push(
      `To be transparent on timing and market benchmarks, I am currently weighing ${competing}.`,
    );
  }
  if (leverage) {
    rationaleParts.push(
      `Given my background in ${leverage}, I expect to contribute directly to production milestones from week one.`,
    );
  }
  if (rationaleParts.length > 0) {
    paragraphs.push(rationaleParts.join(' '));
  }

  paragraphs.push(
    `If we can move the package to ${targetOffer} — whether through base cash or a signing bridge to balance illiquid equity risk — I am ready to accept and wrap up my search immediately.`,
  );

  paragraphs.push(`Happy to jump on a 10-minute call today or tomorrow to align on numbers.\n\nBest,\n${signoff}`);

  return {
    subject,
    body: paragraphs.join('\n\n'),
  };
}
