import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { RealJob } from '../types';
import { Marquee } from './magicui';

interface VerifiedCompaniesStripProps {
  jobs: RealJob[];
  onFilterCompany?: (company: string) => void;
  onGoToFeed: () => void;
}

const PRIORITY_COMPANIES = [
  'OpenAI',
  'Anthropic',
  'Stripe',
  'Vercel',
  'Supabase',
  'Cloudflare',
  'Databricks',
  'LangChain',
  'ClickHouse',
  'ElevenLabs',
  'Sarvam AI',
  'Perplexity',
  'Modal',
  'Replit',
  'Ramp',
  'Figma',
  'Notion',
  'Scale AI',
  'Cognition',
  'Lovable',
];

/** Minimal monochrome vector glyph for recognized engineering startups */
const CompanyGlyph: React.FC<{ name: string }> = ({ name }) => {
  switch (name) {
    case 'Vercel':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M8 2.2L14.4 13.4H1.6L8 2.2Z" />
        </svg>
      );
    case 'Stripe':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
          <path d="M3 10.5L13 6.5" />
          <path d="M3 13.2L13 9.2" opacity="0.5" />
          <path d="M3 7.8L13 3.8" opacity="0.5" />
        </svg>
      );
    case 'Supabase':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M9.1 1.6L3.2 9.2H8.1L6.9 14.4L12.8 6.8H7.9L9.1 1.6Z" />
        </svg>
      );
    case 'Anthropic':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.8 12.8L6.5 3.2L10.2 12.8" />
          <path d="M4.1 9.8H8.9" />
          <path d="M10.4 3.2L13.5 12.8" />
        </svg>
      );
    case 'OpenAI':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="8" cy="8" r="5.4" />
          <path d="M8 2.6V13.4M3.3 5.3L12.7 10.7M12.7 5.3L3.3 10.7" opacity="0.65" />
        </svg>
      );
    case 'ClickHouse':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true">
          <rect x="2" y="3" width="2" height="10" rx="0.5" />
          <rect x="5.4" y="3" width="2" height="10" rx="0.5" />
          <rect x="8.8" y="3" width="2" height="10" rx="0.5" />
          <rect x="12.2" y="5.5" width="2" height="5" rx="0.5" />
        </svg>
      );
    case 'Linear':
    case 'Cloudflare':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M3.2 11.4H12.4A2.4 2.4 0 0 0 12.6 6.6A3.6 3.6 0 0 0 5.6 5.5A2.8 2.8 0 0 0 3.2 11.4Z" />
        </svg>
      );
    case 'Databricks':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 5.4L8 2.6L13.5 5.4L8 8.2L2.5 5.4Z" />
          <path d="M2.5 8.6L8 11.4L13.5 8.6" />
          <path d="M2.5 11.4L8 14L13.5 11.4" />
        </svg>
      );
    case 'Figma':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="4.6" y="2" width="3.4" height="3.8" rx="1.7" />
          <rect x="8" y="2" width="3.4" height="3.8" rx="1.7" />
          <rect x="4.6" y="5.8" width="3.4" height="3.8" rx="1.7" />
          <circle cx="9.7" cy="7.7" r="1.9" />
          <rect x="4.6" y="9.6" width="3.4" height="3.8" rx="1.7" />
        </svg>
      );
    case 'Modal':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true">
          <rect x="2.2" y="2.2" width="4.8" height="4.8" rx="1" />
          <rect x="9" y="2.2" width="4.8" height="4.8" rx="1" opacity="0.5" />
          <rect x="2.2" y="9" width="4.8" height="4.8" rx="1" opacity="0.5" />
          <rect x="9" y="9" width="4.8" height="4.8" rx="1" />
        </svg>
      );
    case 'Notion':
      return (
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
          <rect x="2.4" y="2.4" width="11.2" height="11.2" rx="2" />
          <path d="M5.6 10.8V5.2L10.4 10.8V5.2" />
        </svg>
      );
    default: {
      const initials = name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('');
      return (
        <span
          aria-hidden="true"
          className="inline-flex items-center justify-center w-4 h-4 rounded-[3px] font-mono-data text-[9px] font-bold shrink-0"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            color: 'var(--text-primary)',
          }}
        >
          {initials}
        </span>
      );
    }
  }
};

export const VerifiedCompaniesStrip: React.FC<VerifiedCompaniesStripProps> = ({
  jobs,
  onFilterCompany,
  onGoToFeed,
}) => {
  const prefersReducedMotion = useReducedMotion();

  const verifiedCompanies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of jobs) {
      if (!job.company) continue;
      counts.set(job.company, (counts.get(job.company) ?? 0) + 1);
    }

    const picked: { company: string; count: number }[] = [];
    const seen = new Set<string>();

    for (const name of PRIORITY_COMPANIES) {
      const count = counts.get(name) ?? 0;
      if (count > 0) {
        picked.push({ company: name, count });
        seen.add(name);
      }
    }

    // Backfill from real top-hiring companies if needed
    if (picked.length < 14) {
      const rest = Array.from(counts.entries())
        .filter(([name]) => !seen.has(name))
        .sort((a, b) => b[1] - a[1]);
      for (const [company, count] of rest) {
        picked.push({ company, count });
        if (picked.length >= 16) break;
      }
    }

    return picked;
  }, [jobs]);

  if (verifiedCompanies.length === 0) return null;

  return (
    <section className="space-y-2.5" aria-label="Verified startups hiring in current feed">
      <div className="text-center">
        <span
          className="font-mono-data text-[10.5px] uppercase tracking-[0.14em]"
          style={{ color: 'var(--text-muted)' }}
        >
          Direct ATS boards actively hiring in today&apos;s snapshot · click any startup to filter
        </span>
      </div>

      <Marquee durationSeconds={38} pauseOnHover className="py-1">
        {verifiedCompanies.map(({ company, count }, idx) => (
          <motion.button
            key={company}
            type="button"
            initial={
              prefersReducedMotion
                ? false
                : { opacity: 0, x: -24, filter: 'blur(8px)' }
            }
            whileInView={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{
              duration: 0.48,
              delay: prefersReducedMotion ? 0 : Math.min(idx, 12) * 0.045,
              ease: [0.22, 1, 0.36, 1],
            }}
            onClick={() => (onFilterCompany ? onFilterCompany(company) : onGoToFeed())}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border transition-colors hover:border-[var(--border-strong)] shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <CompanyGlyph name={company} />
            <span
              className="font-editorial text-xs font-semibold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              {company}
            </span>
            <span
              className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-xs"
              style={{
                backgroundColor: 'var(--bg-recessed)',
                color: 'var(--text-muted)',
              }}
            >
              {count}
            </span>
          </motion.button>
        ))}
      </Marquee>
    </section>
  );
};
