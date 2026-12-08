import React, { useMemo, useState } from 'react';
import type { RealJob } from '../types';
import {
  DEFAULT_FX_RATE,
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
    <div className="bg-[#F9F7F2] border border-[#111110]/25 rounded-[2px] flex flex-col justify-between">
      <div>
        {/* Card header */}
        <div className="px-5 py-4 border-b border-[#CFC9BC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={`inline-flex items-center justify-center w-6 h-6 text-[11px] font-mono-data font-bold rounded-[2px] shrink-0 ${accentClass}`}
            >
              {code}
            </span>
            <input
              type="text"
              value={offer.label}
              onChange={(e) => onChange({ ...offer, label: e.target.value })}
              aria-label={`Offer ${code} label`}
              className="w-full min-w-0 bg-transparent text-sm font-semibold text-[#111110] border-b border-transparent hover:border-[#CFC9BC] focus:border-[#111110] focus:outline-none py-0.5"
            />
          </div>

          <div
            className="inline-flex border border-[#111110] rounded-[2px] overflow-hidden shrink-0"
            role="group"
            aria-label={`Offer ${code} currency`}
          >
            <button
              type="button"
              onClick={() => handleCurrencySwitch('INR_LPA')}
              className={`px-2.5 py-1 text-[10px] font-mono-data uppercase tracking-wider transition-colors ${
                isInr
                  ? 'bg-[#111110] text-[#F9F7F2]'
                  : 'bg-[#F9F7F2] text-[#4A4741] hover:bg-[#EFECE4]'
              }`}
            >
              ₹ LPA
            </button>
            <button
              type="button"
              onClick={() => handleCurrencySwitch('USD')}
              className={`px-2.5 py-1 text-[10px] font-mono-data uppercase tracking-wider border-l border-[#111110] transition-colors ${
                !isInr
                  ? 'bg-[#111110] text-[#F9F7F2]'
                  : 'bg-[#F9F7F2] text-[#4A4741] hover:bg-[#EFECE4]'
              }`}
            >
              $ USD
            </button>
          </div>
        </div>

        {/* Inputs grid */}
        <div className="p-5 space-y-4">
          {/* Company Stage */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#4A4741]">
                Company Stage &amp; Dilution
              </label>
              <span className="text-[10px] font-mono-data text-[#D9381E]">
                -{dilutionAssumedPct}% dilution
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {STAGE_ORDER.map((stageKey) => {
                const cfg = STAGE_CONFIG[stageKey];
                const active = offer.stage === stageKey;
                return (
                  <button
                    key={stageKey}
                    type="button"
                    onClick={() => handleStageChange(stageKey)}
                    className={`px-2 py-2 text-left border rounded-[2px] transition-colors ${
                      active
                        ? 'bg-[#111110] text-[#F9F7F2] border-[#111110]'
                        : 'bg-[#FFFFFF] text-[#111110] border-[#CFC9BC] hover:border-[#111110]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">{cfg.shortLabel}</div>
                    <div
                      className={`text-[10px] font-mono-data mt-0.5 ${
                        active ? 'text-[#EFECE4]/75' : 'text-[#767168]'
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
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Base Cash ({unitSuffix})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 1 : 5000}
                value={offer.baseCash}
                onChange={(e) => handleNumericField('baseCash', e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-sm text-[#111110]"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Annual Bonus ({unitSuffix})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 0.5 : 1000}
                value={offer.annualBonus}
                onChange={(e) => handleNumericField('annualBonus', e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-sm text-[#111110]"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Signing ({signingUnit})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 1 : 2500}
                value={offer.signingBonus}
                onChange={(e) => handleNumericField('signingBonus', e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-sm text-[#111110]"
              />
            </label>
          </div>

          {/* Equity components */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-[#CFC9BC]/70">
            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Paper ESOP / RSU ({equityUnit})
              </span>
              <input
                type="number"
                min={0}
                step={isInr ? 2 : 5000}
                value={offer.equityGrantValue}
                onChange={(e) => handleNumericField('equityGrantValue', e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-sm text-[#111110]"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Vesting (Years)
              </span>
              <input
                type="number"
                min={1}
                max={10}
                step={1}
                value={offer.vestingYears}
                onChange={(e) => handleNumericField('vestingYears', e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-sm text-[#111110]"
              />
            </label>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`strike-${code}`}
                  className="text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741]"
                >
                  Strike Haircut %
                </label>
                <div className="inline-flex gap-1">
                  <button
                    type="button"
                    onClick={() => onChange({ ...offer, strikeHaircutPct: 0 })}
                    className={`px-1 py-0.5 text-[9px] font-mono-data border rounded-[2px] ${
                      offer.strikeHaircutPct === 0
                        ? 'bg-[#111110] text-[#F9F7F2] border-[#111110]'
                        : 'border-[#CFC9BC] text-[#4A4741] hover:border-[#111110]'
                    }`}
                  >
                    RSU 0%
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ ...offer, strikeHaircutPct: 20 })}
                    className={`px-1 py-0.5 text-[9px] font-mono-data border rounded-[2px] ${
                      offer.strikeHaircutPct === 20
                        ? 'bg-[#111110] text-[#F9F7F2] border-[#111110]'
                        : 'border-[#CFC9BC] text-[#4A4741] hover:border-[#111110]'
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
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-sm text-[#111110]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom readout ledger */}
      <div className="px-5 py-3.5 bg-[#EFECE4] border-t border-[#CFC9BC] grid grid-cols-2 gap-4">
        <div>
          <div className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#4A4741]">
            Guaranteed Annual Cash
          </div>
          <div className="font-mono-data text-lg font-bold text-[#111110] mt-0.5">{cashPrimary}</div>
          <div className="font-mono-data text-[11px] text-[#767168]">{cashSecondary} / yr</div>
        </div>

        <div className="border-l border-[#CFC9BC] pl-4">
          <div className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#4A4741]">
            Risk-Adjusted Annual EV
          </div>
          <div className="font-mono-data text-lg font-bold text-[#0D6847] mt-0.5">{evPrimary}</div>
          <div className="font-mono-data text-[11px] text-[#767168]">{evSecondary} / yr</div>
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

  const valA = useMemo(() => evaluateOffer(offerA, fxRate), [offerA, fxRate]);
  const valB = useMemo(() => evaluateOffer(offerB, fxRate), [offerB, fxRate]);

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
    <div className="space-y-8 animate-paper-reveal">
      {/* 01 // Masthead */}
      <section className="bg-[#F9F7F2] border-2 border-[#111110] rounded-[2px] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
                01 // COMPENSATION &amp; ESOP INSTRUMENT
              </span>
              {isPro ? (
                <span className="px-2 py-0.5 bg-[#0D6847] text-[#F9F7F2] text-[10px] font-mono-data uppercase tracking-wider rounded-[2px]">
                  Pro Desk Active
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="px-2 py-0.5 bg-[#FDECE8] border border-[#D9381E] text-[#D9381E] text-[10px] font-mono-data uppercase tracking-wider rounded-[2px] hover:bg-[#D9381E] hover:text-[#F9F7F2] transition-colors"
                >
                  Pro Preview · Unlock Full Suite
                </button>
              )}
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#111110] tracking-tight leading-tight">
              Startup Offer &amp; ESOP Negotiator
            </h1>
            <p className="text-sm text-[#4A4741] leading-relaxed">
              Paper startup equity is not cash. Compare INR LPA and USD offers on the same sheet after
              stage-calibrated venture dilution, option strike friction, and Bear / Base / Bull liquidity outcomes.
            </p>
          </div>

          {/* Display controls */}
          <div className="flex flex-col sm:items-end gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#767168]">
                Display Unit
              </span>
              <div
                className="inline-flex border-2 border-[#111110] rounded-[2px] overflow-hidden"
                role="group"
                aria-label="Display currency"
              >
                <button
                  type="button"
                  onClick={() => setDisplayCurrency('INR_LPA')}
                  className={`px-3 py-1.5 text-xs font-mono-data font-semibold transition-colors ${
                    displayCurrency === 'INR_LPA'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'bg-[#FFFFFF] text-[#111110] hover:bg-[#EFECE4]'
                  }`}
                >
                  INR ₹ LPA
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayCurrency('USD')}
                  className={`px-3 py-1.5 text-xs font-mono-data font-semibold border-l-2 border-[#111110] transition-colors ${
                    displayCurrency === 'USD'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'bg-[#FFFFFF] text-[#111110] hover:bg-[#EFECE4]'
                  }`}
                >
                  USD $
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 bg-[#FFFFFF] border border-[#CFC9BC] px-2.5 py-1.5 rounded-[2px]">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#767168]" />
                <span className="text-[11px] font-mono-data text-[#4A4741]">1 USD = ₹</span>
                <input
                  type="number"
                  min={10}
                  max={250}
                  step={0.5}
                  value={fxRateInput}
                  onChange={(e) => setFxRateInput(e.target.value)}
                  aria-label="INR per USD FX rate"
                  className="w-14 bg-transparent font-mono-data text-xs font-semibold text-[#111110] focus:outline-none text-right"
                />
              </label>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#CFC9BC] bg-[#FFFFFF] hover:border-[#111110] text-[11px] font-mono-data text-[#4A4741] hover:text-[#111110] rounded-[2px] transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 02 // Live Market Benchmark Strip parsed from actual jobs feed */}
      <section className="bg-[#FFFFFF] border border-[#111110]/20 rounded-[2px]">
        <div className="px-5 py-2.5 border-b border-[#CFC9BC] bg-[#F9F7F2] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-3.5 h-3.5 text-[#0D6847]" />
            <span className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#111110] font-semibold">
              02 // LIVE FEED SALARY TELEMETRY
            </span>
          </div>
          <span className="text-[11px] font-mono-data text-[#767168]">
            Parsed directly from {jobs.length.toLocaleString('en-US')} active postings — zero fabricated estimates
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#CFC9BC]">
          <div className="p-5">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#767168]">
              Live Startup USD Median Band
            </div>
            {marketBands.usdSampleCount > 0 ? (
              <>
                <div className="font-mono-data text-2xl font-bold text-[#111110] mt-1">
                  {formatUsdCompact(marketBands.medianMinUsd)} –{' '}
                  {formatUsdCompact(marketBands.medianMaxUsd)}
                </div>
                <div className="text-xs font-mono-data text-[#4A4741] mt-1">
                  ≈ {formatInrLpa(marketMedianMinInrLpa)} – {formatInrLpa(marketMedianMaxInrLpa)} ·{' '}
                  <span className="text-[#0D6847] font-semibold">
                    n={marketBands.usdSampleCount} USD disclosures
                  </span>
                </div>
              </>
            ) : (
              <div className="text-xs font-mono-data text-[#767168] mt-2">
                No explicit USD ranges detected in current feed snapshot.
              </div>
            )}
          </div>

          <div className="p-5">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#767168]">
              Live India INR Disclosures
            </div>
            {inrBands.inrSampleCount > 0 ? (
              <>
                <div className="font-mono-data text-2xl font-bold text-[#111110] mt-1">
                  ₹{inrBands.medianMinInrLpa} – ₹{inrBands.medianMaxInrLpa} LPA
                </div>
                <div className="text-xs font-mono-data text-[#4A4741] mt-1">
                  Median across{' '}
                  <span className="text-[#0D6847] font-semibold">
                    n={marketBands.inrSampleCount} INR LPA postings
                  </span>{' '}
                  (most India boards omit cash publicly)
                </div>
              </>
            ) : (
              <>
                <div className="font-mono-data text-lg font-semibold text-[#111110] mt-1">
                  0 public LPA bands today
                </div>
                <div className="text-xs text-[#767168] mt-1">
                  Indian startups rarely publish LPA bands in ATS feeds; use Offer A vs US Remote FX parity below.
                </div>
              </>
            )}
          </div>

          <div className="p-5">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.12em] text-[#767168]">
              Your Offers vs Live USD Floor
            </div>
            {marketBands.usdSampleCount > 0 ? (
              <div className="mt-1.5 space-y-1.5 font-mono-data text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4A4741] truncate">Offer A (Risk-Adj EV)</span>
                  <span className="font-semibold text-[#111110] shrink-0">
                    {Math.round((valA.riskAdjustedAnnualUsd / marketBands.medianMinUsd) * 100)}% of US floor
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4A4741] truncate">Offer B (Risk-Adj EV)</span>
                  <span className="font-semibold text-[#0D6847] shrink-0">
                    {Math.round((valB.riskAdjustedAnnualUsd / marketBands.medianMinUsd) * 100)}% of US floor
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[#767168] mt-2">
                Benchmarks update automatically when live salary disclosures load.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 03 // Side-by-side Term Sheet Inputs */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#4A4741] font-semibold">
            03 // OFFER A vs OFFER B — TERM SHEET LEDGER
          </div>
          <span className="text-[11px] font-mono-data text-[#767168]">
            Signing bonus amortized linearly over vesting term
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <OfferEditorCard
            code="A"
            accentClass="bg-[#111110] text-[#F9F7F2]"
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
            accentClass="bg-[#0D6847] text-[#F9F7F2]"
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

      {/* 04 // Obsidian Verdict + 3-Scenario Valuation Bar Chart */}
      <section className="space-y-4">
        <div className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#4A4741] font-semibold">
          04 // SCENARIO VALUATION MATRIX — BEAR / BASE / BULL
        </div>

        {/* High-contrast Obsidian Verdict Strip */}
        <div className="bg-[#111110] text-[#F9F7F2] border-2 border-[#111110] rounded-[2px] p-5 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          <div>
            <div className="text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#CFC9BC]">
              Guaranteed Cash Advantage
            </div>
            <div className="font-editorial text-2xl sm:text-3xl font-semibold text-[#F9F7F2] mt-1">
              {cashDeltaUsd === 0
                ? 'Cash Parity'
                : `Offer ${cashWinner} +${formatCompDisplay(cashDeltaUsd, cashDeltaLpa, displayCurrency)}`}
            </div>
            <div className="text-xs font-mono-data text-[#CFC9BC] mt-1">
              {cashDeltaUsd === 0
                ? 'Identical guaranteed cash per year'
                : `per year in liquid cash (${displayCurrency === 'INR_LPA' ? formatUsd(cashDeltaUsd) : formatInrLpa(cashDeltaLpa)})`}
            </div>
          </div>

          <div className="md:border-l md:border-[#F9F7F2]/15 md:pl-5">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#CFC9BC]">
              Risk-Adjusted EV Advantage
            </div>
            <div className="font-editorial text-2xl sm:text-3xl font-semibold text-[#E2F1EA] mt-1">
              {evDeltaUsd === 0
                ? 'EV Parity'
                : `Offer ${evWinner} +${formatCompDisplay(evDeltaUsd, evDeltaLpa, displayCurrency)}`}
            </div>
            <div className="text-xs font-mono-data text-[#CFC9BC] mt-1">
              Probability-weighted after dilution &amp; strike cost
            </div>
          </div>

          <div className="md:border-l md:border-[#F9F7F2]/15 md:pl-5 flex flex-col justify-between">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#D9381E]">
              Dilution &amp; Strike Reality Check
            </div>
            <div className="text-xs text-[#EFECE4]/90 leading-relaxed mt-1">
              Offer A ({STAGE_CONFIG[offerA.stage].shortLabel}) applies{' '}
              <span className="font-mono-data font-semibold">-{valA.dilutionAssumedPct}%</span> dilution &amp;{' '}
              <span className="font-mono-data font-semibold">-{offerA.strikeHaircutPct}%</span> strike. Offer B (
              {STAGE_CONFIG[offerB.stage].shortLabel}) applies{' '}
              <span className="font-mono-data font-semibold">-{valB.dilutionAssumedPct}%</span> dilution &amp;{' '}
              <span className="font-mono-data font-semibold">-{offerB.strikeHaircutPct}%</span> strike.
            </div>
          </div>
        </div>

        {/* 3-Scenario Stacked Bar Chart Plate */}
        <div className="bg-[#F9F7F2] border border-[#111110]/25 rounded-[2px] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CFC9BC] pb-3.5">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#111110]" />
              <h2 className="font-editorial text-xl font-semibold text-[#111110]">
                Annualized Realized Comp Across Exit Outcomes
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-data text-[#4A4741]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#111110] inline-block rounded-[1px]" />
                Guaranteed Cash
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#D9381E] inline-block rounded-[1px]" />
                Realized Equity (Post-Dilution)
              </span>
            </div>
          </div>

          <div className="space-y-6">
            {([0, 1, 2] as const).map((idx) => {
              const scenA = valA.scenarios[idx];
              const scenB = valB.scenarios[idx];
              const scenarioTitle =
                idx === 0
                  ? 'Scenario 01 · Bear (0x Private / 0.6x Public)'
                  : idx === 1
                    ? 'Scenario 02 · Base (1.5x Private / 1.0x Public)'
                    : 'Scenario 03 · Bull (4.0x Private / 1.8x Public)';

              const rows = [
                {
                  code: 'A' as const,
                  label: offerA.label,
                  badgeClass: 'bg-[#111110] text-[#F9F7F2]',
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
                  badgeClass: 'bg-[#0D6847] text-[#F9F7F2]',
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
                    <span className="text-[11px] font-mono-data uppercase tracking-[0.12em] font-semibold text-[#111110]">
                      {scenarioTitle}
                    </span>
                    <span className="text-[11px] font-mono-data text-[#767168]">
                      Spread:{' '}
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
                          className="bg-[#FFFFFF] border border-[#CFC9BC] rounded-[2px] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`inline-flex items-center justify-center w-5 h-5 text-[10px] font-mono-data font-bold rounded-[2px] shrink-0 ${row.badgeClass}`}
                              >
                                {row.code}
                              </span>
                              <span className="text-xs font-semibold text-[#111110] truncate">
                                {row.label}
                              </span>
                              <span className="text-[10px] font-mono-data text-[#767168] hidden sm:inline">
                                ({row.scenLabel})
                              </span>
                              {row.isHigher && (
                                <span className="px-1.5 py-0.5 bg-[#E2F1EA] text-[#0D6847] text-[9px] font-mono-data uppercase tracking-wider font-semibold rounded-[2px]">
                                  Leads
                                </span>
                              )}
                            </div>

                            <div className="text-right font-mono-data">
                              <span className="text-sm font-bold text-[#111110]">
                                {formatCompDisplay(row.totalUsd, row.totalLpa, displayCurrency)}
                              </span>
                              <span className="text-[11px] text-[#767168] ml-2">
                                ({displayCurrency === 'INR_LPA' ? formatUsd(row.totalUsd) : formatInrLpa(row.totalLpa)})
                              </span>
                            </div>
                          </div>

                          {/* Stacked horizontal bar */}
                          <div className="w-full h-3.5 bg-[#EFECE4] border border-[#CFC9BC]/80 flex overflow-hidden rounded-[1px]">
                            <div
                              style={{ width: `${cashPct}%` }}
                              className="h-full bg-[#111110] transition-all duration-300"
                              title={`Guaranteed Cash: ${formatCompDisplay(row.cashUsd, cashLpa, displayCurrency)}`}
                            />
                            {row.equityUsd > 0 && (
                              <div
                                style={{ width: `${eqPct}%` }}
                                className="h-full bg-[#D9381E] border-l border-[#F9F7F2] transition-all duration-300"
                                title={`Realized Equity: ${formatCompDisplay(row.equityUsd, eqLpa, displayCurrency)}`}
                              />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-data text-[#4A4741]">
                            <span>
                              Cash: {formatCompDisplay(row.cashUsd, cashLpa, displayCurrency)}
                            </span>
                            <span className={row.equityUsd > 0 ? 'text-[#D9381E]' : 'text-[#767168]'}>
                              Realized Equity:{' '}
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

          {/* Transparent methodology footer */}
          <div className="pt-3 border-t border-[#CFC9BC] text-[11px] font-mono-data text-[#767168] leading-relaxed">
            Formula: Annual Equity = (4-yr Grant ÷ Vesting Years) × Exit Multiple × (1 − Stage Dilution) × (1 − Strike Haircut).
            Risk-Adjusted EV weights Bear / Base / Bull at 60/30/10 (Seed), 45/40/15 (Series A), 35/50/15 (Series B+), and 30/55/15 (Public).
          </div>
        </div>
      </section>

      {/* 05 // Interactive Counter-Offer Script Generator */}
      <section className="bg-[#F9F7F2] border-2 border-[#111110] rounded-[2px]">
        <div className="px-5 py-4 border-b border-[#CFC9BC] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
              05 // COUNTER-OFFER DISPATCH GENERATOR
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[#111110] mt-0.5">
              Calm, Zero-Fluff Negotiation Email
            </h2>
          </div>

          <button
            type="button"
            onClick={handleSyncCounterFromOffers}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FFFFFF] border border-[#111110] text-xs font-mono-data text-[#111110] hover:bg-[#111110] hover:text-[#F9F7F2] rounded-[2px] transition-colors"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Sync Numbers from Offer A vs B</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#CFC9BC]">
          {/* Inputs column */}
          <div className="lg:col-span-5 p-5 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                  Target Company
                </span>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] text-xs text-[#111110]"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                  Role Title
                </span>
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] text-xs text-[#111110]"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Current Offer on the Table
              </span>
              <input
                type="text"
                value={currentOfferDisplay}
                onChange={(e) => setCurrentOfferDisplay(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-xs text-[#111110]"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Target Counter-Offer Ask
              </span>
              <input
                type="text"
                value={targetOfferDisplay}
                onChange={(e) => setTargetOfferDisplay(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] font-mono-data text-xs text-[#111110]"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Competing Offer / Market Anchor
              </span>
              <input
                type="text"
                value={competingOfferSummary}
                onChange={(e) => setCompetingOfferSummary(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] text-xs text-[#111110]"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Concrete Proof / Leverage Point
              </span>
              <textarea
                rows={2}
                value={leveragePoint}
                onChange={(e) => setLeveragePoint(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] text-xs text-[#111110] resize-none"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-mono-data uppercase tracking-[0.1em] text-[#4A4741] mb-1">
                Your Name (Sign-off)
              </span>
              <input
                type="text"
                value={effectiveCandidateName}
                placeholder="e.g. Rohan Verma"
                onChange={(e) => setNameOverride(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#FFFFFF] border border-[#CFC9BC] focus:border-[#111110] focus:outline-none rounded-[2px] text-xs text-[#111110]"
              />
            </label>
          </div>

          {/* Generated email preview column */}
          <div className="lg:col-span-7 p-5 flex flex-col justify-between bg-[#FFFFFF]">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#CFC9BC]">
                <div className="text-xs font-mono-data text-[#4A4741] min-w-0">
                  <span className="uppercase text-[10px] tracking-wider text-[#767168] mr-2">
                    Subject:
                  </span>
                  <span className="font-semibold text-[#111110]">{counterEmail.subject}</span>
                </div>

                {isPro && (
                  <button
                    type="button"
                    onClick={() => handleCopy('subject')}
                    className="inline-flex items-center gap-1 px-2 py-1 border border-[#CFC9BC] hover:border-[#111110] text-[10px] font-mono-data uppercase tracking-wider text-[#4A4741] hover:text-[#111110] rounded-[2px] shrink-0"
                  >
                    {copiedKey === 'subject' ? (
                      <>
                        <Check className="w-3 h-3 text-[#0D6847]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Subject</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {isPro ? (
                <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[#111110] bg-[#F9F7F2] border border-[#CFC9BC] rounded-[2px] p-4">
                  {counterEmail.body}
                </pre>
              ) : (
                <div className="relative">
                  <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[#111110] bg-[#F9F7F2] border border-[#CFC9BC] rounded-[2px] p-4 max-h-44 overflow-hidden select-none">
                    {counterEmail.body}
                  </pre>
                  <div className="mt-3 bg-[#111110] text-[#F9F7F2] p-4 rounded-[2px] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-[#D9381E] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold">
                          Full Counter-Offer Script &amp; 1-Click Copy is a JobPilot Pro tool
                        </div>
                        <div className="text-[11px] text-[#CFC9BC] mt-0.5">
                          Toggle Free Evaluation Preview inside Pricing to unlock immediately.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="px-3.5 py-2 bg-[#D9381E] hover:bg-[#B82C15] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold rounded-[2px] transition-colors shrink-0"
                    >
                      Unlock / Free Preview
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isPro && (
              <div className="pt-4 mt-4 border-t border-[#CFC9BC] flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] font-mono-data text-[#767168]">
                  Zero ultimatums · Anchored on signing fast
                </span>

                <button
                  type="button"
                  onClick={() => handleCopy('email')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold rounded-[2px] transition-colors"
                >
                  {copiedKey === 'email' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied Full Script</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Full Counter-Offer</span>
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
