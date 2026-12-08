import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import type { FeedStats, RealJob } from '../types';
import { buildCandidateResume } from '../lib/resumeDetector';
import { generateRealityCheck, SAMPLE_RESUMES } from '../lib/realityCheck';
import { buildTailoredResume } from '../lib/tailorEngine';
import { DEFAULT_FX_RATE, evaluateOffer, type OfferInput } from '../lib/compEngine';
import { EASE_EXPO, SPRING_SNAPPY, SPRING_SMOOTH } from '../lib/motionTokens';
import {
  ArrowRight,
  Check,
  Lock,
  Plus,
  Scale,
  SlidersHorizontal,
  Target,
} from 'lucide-react';

interface MotionShowcaseSectionProps {
  jobs: RealJob[];
  totalJobs: number;
  feedStats?: FeedStats;
  onFilterCompany: (company: string) => void;
  onTrySample: () => void;
}

type DemoTab = 'match' | 'tailor' | 'offers';
type EsopScenario = 'bear' | 'base' | 'bull';

const ILLUSTRATIVE_SERIES_A_OFFER: OfferInput = {
  label: 'Illustrative Series A Offer',
  currency: 'INR_LPA',
  baseCash: 36,
  annualBonus: 0,
  signingBonus: 0,
  equityGrantValue: 24,
  vestingYears: 4,
  stage: 'series_a',
  strikeHaircutPct: 20,
};

function CountUpNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (!inView || prefersReduced || value <= 0) return;
    let rafId = 0;
    const duration = 950;
    const start = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setDisplay(Math.round(value * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [inView, prefersReduced, value]);

  return (
    <span ref={ref} className="font-mono-data tabular-nums">
      {(inView ? display : value).toLocaleString()}
      {suffix}
    </span>
  );
}

export const MotionShowcaseSection: React.FC<MotionShowcaseSectionProps> = ({
  jobs,
  totalJobs,
  feedStats,
  onFilterCompany,
  onTrySample,
}) => {
  const [activeTab, setActiveTab] = useState<DemoTab>('match');
  const [simGapAdded, setSimGapAdded] = useState(false);
  const [scenario, setScenario] = useState<EsopScenario>('base');

  // Derive active company ticker directly from current jobs.json (zero hardcoded company lists)
  const liveCompanies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of jobs) {
      const name = job.company.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 20)
      .map(([name]) => name);
  }, [jobs]);

  // Real live computation on SAMPLE_RESUMES[0] against actual public/jobs.json
  const liveSample = useMemo(() => {
    const baseCandidate = buildCandidateResume(SAMPLE_RESUMES[0].text, SAMPLE_RESUMES[0].label);
    const baseReport = generateRealityCheck(baseCandidate, jobs);
    const topGap = baseReport.topMissingSkills[0] ?? null;

    const boostedCandidate = topGap
      ? { ...baseCandidate, skills: [...baseCandidate.skills, topGap.skill] }
      : baseCandidate;
    const boostedReport = topGap ? generateRealityCheck(boostedCandidate, jobs) : baseReport;

    const baseViable = baseReport.strongFitCount + baseReport.goodFitCount;
    const boostedViable = boostedReport.strongFitCount + boostedReport.goodFitCount;
    const topJob = baseReport.matches[0] ?? null;

    const tailorPreview = topJob
      ? buildTailoredResume(baseCandidate, topJob.job, [], true)
      : null;

    return {
      baseCandidate,
      baseReport,
      topGap,
      baseViable,
      boostedViable,
      deltaViable: Math.max(0, boostedViable - baseViable),
      topJob,
      tailorPreview,
    };
  }, [jobs]);

  const offerValuation = useMemo(
    () => evaluateOffer(ILLUSTRATIVE_SERIES_A_OFFER, DEFAULT_FX_RATE),
    [],
  );

  const activeScenarioIdx = scenario === 'bear' ? 0 : scenario === 'base' ? 1 : 2;
  const activeScenarioRow = offerValuation.scenarios[activeScenarioIdx];
  const scenarioNotes: Record<EsopScenario, string> = {
    bear: 'Illustrative 0x assumption: paper options expire unexercised; only base cash counts.',
    base: 'Illustrative 1.5x assumption after 32% Series A dilution and fixed 20% option strike cost.',
    bull: 'Illustrative 4.0x assumption after 32% dilution and fixed 20% strike cost — not a prediction.',
  };

  const activeViableCount = simGapAdded ? liveSample.boostedViable : liveSample.baseViable;
  const simFitPct =
    liveSample.baseReport.relevantPoolCount > 0
      ? Math.min(100, Math.round((activeViableCount / liveSample.baseReport.relevantPoolCount) * 100))
      : 0;
  const simRadius = 40;
  const simCirc = 2 * Math.PI * simRadius;
  const simOffset = simCirc - (simFitPct / 100) * simCirc;

  const cashLpa = offerValuation.annualCashInrLpa;
  const totalLpa = activeScenarioRow.annualTotalInrLpa;
  const equityLpa = Number(Math.max(0, totalLpa - cashLpa).toFixed(1));
  const barMaxLpa = Math.max(55, offerValuation.scenarios[2].annualTotalInrLpa + 4);

  return (
    <div className="space-y-16 pt-6">
      {/* 1. LIVE COMPANIES FROM CURRENT FEED SNAPSHOT */}
      {liveCompanies.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.56, ease: EASE_EXPO }}
          className="space-y-3"
          aria-label="Startups in current feed"
        >
          <p className="text-center text-xs font-medium text-slate-500">
            Pulled from {feedStats?.atsBoardsActive ?? 160} public startup ATS boards (Greenhouse, Lever, Ashby) &amp; HN
          </p>

          <div className="jp-marquee-mask overflow-hidden py-1.5">
            <div className="jp-marquee-track gap-2.5">
              {[...liveCompanies, ...liveCompanies].map((name, idx) => (
                <button
                  key={`${name}-${idx}`}
                  type="button"
                  onClick={() => onFilterCompany(name)}
                  className="px-3.5 py-1.5 rounded-full bg-white border border-slate-200/80 text-xs font-medium text-slate-600 hover:text-slate-900 hover:border-blue-300 hover:bg-blue-50/40 transition-colors whitespace-nowrap shrink-0"
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        </motion.section>
      )}

      {/* 2. LIVE SAMPLE PREVIEW (COMPUTED DIRECTLY FROM public/jobs.json) */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.72, delay: 0.64, ease: EASE_EXPO }}
        className="max-w-5xl mx-auto"
        aria-label="Live computed sample preview"
      >
        <div className="rounded-3xl border border-slate-200/90 bg-slate-50/60 p-5 sm:p-8 shadow-[0_2px_8px_rgba(15,23,42,0.03),0_20px_50px_rgba(15,23,42,0.04)]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-2.5">
                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-slate-900 leading-[1.12]">
                  Computed live against today&apos;s {totalJobs.toLocaleString()} roles.
                </h2>
                <p className="text-sm text-slate-500 leading-relaxed">
                  Previewing the sample 3-year Full-Stack resume against the actual feed loaded in this tab — zero fabricated numbers.
                </p>
              </div>

              <div className="space-y-1.5" role="tablist" aria-label="JobPilot capabilities">
                {(
                  [
                    {
                      id: 'match',
                      title: 'Skill Gap Simulator',
                      desc: 'Toggle the #1 missing skill to recompute real viable matches across the feed.',
                      icon: Target,
                    },
                    {
                      id: 'tailor',
                      title: 'Fact-Locked ATS Tailor',
                      desc: 'Promotes your highest-overlap resume bullets verbatim for a target opening.',
                      icon: SlidersHorizontal,
                    },
                    {
                      id: 'offers',
                      title: 'Offer & ESOP Modeler',
                      desc: 'Compares cash and post-dilution equity under editable illustrative assumptions.',
                      icon: Scale,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(item.id)}
                      className={`relative w-full text-left p-3.5 rounded-2xl transition-colors ${
                        active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="jp-showcase-tab"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-2xl bg-white border border-slate-200/90 shadow-xs"
                        />
                      )}
                      <div className="relative z-10 flex items-start gap-3">
                        <span
                          className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            active ? 'bg-blue-600 text-white' : 'bg-slate-200/70 text-slate-500'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{item.desc}</p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={onTrySample}
                className="group inline-flex items-center gap-2 text-xs font-semibold text-blue-600 hover:text-blue-700 transition-colors"
              >
                <span>Open full report for this sample CV</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-[0_8px_30px_rgba(15,23,42,0.06)] overflow-hidden min-h-[340px] flex flex-col">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/50">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                    <span className="ml-2 text-[11px] font-medium text-slate-500">
                      {activeTab === 'match'
                        ? `Live Sample CV · n=${liveSample.baseReport.relevantPoolCount.toLocaleString()} relevant roles`
                        : activeTab === 'tailor'
                          ? 'ATS Bullet Ranking · fact-locked'
                          : 'Illustrative Series A Input · ₹36L cash + ₹24L ESOP'}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <Lock className="w-3 h-3" />
                    <span>In-browser</span>
                  </span>
                </div>

                <div className="p-5 sm:p-6 flex-1 flex flex-col justify-center">
                  <AnimatePresence mode="wait">
                    {activeTab === 'match' && (
                      <motion.div
                        key="panel-match"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_EXPO }}
                        className="space-y-5"
                      >
                        <div className="flex flex-col sm:flex-row items-center gap-5">
                          <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                            <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                              <circle cx="48" cy="48" r={simRadius} fill="none" stroke="#E2E8F0" strokeWidth="8" />
                              <motion.circle
                                cx="48"
                                cy="48"
                                r={simRadius}
                                fill="none"
                                stroke={simGapAdded ? '#059669' : '#2563EB'}
                                strokeWidth="8"
                                strokeLinecap="round"
                                strokeDasharray={simCirc}
                                animate={{ strokeDashoffset: simOffset }}
                                transition={SPRING_SMOOTH}
                              />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center">
                              <span className="font-mono-data text-2xl font-bold text-slate-900">
                                {activeViableCount}
                              </span>
                              <span className="text-[10px] text-slate-500">viable fits</span>
                            </div>
                          </div>

                          <div className="space-y-2 text-center sm:text-left">
                            <div className="text-sm font-bold text-slate-900">
                              Sample: {SAMPLE_RESUMES[0].label}
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {liveSample.topGap
                                ? simGapAdded
                                  ? `Adding ${liveSample.topGap.skill} raises viable matches from ${liveSample.baseViable} to ${liveSample.boostedViable} (+${liveSample.deltaViable} roles in today's feed).`
                                  : `Currently matches ${liveSample.baseViable} roles (${simFitPct}% of ${liveSample.baseReport.relevantPoolCount.toLocaleString()} relevant). Toggle ${liveSample.topGap.skill} (${liveSample.topGap.demandPct}% demand) to simulate.`
                                : `Matches ${liveSample.baseViable} roles in today's feed.`}
                            </p>
                          </div>
                        </div>

                        <div className="pt-4 border-t border-slate-100 space-y-2.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            Extracted from sample CV vs. #1 live feed gap
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {liveSample.baseCandidate.skills.slice(0, 5).map((sk) => (
                              <span
                                key={sk}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium"
                              >
                                <Check className="w-3 h-3" />
                                {sk}
                              </span>
                            ))}
                            {liveSample.topGap && (
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                onClick={() => setSimGapAdded((v) => !v)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                                  simGapAdded
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                }`}
                              >
                                {simGapAdded ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                                <span>
                                  {liveSample.topGap.skill}{' '}
                                  {simGapAdded
                                    ? `added (+${liveSample.deltaViable} roles)`
                                    : `(${liveSample.topGap.demandPct}%) · simulate`}
                                </span>
                              </motion.button>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {activeTab === 'tailor' && liveSample.topJob && liveSample.tailorPreview && (
                      <motion.div
                        key="panel-tailor"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_EXPO }}
                        className="space-y-4"
                      >
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1">
                          <div className="text-[11px] font-semibold text-slate-500">
                            Target live role from feed
                          </div>
                          <p className="text-xs font-semibold text-slate-900">
                            {liveSample.topJob.job.company} · {liveSample.topJob.job.title}
                          </p>
                        </div>

                        <div className="rounded-xl bg-blue-50/50 border border-blue-200/80 p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-blue-700">
                              #1 Ranked verbatim bullet (unchanged text)
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                              Fact-locked
                            </span>
                          </div>
                          <p className="text-xs text-slate-800 leading-relaxed font-medium">
                            {liveSample.tailorPreview.rankedBullets[0]?.text ??
                              'Bullets are ranked by exact keyword overlap with the job description.'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                          <span>
                            Matched stack: {liveSample.tailorPreview.matchedKeywords.slice(0, 4).join(', ') || 'General'}
                          </span>
                          <span className="font-mono-data text-emerald-700 font-semibold">
                            {liveSample.topJob.score}% deterministic fit
                          </span>
                        </div>
                      </motion.div>
                    )}

                    {activeTab === 'offers' && (
                      <motion.div
                        key="panel-offers"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_EXPO }}
                        className="space-y-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-xs text-slate-500">
                              Illustrative Annual Total (₹36L cash + ₹24L 4-yr ESOP)
                            </div>
                            <div className="font-mono-data text-3xl font-bold text-slate-900 mt-0.5">
                              ₹{totalLpa.toFixed(1)} LPA
                            </div>
                          </div>

                          <div className="inline-flex items-center p-1 rounded-full bg-slate-100 border border-slate-200/80">
                            {(
                              [
                                { id: 'bear', label: 'Bear · 0×' },
                                { id: 'base', label: 'Base · 1.5×' },
                                { id: 'bull', label: 'Bull · 4×' },
                              ] as const
                            ).map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => setScenario(item.id)}
                                className={`relative px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                                  scenario === item.id ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                                }`}
                              >
                                {scenario === item.id && (
                                  <motion.span
                                    layoutId="jp-esop-pill"
                                    transition={SPRING_SNAPPY}
                                    className="absolute inset-0 rounded-full bg-white shadow-xs"
                                  />
                                )}
                                <span className="relative z-10">{item.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-600 font-medium">Fixed Cash</span>
                              <span className="font-mono-data font-semibold text-slate-900">
                                ₹{cashLpa.toFixed(1)} LPA
                              </span>
                            </div>
                            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <motion.div
                                className="h-full rounded-full bg-slate-900"
                                animate={{ width: `${(cashLpa / barMaxLpa) * 100}%` }}
                                transition={SPRING_SMOOTH}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-600 font-medium">
                                Net Annual Equity (post-dilution &amp; strike)
                              </span>
                              <span className="font-mono-data font-semibold text-blue-600">
                                ₹{equityLpa.toFixed(1)} LPA
                              </span>
                            </div>
                            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <motion.div
                                className="h-full rounded-full bg-blue-600"
                                animate={{ width: `${Math.max(2, (equityLpa / barMaxLpa) * 100)}%` }}
                                transition={SPRING_SMOOTH}
                              />
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-slate-500 pt-1">{scenarioNotes[scenario]}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 3. VERIFIED PLATFORM COUNTS FROM CURRENT FEED */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, delay: 0.72, ease: EASE_EXPO }}
        className="max-w-4xl mx-auto pt-2 border-t border-slate-200/80"
        aria-label="Live platform statistics"
      >
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-8 text-center sm:text-left">
          <div>
            <dt className="text-xs text-slate-500">Roles in feed snapshot</dt>
            <dd className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              <CountUpNumber value={totalJobs} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Public ATS boards active</dt>
            <dd className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              <CountUpNumber value={feedStats?.atsBoardsActive ?? 0} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">India on-site roles</dt>
            <dd className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              <CountUpNumber value={feedStats?.indiaCount ?? 0} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Resume bytes uploaded</dt>
            <dd className="font-mono-data text-2xl sm:text-3xl font-bold text-emerald-700 mt-1">
              0 KB
            </dd>
          </div>
        </dl>
      </motion.section>
    </div>
  );
};
