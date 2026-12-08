import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { RealJob } from '../types';
import { isCheckoutConfigured } from '../lib/platformClient';
import {
  DEFAULT_FX_RATE,
  DEFAULT_PRIVATE_MULTIPLIERS,
  MIN_SALARY_BENCHMARK_SAMPLE,
  STAGE_CONFIG,
  buildCounterOfferEmail,
  evaluateOffer,
  extractLiveInrBands,
  extractLiveMarketBands,
  formatCompDisplay,
  formatInrLpa,
  formatUsd,
  formatUsdCompact,
  inrLpaToUsd,
  sanitizeFxRate,
  usdToInrLpa,
  type CompCurrency,
  type CompanyStage,
  type OfferInput,
  type ScenarioMultipliers,
} from '../lib/compEngine';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Lock,
  RefreshCw,
  Scale,
  TrendingUp,
} from 'lucide-react';

export interface CompNegotiatorViewProps {
  jobs: RealJob[];
  candidateName?: string;
  isPro: boolean;
  onOpenPricing: () => void;
}

const DEFAULT_OFFER_A: OfferInput = {
  label: 'Offer A — Bengaluru Series A',
  currency: 'INR_LPA',
  baseCash: 36,
  annualBonus: 0,
  signingBonus: 0,
  equityGrantValue: 24,
  vestingYears: 4,
  stage: 'series_a',
  strikeHaircutPct: 20,
};

const DEFAULT_OFFER_B: OfferInput = {
  label: 'Offer B — Remote US Seed',
  currency: 'USD',
  baseCash: 110000,
  annualBonus: 0,
  signingBonus: 0,
  equityGrantValue: 60000,
  vestingYears: 4,
  stage: 'seed',
  strikeHaircutPct: 20,
};

const STAGE_ORDER: CompanyStage[] = ['seed', 'series_a', 'series_b_plus', 'public'];

interface OfferEditorCardProps {
  code: 'A' | 'B';
  accentClass: string;
  offer: OfferInput;
  fxRate: number;
  displayCurrency: CompCurrency;
  annualCashUsd: number;
  annualCashInrLpa: number;
  riskAdjustedAnnualUsd: number;
  riskAdjustedAnnualInrLpa: number;
  dilutionAssumedPct: number;
  onChange: (next: OfferInput) => void;
}

const OfferEditorCard: React.FC<OfferEditorCardProps> = ({
  code,
  accentClass,
  offer,
  fxRate,
  displayCurrency,
  annualCashUsd,
  annualCashInrLpa,
  riskAdjustedAnnualUsd,
  riskAdjustedAnnualInrLpa,
  dilutionAssumedPct,
  onChange,
}) => {
  const isInr = offer.currency === 'INR_LPA';
  const unitSuffix = isInr ? 'LPA' : 'USD';
  const equityUnit = isInr ? '₹ Lakhs (4-yr)' : 'USD (4-yr)';
  const signingUnit = isInr ? '₹ Lakhs' : 'USD';

  const handleCurrencySwitch = (nextCurrency: CompCurrency) => {
    if (nextCurrency === offer.currency) return;
    const convert = (val: number): number => {
      if (nextCurrency === 'USD') {
        return Math.round(inrLpaToUsd(val, fxRate) / 500) * 500;
      }
      return Number(usdToInrLpa(val, fxRate).toFixed(1));
    };

    onChange({
      ...offer,
      currency: nextCurrency,
      baseCash: convert(offer.baseCash),
      annualBonus: convert(offer.annualBonus),
      signingBonus: convert(offer.signingBonus),
      equityGrantValue: convert(offer.equityGrantValue),
    });
  };

  const handleStageChange = (nextStage: CompanyStage) => {
    let nextHaircut = offer.strikeHaircutPct;
    if (nextStage === 'public') {
      nextHaircut = 0;
    } else if (offer.stage === 'public' && offer.strikeHaircutPct === 0) {
      nextHaircut = 20;
    }
    onChange({
      ...offer,
      stage: nextStage,
      strikeHaircutPct: nextHaircut,
    });
  };

  const handleNumericField = (
    field: 'baseCash' | 'annualBonus' | 'signingBonus' | 'equityGrantValue' | 'vestingYears' | 'strikeHaircutPct',
    raw: string,
  ) => {
    const parsed = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(parsed)) return;
    onChange({
      ...offer,
      [field]: Math.max(0, parsed),
    });
  };

  const cashPrimary = formatCompDisplay(annualCashUsd, annualCashInrLpa, displayCurrency);
  const cashSecondary =
    displayCurrency === 'INR_LPA' ? formatUsd(annualCashUsd) : formatInrLpa(annualCashInrLpa);
  const evPrimary = formatCompDisplay(
    riskAdjustedAnnualUsd,
    riskAdjustedAnnualInrLpa,
    displayCurrency,
  );
  const evSecondary =
    displayCurrency === 'INR_LPA'
      ? formatUsd(riskAdjustedAnnualUsd)
      : formatInrLpa(riskAdjustedAnnualInrLpa);

  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden flex flex-col justify-between">
      <div>
        {/* Card header */}
        <div className="px-5 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={`inline-flex items-center justify-center w-7 h-7 text-xs font-mono-data font-bold rounded-full shrink-0 ${accentClass}`}
            >
              {code}
            </span>
            <input
              type="text"
              value={offer.label}
              onChange={(e) => onChange({ ...offer, label: e.target.value })}
              aria-label={`Offer ${code} label`}
              className="w-full min-w-0 bg-transparent text-sm font-semibold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none py-0.5 transition-colors"
            />
          </div>

          <div
            className="inline-flex items-center bg-slate-100 p-0.5 rounded-full border border-slate-200/80 shrink-0"
            role="group"
            aria-label={`Offer ${code} currency`}
          >
            <button
              type="button"
              onClick={() => handleCurrencySwitch('INR_LPA')}
              className={`px-3 py-1 text-xs font-medium rounded-full transition-all cursor-pointer ${
                isInr
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ₹ LPA
            </button>
            <button
              type="button"
              onClick={() => handleCurrencySwitch('USD')}
              className={`px-3 py-1 text-xs font-medium rounded-full transition-all cursor-pointer ${
                !isInr
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              $ USD
            </button>
          </div>
        </div>

        {/* Inputs grid */}
        <div className="p-5 space-y-5">
          {/* Company Stage */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-600">
                Company stage &amp; expected dilution
              </label>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-mono-data text-[11px] font-medium">
                -{dilutionAssumedPct}% dilution
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {STAGE_ORDER.map((stageKey) => {
                const cfg = STAGE_CONFIG[stageKey];
                const active = offer.stage === stageKey;
                return (
                  <button
                    key={stageKey}
                    type="button"
                    onClick={() => handleStageChange(stageKey)}
                    className={`px-3 py-2 text-left border rounded-xl transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-50 text-blue-900 border-blue-500 ring-1 ring-blue-500/20'
                        : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="text-xs font-semibold leading-tight">{cfg.shortLabel}</div>
                    <div
                      className={`text-[11px] font-mono-data mt-0.5 ${
                        active ? 'text-blue-700' : 'text-slate-500'
                      }`}
                    >
                      {cfg.dilutionPct}% dil.
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cash components */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Base cash ({unitSuffix})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 1 : 5000}
                value={offer.baseCash}
                onChange={(e) => handleNumericField('baseCash', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl font-mono-data text-sm text-slate-900 transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Annual bonus ({unitSuffix})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 0.5 : 1000}
                value={offer.annualBonus}
                onChange={(e) => handleNumericField('annualBonus', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl font-mono-data text-sm text-slate-900 transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Signing ({signingUnit})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 1 : 2500}
                value={offer.signingBonus}
                onChange={(e) => handleNumericField('signingBonus', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl font-mono-data text-sm text-slate-900 transition-colors"
              />
            </label>
          </div>

          {/* Equity components */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100">
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                ESOP / RSU ({equityUnit})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 2 : 5000}
                value={offer.equityGrantValue}
                onChange={(e) => handleNumericField('equityGrantValue', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl font-mono-data text-sm text-slate-900 transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Vesting (years)
              </span>
              <input
                type="number"
                min={1}
                max={10}
                step={1}
                value={offer.vestingYears}
                onChange={(e) => handleNumericField('vestingYears', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl font-mono-data text-sm text-slate-900 transition-colors"
              />
            </label>

            <div>
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <label
                  htmlFor={`strike-${code}`}
                  className="text-xs font-medium text-slate-600 truncate"
                >
                  Strike haircut %
                </label>
                <div className="inline-flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onChange({ ...offer, strikeHaircutPct: 0 })}
                    className={`px-2 py-0.5 text-[10px] font-medium rounded-full transition-colors cursor-pointer ${
                      offer.strikeHaircutPct === 0
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    RSU 0%
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ ...offer, strikeHaircutPct: 20 })}
                    className={`px-2 py-0.5 text-[10px] font-medium rounded-full transition-colors cursor-pointer ${
                      offer.strikeHaircutPct === 20
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    ISO 20%
                  </button>
                </div>
              </div>
              <input
                id={`strike-${code}`}
                type="number"
                min={0}
                max={100}
                step={5}
                value={offer.strikeHaircutPct}
                onChange={(e) => handleNumericField('strikeHaircutPct', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl font-mono-data text-sm text-slate-900 transition-colors"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom summary readout */}
      <div className="px-5 py-4 bg-slate-50/70 border-t border-slate-200/80 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs font-medium text-slate-500">Guaranteed annual cash</div>
          <div className="font-mono-data text-lg font-bold text-slate-900 mt-0.5">{cashPrimary}</div>
          <div className="font-mono-data text-xs text-slate-500">{cashSecondary} / yr</div>
        </div>

        <div className="border-l border-slate-200/80 pl-4">
          <div className="text-xs font-medium text-slate-500">Risk-adjusted annual value</div>
          <div className="font-mono-data text-lg font-bold text-emerald-700 mt-0.5">{evPrimary}</div>
          <div className="font-mono-data text-xs text-slate-500">{evSecondary} / yr</div>
        </div>
      </div>
    </div>
  );
};

export const CompNegotiatorView: React.FC<CompNegotiatorViewProps> = ({
  jobs,
  candidateName,
  isPro,
  onOpenPricing,
}) => {
  const [displayCurrency, setDisplayCurrency] = useState<CompCurrency>('INR_LPA');
  const [fxRateInput, setFxRateInput] = useState<string>(String(DEFAULT_FX_RATE));
  const [offerA, setOfferA] = useState<OfferInput>(DEFAULT_OFFER_A);
  const [offerB, setOfferB] = useState<OfferInput>(DEFAULT_OFFER_B);
  const [privateMultipliers, setPrivateMultipliers] = useState<ScenarioMultipliers>(
    DEFAULT_PRIVATE_MULTIPLIERS,
  );

  // Counter-offer script state
  const [company, setCompany] = useState<string>('Bengaluru Series A Startup');
  const [role, setRole] = useState<string>('Senior Software Engineer');
  const [currentOfferDisplay, setCurrentOfferDisplay] = useState<string>(
    '₹36 LPA base + ₹24L 4-yr ESOP',
  );
  const [targetOfferDisplay, setTargetOfferDisplay] = useState<string>(
    '₹44 LPA base + ₹24L 4-yr ESOP',
  );
  const [competingOfferSummary, setCompetingOfferSummary] = useState<string>(
    'a Remote US Seed offer at $110k cash (~₹93 LPA) + $60k options',
  );
  const [leveragePoint, setLeveragePoint] = useState<string>(
    'shipping production backend systems, owning zero-downtime migrations, and ramping without hand-holding',
  );
  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'email' | 'subject' | null>(null);

  const fxRate = useMemo(() => {
    const parsed = Number(fxRateInput);
    return sanitizeFxRate(parsed);
  }, [fxRateInput]);

  const valA = useMemo(
    () => evaluateOffer(offerA, fxRate, privateMultipliers),
    [offerA, fxRate, privateMultipliers],
  );
  const valB = useMemo(
    () => evaluateOffer(offerB, fxRate, privateMultipliers),
    [offerB, fxRate, privateMultipliers],
  );

  const marketBands = useMemo(() => extractLiveMarketBands(jobs), [jobs]);
  const inrBands = useMemo(() => extractLiveInrBands(jobs), [jobs]);

  const effectiveCandidateName = nameOverride ?? candidateName ?? '';

  const counterEmail = useMemo(
    () =>
      buildCounterOfferEmail({
        company,
        role,
        currentOfferDisplay,
        targetOfferDisplay,
        competingOfferSummary,
        leveragePoint,
        candidateName: effectiveCandidateName,
      }),
    [
      company,
      role,
      currentOfferDisplay,
      targetOfferDisplay,
      competingOfferSummary,
      leveragePoint,
      effectiveCandidateName,
    ],
  );

  // Global max scale across all 3 scenarios for Offer A & B
  const maxScenarioUsd = useMemo(() => {
    const values = [
      ...valA.scenarios.map((s) => s.annualTotalUsd),
      ...valB.scenarios.map((s) => s.annualTotalUsd),
      1,
    ];
    return Math.max(...values);
  }, [valA, valB]);

  const cashWinner = valA.annualCashUsd >= valB.annualCashUsd ? 'A' : 'B';
  const cashDeltaUsd = Math.abs(valA.annualCashUsd - valB.annualCashUsd);
  const cashDeltaLpa = Math.abs(valA.annualCashInrLpa - valB.annualCashInrLpa);

  const evWinner = valA.riskAdjustedAnnualUsd >= valB.riskAdjustedAnnualUsd ? 'A' : 'B';
  const evDeltaUsd = Math.abs(valA.riskAdjustedAnnualUsd - valB.riskAdjustedAnnualUsd);
  const evDeltaLpa = Math.abs(valA.riskAdjustedAnnualInrLpa - valB.riskAdjustedAnnualInrLpa);

  const handleResetDefaults = () => {
    setOfferA(DEFAULT_OFFER_A);
    setOfferB(DEFAULT_OFFER_B);
    setFxRateInput(String(DEFAULT_FX_RATE));
    setPrivateMultipliers(DEFAULT_PRIVATE_MULTIPLIERS);
  };

  const handleSyncCounterFromOffers = () => {
    const offerASummary =
      offerA.currency === 'INR_LPA'
        ? `₹${offerA.baseCash} LPA base + ₹${offerA.equityGrantValue}L ${offerA.vestingYears}-yr ESOP`
        : `${formatUsd(offerA.baseCash)} base + ${formatUsd(offerA.equityGrantValue)} ${offerA.vestingYears}-yr equity`;

    const targetBase =
      offerA.currency === 'INR_LPA'
        ? `₹${Math.round(offerA.baseCash * 1.18)} LPA base + ₹${offerA.equityGrantValue}L ESOP`
        : `${formatUsd(Math.round((offerA.baseCash * 1.15) / 1000) * 1000)} base + ${formatUsd(offerA.equityGrantValue)} equity`;

    const offerBSummary =
      offerB.currency === 'USD'
        ? `${offerB.label} at ${formatUsd(valB.annualCashUsd)} cash (~${formatInrLpa(valB.annualCashInrLpa)}) + ${formatUsd(offerB.equityGrantValue)} equity`
        : `${offerB.label} at ${formatInrLpa(valB.annualCashInrLpa)} cash + ₹${offerB.equityGrantValue}L equity`;

    setCompany(offerA.label.replace(/^Offer\s+[AB]\s*[—\-–:]\s*/i, '') || 'your team');
    setCurrentOfferDisplay(offerASummary);
    setTargetOfferDisplay(targetBase);
    setCompetingOfferSummary(offerBSummary);
  };

  const handleCopy = async (kind: 'email' | 'subject') => {
    const text =
      kind === 'subject'
        ? counterEmail.subject
        : `Subject: ${counterEmail.subject}\n\n${counterEmail.body}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      toast.success(kind === 'subject' ? 'Counter-offer subject copied' : 'Counter-offer email copied');
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === kind ? null : curr));
      }, 2200);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const marketMedianMinInrLpa = usdToInrLpa(marketBands.medianMinUsd, fxRate);
  const marketMedianMaxInrLpa = usdToInrLpa(marketBands.medianMaxUsd, fxRate);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-8 animate-paper-reveal">
      {/* Page Header */}
      <section className="bg-white border border-slate-200/80 rounded-2xl shadow-sm p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                Offer &amp; Equity
              </span>
              {isPro ? (
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-xs font-medium">
                  {isCheckoutConfigured() ? 'Pro active' : 'Unlocked · Free static build'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="inline-flex items-center px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
                >
                  Free preview · Upgrade to Pro
                </button>
              )}
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
              Offer &amp; Equity Calculator
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Startup paper equity isn&apos;t cash. Compare INR LPA and USD offers on the same sheet
              after stage-based dilution, option strike costs, and Bear, Base, and Bull exit outcomes.
            </p>
          </div>

          {/* Display controls */}
          <div className="flex flex-col sm:items-end gap-3 min-w-0 max-w-full">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-medium text-slate-500">Display unit</span>
              <div
                className="inline-flex items-center bg-slate-100 p-1 rounded-full border border-slate-200/80"
                role="group"
                aria-label="Display currency"
              >
                <button
                  type="button"
                  onClick={() => setDisplayCurrency('INR_LPA')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-all cursor-pointer ${
                    displayCurrency === 'INR_LPA'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  INR ₹ LPA
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayCurrency('USD')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-all cursor-pointer ${
                    displayCurrency === 'USD'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  USD $
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-xs text-slate-600">1 USD = ₹</span>
                <input
                  type="number"
                  min={10}
                  max={250}
                  step={0.5}
                  value={fxRateInput}
                  onChange={(e) => setFxRateInput(e.target.value)}
                  aria-label="INR per USD FX rate"
                  className="w-14 bg-transparent font-mono-data text-xs font-semibold text-slate-900 focus:outline-none text-right"
                />
              </label>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-xl transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                <span>Reset</span>
              </button>
            </div>
            <span className="text-[11px] text-slate-500 leading-relaxed max-w-full break-words sm:text-right">
              Default ₹{DEFAULT_FX_RATE}/USD is a static manual reference (Dec 2024) — edit to current FX; not a live feed.
            </span>
          </div>
        </div>
      </section>

      {/* Live Market Benchmarks */}
      <section className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-6 py-3.5 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600" />
            <span className="text-sm font-semibold text-slate-900">
              Posted salary ranges in current feed
            </span>
          </div>
          <span className="text-xs text-slate-500">
            Parsed from {jobs.length.toLocaleString('en-US')} job listings · posted ranges are not accepted offers (min sample n={MIN_SALARY_BENCHMARK_SAMPLE})
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200/80">
          <div className="p-5 sm:p-6">
            <div className="text-xs font-medium text-slate-500">
              Posted USD listing median (n = {marketBands.usdSampleCount})
            </div>
            {marketBands.usdSampleCount >= MIN_SALARY_BENCHMARK_SAMPLE ? (
              <>
                <div className="font-mono-data text-2xl font-bold text-slate-900 mt-1.5">
                  {formatUsdCompact(marketBands.medianMinUsd)} –{' '}
                  {formatUsdCompact(marketBands.medianMaxUsd)}
                </div>
                <div className="text-xs text-slate-600 mt-1.5">
                  <span className="font-mono-data">
                    ≈ {formatInrLpa(marketMedianMinInrLpa)} – {formatInrLpa(marketMedianMaxInrLpa)}
                  </span>{' '}
                  ·{' '}
                  <span className="text-emerald-700 font-medium">
                    n = {marketBands.usdSampleCount} posted ranges
                  </span>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500 mt-2">
                Median hidden — insufficient sample (n = {marketBands.usdSampleCount}; minimum n = {MIN_SALARY_BENCHMARK_SAMPLE} required).
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6">
            <div className="text-xs font-medium text-slate-500">
              Posted India INR listing median (n = {inrBands.inrSampleCount})
            </div>
            {inrBands.inrSampleCount >= MIN_SALARY_BENCHMARK_SAMPLE ? (
              <>
                <div className="font-mono-data text-2xl font-bold text-slate-900 mt-1.5">
                  ₹{inrBands.medianMinInrLpa} – ₹{inrBands.medianMaxInrLpa} LPA
                </div>
                <div className="text-xs text-slate-600 mt-1.5">
                  Posted range median across{' '}
                  <span className="text-emerald-700 font-medium">
                    n = {inrBands.inrSampleCount} INR listings
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="font-mono-data text-base font-semibold text-slate-900 mt-1.5">
                  Hidden — insufficient sample (n = {inrBands.inrSampleCount})
                </div>
                <div className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  Requires at least {MIN_SALARY_BENCHMARK_SAMPLE} INR pay disclosures before showing a median. Most India ATS boards omit pay ranges publicly.
                </div>
              </>
            )}
          </div>

          <div className="p-5 sm:p-6">
            <div className="text-xs font-medium text-slate-500">Your offers vs posted USD range floor</div>
            {marketBands.usdSampleCount >= MIN_SALARY_BENCHMARK_SAMPLE ? (
              <div className="mt-2 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 truncate">Offer A (Risk-adjusted)</span>
                  <span className="font-mono-data font-semibold text-slate-900 shrink-0">
                    {Math.round((valA.riskAdjustedAnnualUsd / marketBands.medianMinUsd) * 100)}% of posted floor
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 truncate">Offer B (Risk-adjusted)</span>
                  <span className="font-mono-data font-semibold text-emerald-700 shrink-0">
                    {Math.round((valB.riskAdjustedAnnualUsd / marketBands.medianMinUsd) * 100)}% of posted floor
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 mt-2">
                Requires n ≥ {MIN_SALARY_BENCHMARK_SAMPLE} USD disclosures to compare against the posted floor.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Side-by-side Offer Inputs */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-editorial text-xl font-bold text-slate-900">
            Compare Offer A vs Offer B
          </h2>
          <span className="text-xs text-slate-500">
            Signing bonus is spread evenly across your vesting schedule
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <OfferEditorCard
            code="A"
            accentClass="bg-blue-600 text-white"
            offer={offerA}
            fxRate={fxRate}
            displayCurrency={displayCurrency}
            annualCashUsd={valA.annualCashUsd}
            annualCashInrLpa={valA.annualCashInrLpa}
            riskAdjustedAnnualUsd={valA.riskAdjustedAnnualUsd}
            riskAdjustedAnnualInrLpa={valA.riskAdjustedAnnualInrLpa}
            dilutionAssumedPct={valA.dilutionAssumedPct}
            onChange={setOfferA}
          />
          <OfferEditorCard
            code="B"
            accentClass="bg-emerald-600 text-white"
            offer={offerB}
            fxRate={fxRate}
            displayCurrency={displayCurrency}
            annualCashUsd={valB.annualCashUsd}
            annualCashInrLpa={valB.annualCashInrLpa}
            riskAdjustedAnnualUsd={valB.riskAdjustedAnnualUsd}
            riskAdjustedAnnualInrLpa={valB.riskAdjustedAnnualInrLpa}
            dilutionAssumedPct={valB.dilutionAssumedPct}
            onChange={setOfferB}
          />
        </div>
      </section>

      {/* Scenario Comparison & Verdict */}
      <section className="space-y-4">
        <h2 className="font-editorial text-xl font-bold text-slate-900">
          Exit scenario comparison
        </h2>

        {/* Clean Summary Verdict Card */}
        <div className="bg-white border border-slate-200/80 rounded-lg p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <div className="text-xs font-medium text-slate-500">Guaranteed cash advantage</div>
            <div className="font-editorial text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              {cashDeltaUsd === 0
                ? 'Cash parity'
                : `Offer ${cashWinner} +${formatCompDisplay(cashDeltaUsd, cashDeltaLpa, displayCurrency)}`}
            </div>
            <div className="text-xs text-slate-600 mt-1.5">
              {cashDeltaUsd === 0
                ? 'Identical guaranteed cash per year'
                : `per year in liquid cash (${displayCurrency === 'INR_LPA' ? formatUsd(cashDeltaUsd) : formatInrLpa(cashDeltaLpa)})`}
            </div>
          </div>

          <div className="md:border-l md:border-slate-200/80 md:pl-6">
            <div className="text-xs font-medium text-slate-500">Risk-adjusted value advantage</div>
            <div className="font-editorial text-2xl sm:text-3xl font-bold text-emerald-700 mt-1">
              {evDeltaUsd === 0
                ? 'Value parity'
                : `Offer ${evWinner} +${formatCompDisplay(evDeltaUsd, evDeltaLpa, displayCurrency)}`}
            </div>
            <div className="text-xs text-slate-600 mt-1.5">
              Probability-weighted after dilution &amp; strike cost
            </div>
          </div>

          <div className="md:border-l md:border-slate-200/80 md:pl-6 flex flex-col justify-between">
            <div className="text-xs font-medium text-blue-700">Dilution &amp; strike assumptions</div>
            <div className="text-xs text-slate-600 leading-relaxed mt-1.5">
              Offer A ({STAGE_CONFIG[offerA.stage].shortLabel}) applies{' '}
              <span className="font-mono-data font-semibold text-slate-900">
                -{valA.dilutionAssumedPct}%
              </span>{' '}
              dilution &amp;{' '}
              <span className="font-mono-data font-semibold text-slate-900">
                -{offerA.strikeHaircutPct}%
              </span>{' '}
              strike. Offer B ({STAGE_CONFIG[offerB.stage].shortLabel}) applies{' '}
              <span className="font-mono-data font-semibold text-slate-900">
                -{valB.dilutionAssumedPct}%
              </span>{' '}
              dilution &amp;{' '}
              <span className="font-mono-data font-semibold text-slate-900">
                -{offerB.strikeHaircutPct}%
              </span>{' '}
              strike.
            </div>
          </div>
        </div>

        {/* 3-Scenario Stacked Bar Chart */}
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Scale className="w-4 h-4" />
              </div>
              <h3 className="font-editorial text-lg font-bold text-slate-900">
                Annualized total comp across exit outcomes
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 bg-slate-900 inline-block rounded-sm" />
                Guaranteed cash
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 bg-blue-600 inline-block rounded-sm" />
                Realized equity (post-dilution)
              </span>
            </div>
          </div>

          {/* Editable Illustrative Assumptions Bar */}
          <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-amber-900">
                Editable illustrative exit multiples — not predictions or empirical outcomes
              </div>
              <p className="text-[11px] text-amber-800/90">
                Adjust the private-company Bear / Base / Bull exit multiples below to stress-test your own assumptions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {(['bear', 'base', 'bull'] as const).map((key) => (
                <label
                  key={key}
                  className="inline-flex items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-2.5 py-1 text-xs"
                >
                  <span className="capitalize font-medium text-slate-600">{key}</span>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    value={privateMultipliers[key]}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setPrivateMultipliers((prev) => ({
                        ...prev,
                        [key]: Number.isFinite(n) && n >= 0 ? n : 0,
                      }));
                    }}
                    aria-label={`${key} illustrative private exit multiple`}
                    className="w-12 font-mono-data font-semibold text-slate-900 text-right focus:outline-none"
                  />
                  <span className="font-mono-data text-slate-400">x</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-6">
            {([0, 1, 2] as const).map((idx) => {
              const scenA = valA.scenarios[idx];
              const scenB = valB.scenarios[idx];
              const scenarioTitle =
                idx === 0
                  ? `Bear (illustrative) · ${privateMultipliers.bear}x Private / 0.6x Public`
                  : idx === 1
                    ? `Base (illustrative) · ${privateMultipliers.base}x Private / 1.0x Public`
                    : `Bull (illustrative) · ${privateMultipliers.bull}x Private / 1.8x Public`;

              const rows = [
                {
                  code: 'A' as const,
                  label: offerA.label,
                  badgeClass: 'bg-blue-600 text-white',
                  cashUsd: valA.annualCashUsd,
                  equityUsd: scenA.annualEquityUsd,
                  totalUsd: scenA.annualTotalUsd,
                  totalLpa: scenA.annualTotalInrLpa,
                  scenLabel: scenA.label,
                  isHigher: scenA.annualTotalUsd > scenB.annualTotalUsd,
                },
                {
                  code: 'B' as const,
                  label: offerB.label,
                  badgeClass: 'bg-emerald-600 text-white',
                  cashUsd: valB.annualCashUsd,
                  equityUsd: scenB.annualEquityUsd,
                  totalUsd: scenB.annualTotalUsd,
                  totalLpa: scenB.annualTotalInrLpa,
                  scenLabel: scenB.label,
                  isHigher: scenB.annualTotalUsd > scenA.annualTotalUsd,
                },
              ];

              return (
                <div key={scenA.scenario} className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{scenarioTitle}</span>
                    <span className="text-xs font-mono-data text-slate-500">
                      Difference:{' '}
                      {formatCompDisplay(
                        Math.abs(scenA.annualTotalUsd - scenB.annualTotalUsd),
                        Math.abs(scenA.annualTotalInrLpa - scenB.annualTotalInrLpa),
                        displayCurrency,
                      )}{' '}
                      / yr
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {rows.map((row) => {
                      const cashPct = Math.min(100, (row.cashUsd / maxScenarioUsd) * 100);
                      const eqPct = Math.min(
                        100 - cashPct,
                        (row.equityUsd / maxScenarioUsd) * 100,
                      );
                      const eqLpa = usdToInrLpa(row.equityUsd, fxRate);
                      const cashLpa = usdToInrLpa(row.cashUsd, fxRate);

                      return (
                        <div
                          key={row.code}
                          className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`inline-flex items-center justify-center w-5 h-5 text-[11px] font-mono-data font-bold rounded-full shrink-0 ${row.badgeClass}`}
                              >
                                {row.code}
                              </span>
                              <span className="text-sm font-semibold text-slate-900 truncate">
                                {row.label}
                              </span>
                              <span className="text-xs text-slate-500 hidden sm:inline">
                                ({row.scenLabel})
                              </span>
                              {row.isHigher && (
                                <span className="px-2 py-0.5 bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-[11px] font-medium rounded-full">
                                  Higher
                                </span>
                              )}
                            </div>

                            <div className="text-right font-mono-data">
                              <span className="text-sm font-bold text-slate-900">
                                {formatCompDisplay(row.totalUsd, row.totalLpa, displayCurrency)}
                              </span>
                              <span className="text-xs text-slate-500 ml-2">
                                ({displayCurrency === 'INR_LPA' ? formatUsd(row.totalUsd) : formatInrLpa(row.totalLpa)})
                              </span>
                            </div>
                          </div>

                          {/* Stacked horizontal bar */}
                          <div className="w-full h-3 bg-slate-200/80 flex overflow-hidden rounded-full">
                            <div
                              style={{ width: `${cashPct}%` }}
                              className="h-full bg-slate-900 transition-all duration-300"
                              title={`Guaranteed Cash: ${formatCompDisplay(row.cashUsd, cashLpa, displayCurrency)}`}
                            />
                            {row.equityUsd > 0 && (
                              <div
                                style={{ width: `${eqPct}%` }}
                                className="h-full bg-blue-600 border-l border-white transition-all duration-300"
                                title={`Realized Equity: ${formatCompDisplay(row.equityUsd, eqLpa, displayCurrency)}`}
                              />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                            <span className="font-mono-data">
                              Cash: {formatCompDisplay(row.cashUsd, cashLpa, displayCurrency)}
                            </span>
                            <span
                              className={`font-mono-data ${
                                row.equityUsd > 0 ? 'text-blue-700 font-medium' : 'text-slate-500'
                              }`}
                            >
                              Realized equity:{' '}
                              {row.equityUsd > 0
                                ? `+${formatCompDisplay(row.equityUsd, eqLpa, displayCurrency)}/yr`
                                : displayCurrency === 'INR_LPA'
                                  ? '₹0.0 LPA (worthless at 0x)'
                                  : '$0 (worthless at 0x)'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Transparent methodology note */}
          <div className="pt-4 border-t border-slate-200/80 text-xs text-slate-500 leading-relaxed">
            Formula: Annual Net Equity = max(0, (Grant ÷ Vesting) × (1 − Stage Dilution) × Exit
            Multiple − (Grant ÷ Vesting) × Strike%). Fixed option strike cost does not scale with
            exit multiples; underwater options expire at $0. Risk-Adjusted Value uses illustrative
            heuristic weights (not empirical VC outcome statistics): Bear / Base / Bull at 60/30/10
            (Seed), 45/40/15 (Series A), 35/50/15 (Series B+), and 30/55/15 (Public).
          </div>
        </div>
      </section>

      {/* Interactive Counter-Offer Script Generator */}
      <section className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-blue-600">Counter-offer email builder</div>
            <h2 className="font-editorial text-xl font-bold text-slate-900 mt-0.5">
              Calm, direct negotiation script
            </h2>
          </div>

          <button
            type="button"
            onClick={handleSyncCounterFromOffers}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-full transition-colors cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-blue-600" />
            <span>Sync numbers from Offer A vs B</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80">
          {/* Inputs column */}
          <div className="lg:col-span-5 p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-slate-600 mb-1.5">
                  Target company
                </span>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 transition-colors"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 mb-1.5">Role title</span>
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 transition-colors"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Current offer on the table
              </span>
              <input
                type="text"
                value={currentOfferDisplay}
                onChange={(e) => setCurrentOfferDisplay(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Target counter-offer ask
              </span>
              <input
                type="text"
                value={targetOfferDisplay}
                onChange={(e) => setTargetOfferDisplay(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Competing offer or market anchor
              </span>
              <input
                type="text"
                value={competingOfferSummary}
                onChange={(e) => setCompetingOfferSummary(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Concrete proof &amp; leverage point
              </span>
              <textarea
                rows={2}
                value={leveragePoint}
                onChange={(e) => setLeveragePoint(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 resize-none transition-colors"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Your name (sign-off)
              </span>
              <input
                type="text"
                value={effectiveCandidateName}
                placeholder="e.g. Rohan Verma"
                onChange={(e) => setNameOverride(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none rounded-xl text-sm text-slate-900 placeholder:text-slate-400 transition-colors"
              />
            </label>
          </div>

          {/* Generated email preview column */}
          <div className="lg:col-span-7 p-6 flex flex-col justify-between bg-slate-50/50">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80">
                <div className="text-sm text-slate-600 min-w-0">
                  <span className="text-xs font-medium text-slate-500 mr-2">Subject:</span>
                  <span className="font-semibold text-slate-900">{counterEmail.subject}</span>
                </div>

                {isPro && (
                  <button
                    type="button"
                    onClick={() => handleCopy('subject')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-full transition-colors shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'subject' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy subject</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {isPro ? (
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800 bg-white border border-slate-200/80 rounded-xl p-5 shadow-2xs">
                  {counterEmail.body}
                </pre>
              ) : (
                <div className="space-y-4">
                  <div className="relative">
                    <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800 bg-white border border-slate-200/80 rounded-xl p-5 max-h-44 overflow-hidden select-none">
                      {counterEmail.body}
                    </pre>
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-14 rounded-b-lg bg-white/95"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="bg-blue-50/80 border border-blue-200/80 p-4 rounded-xl flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          Full counter-offer script &amp; one-click copy is part of Pro
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          Turn on the free evaluation preview in Pricing to unlock right away.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-full shadow-xs transition-colors shrink-0 cursor-pointer"
                    >
                      Unlock / Free preview
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isPro && (
              <div className="pt-4 mt-5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  No ultimatums · Anchored on signing quickly
                </span>

                <button
                  type="button"
                  onClick={() => handleCopy('email')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-full shadow-xs transition-colors cursor-pointer"
                >
                  {copiedKey === 'email' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied full email</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy full counter-offer</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
