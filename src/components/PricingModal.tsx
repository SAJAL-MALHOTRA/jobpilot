import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ExternalLink, Lock, ShieldCheck, X } from 'lucide-react';
import { EASE_EXPO, SPRING_SNAPPY } from '../lib/motionTokens';

export interface PricingModalProps {
  isOpen: boolean;
  isPro: boolean;
  onClose: () => void;
  onToggleProPreview: (enabled: boolean) => void;
}

type BillingCurrency = 'INR' | 'USD';

const FREE_FEATURES: string[] = [
  '100% local PDF Reality Check — never leaves your browser',
  'Shareable Match Card PNG export & static #rc= share links',
  'Full live startup feed (HN Direct + public ATS boards)',
  'Hiring Trends Index & Chrome Extension (GitHub · Load Unpacked)',
];

const STATIC_LOCAL_STUDIOS: string[] = [
  'Local PDF Reality Check, skill-gap demand counts & share card PNG',
  'Full startup job feed (HN Direct + public Greenhouse, Lever & Ashby boards)',
  'Fact-locked ATS Resume Tailor + single-column Print-to-PDF export',
  '62-question Interview Prep across 28 domains + grading rubrics',
  'Offer & ESOP Calculator (INR LPA ↔ USD, editable exit multiples, counter-offer draft)',
  'Day 0 / Day 4 / Day 9 manual outreach drafts & Chrome Extension (Load Unpacked in repo)',
];

const SPRINT_FEATURES: string[] = [
  'Fact-locked ATS Resume Tailor + clean PDF export',
  'Interview Prep guides built for your exact skill gaps',
  'Offer & ESOP Calculator (INR LPA ↔ USD + Bear/Base/Bull)',
  '3-touch founder outreach sequences (Day 0 / Day 4 / Day 9)',
];

const HUNT_FEATURES: string[] = [
  'Everything in Interview Sprint for a full 90-day search',
  'Unlimited tailored resume exports & prep sheets',
  'Priority alerts when strong-fit startup roles go live',
  'No recurring subscription — expires automatically',
];

export const PricingModal: React.FC<PricingModalProps> = ({
  isOpen,
  isPro,
  onClose,
  onToggleProPreview,
}) => {
  const [currency, setCurrency] = useState<BillingCurrency>('INR');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const env = import.meta.env as Record<string, string | undefined>;
  const stripeFallback = (env.VITE_STRIPE_CHECKOUT_URL ?? '').trim();
  const razorpayFallback = (env.VITE_RAZORPAY_PAYMENT_LINK ?? '').trim();

  const sprintUrl =
    currency === 'INR'
      ? (env.VITE_RAZORPAY_SPRINT_LINK ?? '').trim() || razorpayFallback || (env.VITE_STRIPE_SPRINT_URL ?? '').trim() || stripeFallback
      : (env.VITE_STRIPE_SPRINT_URL ?? '').trim() || stripeFallback || (env.VITE_RAZORPAY_SPRINT_LINK ?? '').trim() || razorpayFallback;

  const huntUrl =
    currency === 'INR'
      ? (env.VITE_RAZORPAY_HUNT_LINK ?? '').trim() || razorpayFallback || (env.VITE_STRIPE_HUNT_URL ?? '').trim() || stripeFallback
      : (env.VITE_STRIPE_HUNT_URL ?? '').trim() || stripeFallback || (env.VITE_RAZORPAY_HUNT_LINK ?? '').trim() || razorpayFallback;

  const providerLabel =
    currency === 'INR'
      ? razorpayFallback || env.VITE_RAZORPAY_HUNT_LINK || env.VITE_RAZORPAY_SPRINT_LINK
        ? 'Razorpay UPI'
        : stripeFallback || env.VITE_STRIPE_HUNT_URL || env.VITE_STRIPE_SPRINT_URL
          ? 'Stripe'
          : null
      : stripeFallback || env.VITE_STRIPE_HUNT_URL || env.VITE_STRIPE_SPRINT_URL
        ? 'Stripe'
        : razorpayFallback || env.VITE_RAZORPAY_HUNT_LINK || env.VITE_RAZORPAY_SPRINT_LINK
          ? 'Razorpay'
          : null;

  const freePrice = currency === 'INR' ? '₹0' : '$0';
  const sprintPrice = currency === 'INR' ? '₹199' : '$15';
  const huntPrice = currency === 'INR' ? '₹499' : '$39';
  const hasCheckout = Boolean(providerLabel && (sprintUrl || huntUrl));

  // Static GitHub Pages build without a live payment provider: never show a fake checkout flow.
  if (!hasCheckout) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/40"
          aria-hidden="true"
        />

        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pricing-modal-title"
          initial={{ opacity: 0, y: 14, scale: 0.975 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.24, ease: EASE_EXPO }}
          className="relative z-10 w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-xl my-auto overflow-hidden"
        >
          <div className="px-6 sm:px-8 py-6 bg-white border-b border-slate-200 flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs font-medium">
                Free static build · No payment provider connected
              </span>
              <h2
                id="pricing-modal-title"
                className="font-editorial text-2xl font-bold text-slate-900 tracking-tight"
              >
                Everything local is unlocked free today
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                This GitHub Pages deployment has no live payment checkout, subscription, or paywall.
                Every local browser tool works end-to-end with zero signup.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-2 rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 sm:p-8 bg-slate-50/70 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                Included &amp; unlocked in this static build
              </div>
              <ul className="space-y-2.5">
                {STATIC_LOCAL_STUDIOS.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <span className="mt-0.5 inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-50 text-emerald-600 shrink-0">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-4 text-xs text-amber-900 leading-relaxed">
              <strong className="font-semibold">Not live on static hosting:</strong> Automated email
              digests (Resend) and founder board verification (Supabase) require a deployed backend
              API and are labeled coming soon on GitHub Pages.
            </div>
          </div>

          <div className="px-6 sm:px-8 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <div className="inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>PDF parsing, resume tailoring, and offer math run 100% in your browser.</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
        aria-hidden="true"
      />

      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricing-modal-title"
        initial={{ opacity: 0, y: 14, scale: 0.975 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: EASE_EXPO }}
        className="relative z-10 w-full max-w-5xl bg-white border border-slate-200/80 rounded-2xl shadow-2xl my-auto overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 sm:px-8 py-6 bg-white border-b border-slate-200/80 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                One-time Job Hunt Passes · No auto-renewal
              </span>
              {isPro && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-xs font-medium">
                  Pro active
                </span>
              )}
            </div>
            <h2
              id="pricing-modal-title"
              className="font-editorial text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight"
            >
              Pay once for your job hunt
            </h2>
            <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
              The Reality Check and live startup job feed stay free forever. Job searches last a few
              weeks — so Pro is a flat, non-renewing pass with zero recurring charges or auto-debit.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* INR / USD currency switcher with spring sliding pill */}
            <div
              className="inline-flex items-center bg-slate-100 p-1 rounded-full border border-slate-200/80"
              role="group"
              aria-label="Pricing currency"
            >
              {(['INR', 'USD'] as BillingCurrency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`relative px-3.5 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer ${
                    currency === cur ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {currency === cur && (
                    <motion.span
                      layoutId="jp-currency-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-white shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{cur === 'INR' ? '₹ INR' : '$ USD'}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close pricing dialog"
              className="p-2 rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3-Tier Pass Grid */}
        <div className="p-6 sm:p-8 bg-slate-50/70 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Tier 1: Free Forever */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-200/80">
                  <div>
                    <div className="text-xs font-medium text-slate-500">Starter</div>
                    <h3 className="font-editorial text-lg font-bold text-slate-900 mt-0.5">
                      Free Forever
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-data text-2xl font-bold text-slate-900">
                      {freePrice}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">No account needed</div>
                  </div>
                </div>

                <ul className="mt-4 space-y-2.5">
                  {FREE_FEATURES.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-slate-600">
                      <span className="mt-0.5 inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-50 text-emerald-600 shrink-0">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                      <span className="leading-snug">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 rounded-full transition-colors cursor-pointer"
                >
                  Continue on Free
                </button>
              </div>
            </div>

            {/* Tier 2: 14-Day Interview Sprint */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-200/80">
                  <div>
                    <div className="text-xs font-medium text-slate-500">Quick sprint</div>
                    <h3 className="font-editorial text-lg font-bold text-slate-900 mt-0.5">
                      14-Day Sprint
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-data text-2xl font-bold text-slate-900">
                      {sprintPrice}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">One-time · 14 days</div>
                  </div>
                </div>

                <ul className="mt-4 space-y-2.5">
                  {SPRINT_FEATURES.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <span className="mt-0.5 inline-flex items-center justify-center w-4 h-4 rounded-full bg-blue-50 text-blue-600 shrink-0">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                      <span className="leading-snug">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                {hasCheckout && sprintUrl && providerLabel ? (
                  <a
                    href={sprintUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-full transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <span>
                      Get 14-Day Pass · {sprintPrice}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleProPreview(true);
                      onClose();
                    }}
                    className="w-full py-2.5 px-4 bg-white border border-slate-300 hover:bg-slate-50 text-sm font-medium text-slate-800 rounded-full transition-colors cursor-pointer"
                  >
                    Try Pro Preview Free
                  </button>
                )}
              </div>
            </div>

            {/* Tier 3: 90-Day Full Job Hunt Pass (Hero) */}
            <div className="bg-white border-2 border-blue-600 rounded-2xl shadow-sm p-6 flex flex-col justify-between relative">
              <div>
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-200/80">
                  <div>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-medium">
                      Best value
                    </span>
                    <h3 className="font-editorial text-lg font-bold text-slate-900 mt-1">
                      90-Day Pass
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-data text-2xl font-bold text-slate-900">
                      {huntPrice}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      One-time · 90 days
                    </div>
                  </div>
                </div>

                <ul className="mt-4 space-y-2.5">
                  {HUNT_FEATURES.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <span className="mt-0.5 inline-flex items-center justify-center w-4 h-4 rounded-full bg-blue-50 text-blue-600 shrink-0">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                      <span className="leading-snug">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                {hasCheckout && huntUrl && providerLabel ? (
                  <a
                    href={huntUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-full shadow-xs transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <span>
                      Get 90-Day Pass · {huntPrice}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleProPreview(!isPro);
                      onClose();
                    }}
                    className={`w-full py-2.5 px-5 text-sm font-medium rounded-full transition-colors inline-flex items-center justify-center gap-2 cursor-pointer ${
                      isPro
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {isPro ? 'Disable Pro Preview' : 'Enable Pro Preview Free'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Honest Self-Serve Preview Bar */}
          <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                {hasCheckout
                  ? 'Want to inspect every Pro studio before buying a pass? Toggle free local evaluation anytime.'
                  : 'Checkout links are optional in this static build — toggle Pro Preview to evaluate every studio with no credit card.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onToggleProPreview(!isPro);
                onClose();
              }}
              className="px-3.5 py-1.5 text-xs font-medium rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer shrink-0"
            >
              {isPro ? 'Switch back to Free' : 'Enable Pro Preview'}
            </button>
          </div>
        </div>

        {/* Privacy Footer */}
        <div className="px-6 sm:px-8 py-4 bg-white border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="inline-flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Local-first privacy: even with a Pro pass, PDF parsing, resume tailoring, and offer
              math stay inside your browser.
            </span>
          </div>
          <span className="font-mono-data text-slate-500">
            {currency === 'INR'
              ? 'One-time UPI · Zero RBI e-mandate auto-debit'
              : 'One-time Stripe · Zero recurring renewals'}
          </span>
        </div>
      </motion.div>
    </div>
  );
};
