import React from 'react';
import type { FeedSourceMeta } from '../types';
import { X, Lock, ExternalLink, Trash2 } from 'lucide-react';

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div onClick={onClose} className="fixed inset-0 bg-[#141413]/40 backdrop-blur-[2px]" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Privacy and Data Sources"
        className="relative z-10 w-full max-w-lg bg-[#FDFBF7] border border-[#141413]/20 rounded-md shadow-2xl p-6 sm:p-8 space-y-5 animate-paper-reveal"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E2DDD3] pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono-data uppercase tracking-wider text-[#0F5132]">
              <Lock className="w-3.5 h-3.5" />
              <span>Local-only architecture</span>
            </div>
            <h2 className="font-editorial text-3xl text-[#141413]">Privacy &amp; Data Sources</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded text-[#57534E] hover:text-[#141413] hover:bg-[#EFECE5]"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm text-[#44403C] leading-relaxed">
          <div>
            <h3 className="font-semibold text-[#141413] text-xs uppercase tracking-wider mb-1">
              1. Your resume never leaves your browser
            </h3>
            <p className="text-[13px]">
              PDF extraction runs inside a local Web Worker (<code className="font-mono-data text-xs">pdfjs-dist</code>)
              directly on your device. JobPilot has no backend server, no user accounts, and no resume database.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#141413] text-xs uppercase tracking-wider mb-1">
              2. Only real, public job sources
            </h3>
            <p className="text-[13px] mb-2">
              Every listing is fetched from public Hacker News “Who is hiring?” threads and official public startup ATS
              job board APIs (Greenhouse, Lever, Ashby). Last refreshed{' '}
              <span className="font-mono-data text-[#141413]">{formattedFetch}</span>. No fake companies and no guessed
              emails.
            </p>
            {sources.length > 0 && (
              <ul className="space-y-1">
                {sources.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[#0F5132] hover:underline inline-flex items-center gap-1"
                    >
                      <span>{src.title}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="font-semibold text-[#141413] text-xs uppercase tracking-wider mb-1">
              3. Local storage on this device
            </h3>
            <p className="text-[13px]">
              Your parsed resume summary, saved jobs, and personal notes are stored strictly in your browser’s{' '}
              <code className="font-mono-data text-xs">localStorage</code> so you don’t lose them on refresh.
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2DDD3] flex items-center justify-between gap-3">
          <button
            onClick={() => {
              onClearLocalData();
              onClose();
            }}
            className="text-xs font-medium text-[#9A3412] hover:underline inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear all local data</span>
          </button>

          <button
            onClick={onClose}
            className="px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] text-xs font-semibold hover:bg-[#292524] transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
