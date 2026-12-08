import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, Lock, ShieldCheck, X } from 'lucide-react';

export interface PricingModalProps {
  isOpen: boolean;
  isPro: boolean;
  onClose: () => void;
  onToggleProPreview: (enabled: boolean) => void;
}

type BillingCurrency = 'INR' | 'USD';

const FREE_FEATURES: string[] = [
  '100% local PDF Reality Check — resume never leaves your browser',
  'Editorial Share Card PNG export for LinkedIn / X',
  '~1,000 live startup jobs (HN Who’s Hiring + official ATS boards)',
  'State of Startup Hiring Index with live skill demand telemetry',
  'MV3 Chrome Extension for one-click job board triage',
];

const PRO_FEATURES: string[] = [
  'Job-Specific ATS Resume Tailor & Single-Column PDF Print',
  'Gap-Targeted Interview Prep Dossiers calibrated to missing skills',
  'Startup ESOP & Offer Negotiator (INR LPA + USD FX + Bear/Base/Bull)',
  '3-Touch Founder Outreach Sequencer (Day 0 / Day 4 / Day 9)',
  'Instant Strong-Fit Alerts when matching roles hit the live feed',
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

  const stripeCheckoutUrl = (
    (import.meta.env.VITE_STRIPE_CHECKOUT_URL as string | undefined) ?? ''
  ).trim();
  const razorpayPaymentLink = (
    (import.meta.env.VITE_RAZORPAY_PAYMENT_LINK as string | undefined) ?? ''
  ).trim();

  const activeCheckoutUrl =
    currency === 'INR'
      ? razorpayPaymentLink || stripeCheckoutUrl
      : stripeCheckoutUrl || razorpayPaymentLink;

  const activeCheckoutProvider =
    currency === 'INR'
      ? razorpayPaymentLink
        ? 'Razorpay'
        : stripeCheckoutUrl
          ? 'Stripe'
          : null
      : stripeCheckoutUrl
        ? 'Stripe'
        : razorpayPaymentLink
          ? 'Razorpay'
          : null;

  const proPriceLabel = currency === 'INR' ? '₹499' : '$12';
  const freePriceLabel = currency === 'INR' ? '₹0' : '$0';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#111110]/60 backdrop-blur-[2px]"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricing-modal-title"
        className="relative z-10 w-full max-w-4xl bg-[#EFECE4] border-2 border-[#111110] rounded-[2px] shadow-2xl my-auto animate-paper-reveal overflow-hidden"
      >
        {/* Top Masthead */}
        <div className="px-5 sm:px-7 py-5 bg-[#F9F7F2] border-b-2 border-[#111110] flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
                00 // ACCESS &amp; PRO INSTRUMENT LEDGER
              </span>
              {isPro && (
                <span className="px-2 py-0.5 bg-[#E2F1EA] border border-[#0D6847] text-[#0D6847] text-[10px] font-mono-data uppercase tracking-wider font-semibold rounded-[2px]">
                  Pro Active
                </span>
              )}
            </div>
            <h2
              id="pricing-modal-title"
              className="font-editorial text-3xl sm:text-4xl font-semibold text-[#111110] tracking-tight"
            >
              Transparent Tools. Zero Recruiter Tax.
            </h2>
            <p className="text-xs sm:text-sm text-[#4A4741] max-w-xl">
              The core Reality Check and live startup feed stay free forever. Upgrade only when you
              want execution instruments for tailoring, interviews, outreach, and offer negotiation.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* INR / USD currency switcher */}
            <div
              className="inline-flex border-2 border-[#111110] rounded-[2px] overflow-hidden"
              role="group"
              aria-label="Pricing currency"
            >
              <button
                type="button"
                onClick={() => setCurrency('INR')}
                className={`px-3 py-1.5 text-xs font-mono-data font-semibold transition-colors ${
                  currency === 'INR'
                    ? 'bg-[#111110] text-[#F9F7F2]'
                    : 'bg-[#FFFFFF] text-[#111110] hover:bg-[#EFECE4]'
                }`}
              >
                ₹ INR
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-3 py-1.5 text-xs font-mono-data font-semibold border-l-2 border-[#111110] transition-colors ${
                  currency === 'USD'
                    ? 'bg-[#111110] text-[#F9F7F2]'
                    : 'bg-[#FFFFFF] text-[#111110] hover:bg-[#EFECE4]'
                }`}
              >
                $ USD
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close pricing dialog"
              className="p-2 border border-[#CFC9BC] bg-[#FFFFFF] text-[#4A4741] hover:border-[#111110] hover:text-[#111110] rounded-[2px] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Comparison Grid */}
        <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* 01 // Free Forever Plate */}
          <div className="bg-[#F9F7F2] border border-[#111110]/30 rounded-[2px] p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#CFC9BC]">
                <div>
                  <div className="text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#767168]">
                    01 // BASELINE EDITION
                  </div>
                  <h3 className="font-editorial text-2xl font-semibold text-[#111110] mt-0.5">
                    Free Forever
                  </h3>
                </div>
                <div className="text-right">
                  <div className="font-mono-data text-3xl font-bold text-[#111110]">
                    {freePriceLabel}
                  </div>
                  <div className="text-[10px] font-mono-data uppercase tracking-wider text-[#767168]">
                    No account needed
                  </div>
                </div>
              </div>

              <ul className="mt-5 space-y-3">
                {FREE_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-[13px] text-[#4A4741]">
                    <span className="mt-0.5 inline-flex items-center justify-center w-4 h-4 bg-[#E2F1EA] text-[#0D6847] rounded-[2px] shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 pt-4 border-t border-[#CFC9BC]">
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 bg-[#FFFFFF] border border-[#111110] text-xs font-mono-data uppercase tracking-wider font-semibold text-[#111110] hover:bg-[#EFECE4] rounded-[2px] transition-colors"
              >
                Continue on Free Tier
              </button>
            </div>
          </div>

          {/* 02 // JobPilot Pro High-Contrast Obsidian Plate */}
          <div className="bg-[#111110] text-[#F9F7F2] border-2 border-[#111110] rounded-[2px] p-6 flex flex-col justify-between relative">
            <div className="h-1 bg-[#D9381E] absolute top-0 left-0 right-0" />

            <div>
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#F9F7F2]/15">
                <div>
                  <div className="text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#D9381E] font-semibold">
                    02 // FULL EXECUTION SUITE
                  </div>
                  <h3 className="font-editorial text-2xl font-semibold text-[#F9F7F2] mt-0.5">
                    JobPilot Pro
                  </h3>
                </div>
                <div className="text-right">
                  <div className="font-mono-data text-3xl font-bold text-[#F9F7F2]">
                    {proPriceLabel}
                    <span className="text-xs font-mono-data font-normal text-[#CFC9BC]">/mo</span>
                  </div>
                  <div className="text-[10px] font-mono-data uppercase tracking-wider text-[#CFC9BC]">
                    {currency === 'INR' ? 'UPI / Cards · Cancel anytime' : 'Stripe · Cancel anytime'}
                  </div>
                </div>
              </div>

              <ul className="mt-5 space-y-3">
                {PRO_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-[13px] text-[#EFECE4]">
                    <span className="mt-0.5 inline-flex items-center justify-center w-4 h-4 bg-[#0D6847] text-[#F9F7F2] rounded-[2px] shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 pt-4 border-t border-[#F9F7F2]/15 space-y-2.5">
              {activeCheckoutUrl && activeCheckoutProvider ? (
                <a
                  href={activeCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 bg-[#D9381E] hover:bg-[#B82C15] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold rounded-[2px] transition-colors inline-flex items-center justify-center gap-2"
                >
                  <span>
                    Upgrade via {activeCheckoutProvider} — {proPriceLabel}/mo
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <div className="px-3 py-2 bg-[#1B1A18] border border-[#F9F7F2]/15 rounded-[2px] text-[11px] font-mono-data text-[#CFC9BC]">
                  Self-serve billing links are optional in this build — evaluate every Pro tool right
                  now with zero credit card below.
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  onToggleProPreview(!isPro);
                  onClose();
                }}
                className={`w-full py-2.5 px-4 text-xs font-mono-data uppercase tracking-wider font-semibold rounded-[2px] transition-colors inline-flex items-center justify-center gap-2 border ${
                  isPro
                    ? 'bg-[#1B1A18] border-[#CFC9BC]/40 text-[#EFECE4] hover:border-[#D9381E] hover:text-[#D9381E]'
                    : 'bg-[#F9F7F2] border-[#F9F7F2] text-[#111110] hover:bg-[#E2F1EA] hover:border-[#E2F1EA]'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {isPro
                    ? 'Disable Pro Preview'
                    : 'Enable Pro Preview (Free Evaluation)'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer Architecture Guarantee */}
        <div className="px-5 sm:px-7 py-3.5 bg-[#F9F7F2] border-t border-[#CFC9BC] flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono-data text-[#4A4741]">
          <div className="inline-flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#0D6847] shrink-0" />
            <span>
              Local-first guarantee: Even on Pro, PDF parsing, ATS tailoring, and offer math execute
              strictly in your browser.
            </span>
          </div>
          <span className="text-[#767168]">
            {currency === 'INR' ? '₹499/mo ≈ $6 PPP India pricing' : '$12/mo global standard'}
          </span>
        </div>
      </div>
    </div>
  );
};
