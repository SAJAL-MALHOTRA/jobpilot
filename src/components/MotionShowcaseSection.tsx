import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import type { FeedStats } from '../types';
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
  totalJobs: number;
  feedStats?: FeedStats;
  onFilterCompany: (company: string) => void;
  onTrySample: () => void;
}

type DemoTab = 'match' | 'tailor' | 'offers';
type EsopScenario = 'bear' | 'base' | 'bull';

// Real companies currently verified & active in scripts/startup-boards.json
const LIVE_STARTUPS: string[] = [
  'Sarvam AI',
  'Razorpay',
  'Stripe',
  'OpenAI',
  'Anthropic',
  'Linear',
  'Supabase',
  'Databricks',
  'Tekion',
  'SigNoz',
  'Atlan',
  'Meesho',
  'ClickHouse',
  'Vercel',
  'Figma',
  'Zeta',
  'Mindtickle',
  'PostHog',
  'Perplexity',
  'MongoDB',
];

const ESOP_SCENARIOS: Record<
  EsopScenario,
  { label: string; cashLpa: number; equityLpa: number; totalLpa: number; note: string }
> = {
  bear: {
    label: 'Bear · 0×',
    cashLpa: 38,
    equityLpa: 0,
    totalLpa: 38,
    note: 'Illiquid paper equity valued conservatively at zero.',
  },
  base: {
    label: 'Base · 1.5×',
    cashLpa: 38,
    equityLpa: 14,
    totalLpa: 52,
    note: 'Steady Series B→C markup with 25% annual vest.',
  },
  bull: {
    label: 'Bull · 4×',
    cashLpa: 38,
    equityLpa: 38,
    totalLpa: 76,
    note: 'Breakout exit or secondary liquidity event.',
  },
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
      // Exponential ease-out curve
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
  totalJobs,
  feedStats,
  onFilterCompany,
  onTrySample,
}) => {
  const [activeTab, setActiveTab] = useState<DemoTab>('match');
  const [simK8sAdded, setSimK8sAdded] = useState(false);
  const [scenario, setScenario] = useState<EsopScenario>('base');

  const simScore = simK8sAdded ? 91 : 78;
  const simRadius = 40;
  const simCirc = 2 * Math.PI * simRadius;
  const simOffset = simCirc - (simScore / 100) * simCirc;
  const activeScenario = ESOP_SCENARIOS[scenario];

  return (
    <div className="space-y-16 pt-6">
      {/* 1. SEAMLESS LIVE HIRING STARTUP TICKER */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, delay: 0.56, ease: EASE_EXPO }}
        className="space-y-3"
        aria-label="Live hiring startups"
      >
        <p className="text-center text-xs font-medium text-slate-400">
          Direct feeds synced from {feedStats?.atsBoardsActive ?? 160} verified startup career boards &amp; HN
        </p>

        <div className="jp-marquee-mask overflow-hidden py-1.5">
          <div className="jp-marquee-track gap-2.5">
            {[...LIVE_STARTUPS, ...LIVE_STARTUPS].map((name, idx) => (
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

      {/* 2. SIGNATURE INTERACTIVE WORKBENCH PREVIEW */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.72, delay: 0.64, ease: EASE_EXPO }}
        className="max-w-5xl mx-auto"
        aria-label="Interactive product preview"
      >
        <div className="rounded-3xl border border-slate-200/90 bg-slate-50/60 p-5 sm:p-8 shadow-[0_2px_8px_rgba(15,23,42,0.03),0_20px_50px_rgba(15,23,42,0.04)]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left: Clean Switcher & Thesis */}
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-2.5">
                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-slate-900 leading-[1.12]">
                  One private desk from CV check to signed offer.
                </h2>
                <p className="text-sm text-slate-500 leading-relaxed">
                  Click through the live workflow below — every calculation runs directly in your browser without spam bots or invented resume claims.
                </p>
              </div>

              {/* Spring-Sliding Vertical Instrument Selector */}
              <div className="space-y-1.5" role="tablist" aria-label="JobPilot capabilities">
                {(
                  [
                    {
                      id: 'match',
                      title: 'Skill Gap Simulator',
                      desc: 'See what matches today — and which one missing skill unlocks the most teams.',
                      icon: Target,
                    },
                    {
                      id: 'tailor',
                      title: 'Fact-Locked ATS Tailor',
                      desc: 'Re-rank real resume bullets for a target startup and export a clean single-column PDF.',
                      icon: SlidersHorizontal,
                    },
                    {
                      id: 'offers',
                      title: 'Offer & ESOP Modeler',
                      desc: 'Compare Indian LPA and remote USD packages across Bear, Base, and Bull equity outcomes.',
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
                <span>Run this live with a sample resume</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            </div>

            {/* Right: Live Interactive Instrument Frame */}
            <div className="lg:col-span-7">
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-[0_8px_30px_rgba(15,23,42,0.06)] overflow-hidden min-h-[340px] flex flex-col">
                {/* Crisp Window Chrome */}
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/50">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                    <span className="ml-2 text-[11px] font-medium text-slate-500">
                      {activeTab === 'match'
                        ? 'Live Match Simulator · interactive'
                        : activeTab === 'tailor'
                          ? 'ATS Redline Diff · fact-locked'
                          : 'Offer & ESOP Lab · INR LPA'}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <Lock className="w-3 h-3" />
                    <span>In-browser</span>
                  </span>
                </div>

                {/* Animated Interactive Stage Body */}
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
                                stroke={simK8sAdded ? '#059669' : '#2563EB'}
                                strokeWidth="8"
                                strokeLinecap="round"
                                strokeDasharray={simCirc}
                                animate={{ strokeDashoffset: simOffset }}
                                transition={SPRING_SMOOTH}
                              />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center">
                              <span className="font-mono-data text-2xl font-bold text-slate-900">
                                {simScore}%
                              </span>
                              <span className="text-[10px] text-slate-400">Fit score</span>
                            </div>
                          </div>

                          <div className="space-y-2 text-center sm:text-left">
                            <div className="text-sm font-bold text-slate-900">
                              Backend &amp; Platform Engineer · Series B Startup
                            </div>
                            <p className="text-xs text-slate-500 leading-relaxed">
                              {simK8sAdded
                                ? 'Strong fit unlocked — closing Kubernetes moves you into the top match band across 19 more open roles.'
                                : 'Click the missing skill chip below to simulate closing your #1 stack gap live.'}
                            </p>
                          </div>
                        </div>

                        <div className="pt-4 border-t border-slate-100 space-y-2.5">
                          <div className="text-[11px] font-medium text-slate-400">
                            Detected on CV vs. requested by live startups
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {['TypeScript', 'Node.js', 'PostgreSQL', 'Redis', 'AWS'].map((sk) => (
                              <span
                                key={sk}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium"
                              >
                                <Check className="w-3 h-3" />
                                {sk}
                              </span>
                            ))}
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              onClick={() => setSimK8sAdded((v) => !v)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                                simK8sAdded
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                              }`}
                            >
                              {simK8sAdded ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                              <span>Kubernetes {simK8sAdded ? 'added (+19 roles)' : '· click to simulate'}</span>
                            </motion.button>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {activeTab === 'tailor' && (
                      <motion.div
                        key="panel-tailor"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_EXPO }}
                        className="space-y-4"
                      >
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-400">Original resume bullet</div>
                          <p className="text-xs text-slate-500 line-through decoration-slate-300">
                            Worked on backend APIs and payment integrations for our web dashboard.
                          </p>
                        </div>

                        <div className="rounded-xl bg-blue-50/50 border border-blue-200/80 p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-blue-700">
                              Tailored for Razorpay · Backend Engineer
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                              Fact-locked
                            </span>
                          </div>
                          <p className="text-xs text-slate-800 leading-relaxed font-medium">
                            Owned <span className="px-1 rounded bg-blue-100/80 text-blue-800">Node.js</span> REST APIs and{' '}
                            <span className="px-1 rounded bg-blue-100/80 text-blue-800">PostgreSQL</span> billing webhooks processing $4.2M/mo at 99.95% uptime.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                          <span>Promotes verified stack match to line 1</span>
                          <span className="font-mono-data text-emerald-700 font-semibold">
                            ATS match 64% → 89%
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
                            <div className="text-xs text-slate-500">Annualized Total Comp</div>
                            <div className="font-mono-data text-3xl font-bold text-slate-900 mt-0.5">
                              ₹{activeScenario.totalLpa} LPA
                            </div>
                          </div>

                          <div className="inline-flex items-center p-1 rounded-full bg-slate-100 border border-slate-200/80">
                            {(['bear', 'base', 'bull'] as EsopScenario[]).map((key) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => setScenario(key)}
                                className={`relative px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                                  scenario === key ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                                }`}
                              >
                                {scenario === key && (
                                  <motion.span
                                    layoutId="jp-esop-pill"
                                    transition={SPRING_SNAPPY}
                                    className="absolute inset-0 rounded-full bg-white shadow-xs"
                                  />
                                )}
                                <span className="relative z-10">{ESOP_SCENARIOS[key].label}</span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-600 font-medium">Fixed Cash</span>
                              <span className="font-mono-data font-semibold text-slate-900">
                                ₹{activeScenario.cashLpa} LPA
                              </span>
                            </div>
                            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <motion.div
                                className="h-full rounded-full bg-slate-900"
                                animate={{ width: `${(activeScenario.cashLpa / 80) * 100}%` }}
                                transition={SPRING_SMOOTH}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-600 font-medium">Annual Vested ESOPs</span>
                              <span className="font-mono-data font-semibold text-blue-600">
                                ₹{activeScenario.equityLpa} LPA
                              </span>
                            </div>
                            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <motion.div
                                className="h-full rounded-full bg-blue-600"
                                animate={{ width: `${Math.max(2, (activeScenario.equityLpa / 80) * 100)}%` }}
                                transition={SPRING_SMOOTH}
                              />
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-slate-500 pt-1">{activeScenario.note}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 3. QUIET ARCHITECTURAL PROOF STRIP (COUNT-UP TABULAR NUMERALS) */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, delay: 0.72, ease: EASE_EXPO }}
        className="max-w-4xl mx-auto pt-2 border-t border-slate-200/80"
        aria-label="Live platform statistics"
      >
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-8 text-center sm:text-left">
          <div>
            <dt className="text-xs text-slate-500">Live startup roles</dt>
            <dd className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              <CountUpNumber value={totalJobs} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Verified ATS boards</dt>
            <dd className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              <CountUpNumber value={feedStats?.atsBoardsActive ?? 160} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">India engineering roles</dt>
            <dd className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              <CountUpNumber value={feedStats?.indiaCount ?? 524} />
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
