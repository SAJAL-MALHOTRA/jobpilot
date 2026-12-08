import React, { useEffect } from 'react';
import type { FeedSourceMeta } from '../types';
import { X, Lock, ExternalLink, Trash2, Terminal } from 'lucide-react';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  sources: FeedSourceMeta[];
  fetchedAt: string;
  onClearLocalData: () => void;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({
  isOpen,
  onClose,
  sources,
  fetchedAt,
  onClearLocalData,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const formattedFetch = fetchedAt
    ? new Date(fetchedAt).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Privacy Verification and Data Sources"
        className="relative z-10 w-full max-w-lg surface-float rounded-lg p-6 sm:p-7 space-y-5 my-auto animate-paper-reveal"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rule-hairline)] pb-4">
          <div className="space-y-1.5">
            <div className="font-mono-data inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ok-ink)]">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Zero-upload architecture</span>
            </div>
            <h2 className="font-editorial text-xl font-bold text-[var(--ink-primary)]">
              Verify privacy &amp; data sources
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 -mr-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] inline-flex items-center justify-center transition-colors"
            aria-label="Close privacy dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Concrete, verifiable Network-tab proof */}
        <div className="rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] p-4 space-y-2.5">
          <div className="flex items-center gap-2 font-mono-data text-xs font-semibold text-[var(--ink-primary)]">
            <Terminal className="w-3.5 h-3.5 text-[var(--cobalt-ink)] shrink-0" aria-hidden="true" />
            <span>How to verify in DevTools → Network (10 sec)</span>
          </div>
          <ol className="space-y-1.5 text-xs text-[var(--ink-secondary)] leading-relaxed list-decimal list-inside">
            <li>
              Open browser DevTools (<code className="font-mono-data px-1 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-hairline)] text-[var(--ink-primary)]">F12</code> or <code className="font-mono-data px-1 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-hairline)] text-[var(--ink-primary)]">⌘⌥I</code>) and select the <strong className="text-[var(--ink-primary)]">Network</strong> tab.
            </li>
            <li>
              Filter by <code className="font-mono-data px-1 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-hairline)] text-[var(--ink-primary)]">Fetch/XHR</code> and click <strong className="text-[var(--ink-primary)]">Clear</strong>.
            </li>
            <li>
              Drop any PDF resume into JobPilot — confirm <strong className="font-mono-data text-[var(--ok-ink)]">0 outbound requests</strong> leave your tab. Extraction runs solely in a local <code className="font-mono-data text-[var(--ink-primary)]">pdfjs-dist</code> Web Worker.
            </li>
          </ol>
        </div>

        <div className="space-y-4 text-xs sm:text-[13px] text-[var(--ink-secondary)] leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[var(--ink-primary)]">
              Public startup sources only (zero recruiter scrapes)
            </h3>
            <p>
              Every listing is pulled directly from official public ATS APIs (Greenhouse, Lever, Ashby) and Hacker News “Who is hiring?” threads. Last synced{' '}
              <span className="font-mono-data font-medium text-[var(--ink-primary)]">{formattedFetch}</span>.
            </p>
            {sources.length > 0 && (
              <ul className="space-y-1 pt-1">
                {sources.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono-data text-[11.5px] text-[var(--cobalt-ink)] hover:underline inline-flex items-center gap-1"
                    >
                      <span>{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1">
            <h3 className="font-semibold text-[var(--ink-primary)]">Local browser storage</h3>
            <p>
              Parsed skills, saved roles, theme preference, and notes live strictly in this device’s{' '}
              <code className="font-mono-data px-1 py-0.5 rounded bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-[var(--ink-primary)] text-[11.5px]">
                localStorage
              </code>
              . Clear everything in one click below.
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-[var(--rule-hairline)] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onClearLocalData();
              onClose();
            }}
            className="min-h-[38px] px-3 py-1.5 rounded-md text-xs font-medium text-[var(--danger-ink)] hover:bg-[var(--bg-subtle)] inline-flex items-center gap-1.5 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear all local data</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
