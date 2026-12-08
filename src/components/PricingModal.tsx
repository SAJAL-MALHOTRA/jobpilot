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
  '100% local PDF Reality Check — your resume never leaves this browser',
  'Shareable Match Card PNG export for LinkedIn or X',
  '~1,000 live startup jobs (HN Who’s Hiring + official ATS boards)',
  'Startup Hiring Index with live skill demand insights',
  'Chrome Extension for one-click job board triage',
];

const PRO_FEATURES: string[] = [
  'Role-specific ATS Resume Tailor with single-column PDF export',
  'Interview Prep guides focused on your exact skill gaps',
  'Offer & Equity Calculator (INR LPA + USD FX + Bear/Base/Bull)',
  '3-touch founder outreach sequences (Day 0 / Day 4 / Day 9)',
  'Instant alerts when strong-fit roles hit the live feed',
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
  const hasCheckoutLink = Boolean(activeCheckoutUrl && activeCheckoutProvider);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricing-modal-title"
        className="relative z-10 w-full max-w-4xl bg-white border border-slate-200/80 rounded-2xl shadow-2xl my-auto animate-paper-reveal overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 sm:px-8 py-6 bg-white border-b border-slate-200/80 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                Plans &amp; access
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
              Simple pricing
            </h2>
            <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
              The Reality Check and live startup job feed stay free forever. Upgrade to Pro only
              when you want resume tailoring, interview prep guides, and offer calculators.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* INR / USD currency switcher */}
            <div
              className="inline-flex items-center bg-slate-100 p-1 rounded-full border border-slate-200/80"
              role="group"
              aria-label="Pricing currency"
            >
              <button
                type="button"
                onClick={() => setCurrency('INR')}
                className={`px-3.5 py-1 text-xs font-medium rounded-full transition-all cursor-pointer ${
                  currency === 'INR'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ₹ INR
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-3.5 py-1 text-xs font-medium rounded-full transition-all cursor-pointer ${
                  currency === 'USD'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                $ USD
              </button>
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

        {/* Comparison Grid */}
        <div className="p-6 sm:p-8 bg-slate-50/70 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Free Tier */}
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-start justify-between gap-3 pb-5 border-b border-slate-200/80">
                <div>
                  <div className="text-xs font-medium text-slate-500">Starter</div>
                  <h3 className="font-editorial text-xl font-bold text-slate-900 mt-0.5">
                    Free Forever
                  </h3>
                </div>
                <div className="text-right">
                  <div className="font-mono-data text-3xl font-bold text-slate-900">
                    {freePriceLabel}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">No account needed</div>
                </div>
              </div>

              <ul className="mt-5 space-y-3">
                {FREE_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-600">
                    <span className="mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-50 text-emerald-600 shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 rounded-full transition-colors cursor-pointer"
              >
                Continue on Free Tier
              </button>
            </div>
          </div>

          {/* JobPilot Pro */}
          <div className="bg-white border-2 border-blue-600 rounded-2xl shadow-sm p-6 flex flex-col justify-between relative">
            <div>
              <div className="flex items-start justify-between gap-3 pb-5 border-b border-slate-200/80">
                <div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                    Full toolkit
                  </span>
                  <h3 className="font-editorial text-xl font-bold text-slate-900 mt-1.5">
                    JobPilot Pro
                  </h3>
                </div>
                <div className="text-right">
                  <div className="font-mono-data text-3xl font-bold text-slate-900">
                    {proPriceLabel}
                    <span className="text-sm font-sans font-normal text-slate-500">/mo</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {currency === 'INR' ? 'UPI / Cards · Cancel anytime' : 'Stripe · Cancel anytime'}
                  </div>
                </div>
              </div>

              <ul className="mt-5 space-y-3">
                {PRO_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <span className="mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-50 text-blue-600 shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-100 space-y-2.5">
              {hasCheckoutLink && activeCheckoutProvider ? (
                <a
                  href={activeCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-full shadow-xs transition-colors inline-flex items-center justify-center gap-2"
                >
                  <span>
                    Upgrade via {activeCheckoutProvider} — {proPriceLabel}/mo
                  </span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              ) : (
                <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-600 leading-relaxed">
                  Self-serve billing links are optional in this build — try every Pro tool right
                  now with no credit card below.
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  onToggleProPreview(!isPro);
                  onClose();
                }}
                className={`w-full py-2.5 px-5 text-sm font-medium rounded-full transition-colors inline-flex items-center justify-center gap-2 cursor-pointer ${
                  isPro
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    : hasCheckoutLink
                      ? 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700'
                      : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {isPro
                    ? 'Disable Pro Preview'
                    : 'Enable Pro Preview (Free Evaluation)'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Privacy Footer */}
        <div className="px-6 sm:px-8 py-4 bg-white border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="inline-flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Local-first privacy: even on Pro, PDF parsing, resume tailoring, and offer math run
              strictly in your browser.
            </span>
          </div>
          <span className="font-mono-data text-slate-500">
            {currency === 'INR' ? '₹499/mo ≈ $6 PPP India pricing' : '$12/mo global standard'}
          </span>
        </div>
      </div>
    </div>
  );
};
