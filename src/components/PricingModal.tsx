import React, { useState } from 'react';
import { Check, ExternalLink, Lock, ShieldCheck } from 'lucide-react';
import { Button, Chip, ModalShell, Tabs } from './ui';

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
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        badge="FREE STATIC BUILD · NO PAYMENT PROVIDER CONNECTED"
        title="Everything local is unlocked free today"
        subtitle="This GitHub Pages deployment has no live payment checkout, subscription, or paywall. Every local browser tool works end-to-end with zero signup."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <div className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ok-fg)' }} />
              <span>PDF parsing, resume tailoring, and offer math run 100% in your browser.</span>
            </div>
            <Button variant="primary" size="sm" onClick={onClose}>
              Got it
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="jp-card-recessed p-4 space-y-3">
            <div className="font-mono-data text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
              Included &amp; unlocked in this static build
            </div>
            <ul className="space-y-2">
              {STATIC_LOCAL_STUDIOS.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ok-fg)' }} />
                  <span className="leading-snug">{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div
            className="rounded-md border p-3.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--warn-bg)',
              borderColor: 'var(--warn-border)',
              color: 'var(--warn-fg)',
            }}
          >
            <strong>Not live on static hosting:</strong> Automated email digests (Resend) and founder
            board verification (Supabase) require a deployed backend API and are labeled coming soon
            on GitHub Pages.
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      badge={isPro ? 'PRO ACTIVE' : 'ONE-TIME PASSES · NO AUTO-RENEWAL'}
      title="Pay once for your job hunt"
      subtitle="The Reality Check and live startup job feed stay free forever. Pro passes are flat and non-renewing."
      maxWidthClass="max-w-5xl"
      footer={
        <>
          <div className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ok-fg)' }} />
            <span>Even with Pro, PDF parsing, resume tailoring, and offer math stay inside your browser.</span>
          </div>
          <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
            {providerLabel} · Non-renewing pass
          </span>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex justify-end">
          <Tabs
            ariaLabel="Pricing currency"
            value={currency}
            onChange={setCurrency}
            options={[
              { id: 'INR', label: '₹ INR' },
              { id: 'USD', label: '$ USD' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="jp-card p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div>
                  <div className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>Starter</div>
                  <h3 className="font-editorial text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Free Forever</h3>
                </div>
                <div className="font-mono-data text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>{freePrice}</div>
              </div>
              <ul className="space-y-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {FREE_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--ok-fg)' }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Button variant="secondary" size="sm" onClick={onClose} className="w-full">
              Continue on Free
            </Button>
          </div>

          <div className="jp-card p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div>
                  <div className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>14 days</div>
                  <h3 className="font-editorial text-lg font-bold" style={{ color: 'var(--text-primary)' }}>14-Day Sprint</h3>
                </div>
                <div className="font-mono-data text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>{sprintPrice}</div>
              </div>
              <ul className="space-y-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {SPRINT_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--accent-text)' }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Button variant="secondary" size="sm" asChild className="w-full">
              <a href={sprintUrl} target="_blank" rel="noopener noreferrer">
                <span>Get 14-Day Pass · {sprintPrice}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </Button>
          </div>

          <div className="jp-card p-5 flex flex-col justify-between gap-5" style={{ borderColor: 'var(--accent)' }}>
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="space-y-1">
                  <Chip variant="accent">Best value</Chip>
                  <h3 className="font-editorial text-lg font-bold" style={{ color: 'var(--text-primary)' }}>90-Day Pass</h3>
                </div>
                <div className="font-mono-data text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>{huntPrice}</div>
              </div>
              <ul className="space-y-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {HUNT_FEATURES.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--accent-text)' }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Button variant="primary" size="sm" asChild className="w-full">
              <a href={huntUrl} target="_blank" rel="noopener noreferrer">
                <span>Get 90-Day Pass · {huntPrice}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </Button>
          </div>
        </div>

        <div className="jp-card-recessed px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span>Evaluate all studios locally before buying a pass.</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onToggleProPreview(!isPro);
              onClose();
            }}
          >
            {isPro ? 'Switch back to Free' : 'Enable Pro Preview'}
          </Button>
        </div>
      </div>
    </ModalShell>
  );
};
