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
      <div onClick={onClose} className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Privacy and Data Sources"
        className="relative z-10 w-full max-w-lg bg-white border border-slate-200/80 rounded-3xl shadow-2xl p-6 sm:p-8 space-y-6 animate-paper-reveal"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 pb-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-xs font-medium">
              <Lock className="w-3.5 h-3.5" />
              <span>Local-only architecture</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              Privacy &amp; Data Sources
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-5 text-sm text-slate-600 leading-relaxed">
          <div className="space-y-1">
            <h3 className="font-semibold text-slate-900 text-sm">
              1. Your resume never leaves your browser
            </h3>
            <p className="text-[13.5px] text-slate-600">
              PDF extraction runs inside a local Web Worker (
              <code className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-800 font-mono-data text-xs">
                pdfjs-dist
              </code>
              ) directly on your device. JobPilot has no backend server, no user accounts, and no resume database.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold text-slate-900 text-sm">
              2. Only real, public job sources
            </h3>
            <p className="text-[13.5px] text-slate-600">
              Every listing is fetched from public Hacker News “Who is hiring?” threads and official public startup ATS
              job board APIs (Greenhouse, Lever, Ashby). Last refreshed{' '}
              <span className="font-medium text-slate-900 tabular-nums">{formattedFetch}</span>. No fake companies and
              no guessed emails.
            </p>
            {sources.length > 0 && (
              <ul className="space-y-1.5 pt-1">
                {sources.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline inline-flex items-center gap-1"
                    >
                      <span>{src.title}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1">
            <h3 className="font-semibold text-slate-900 text-sm">
              3. Local storage on this device
            </h3>
            <p className="text-[13.5px] text-slate-600">
              Your parsed resume summary, saved jobs, and personal notes are stored strictly in your browser’s{' '}
              <code className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-800 font-mono-data text-xs">
                localStorage
              </code>{' '}
              so you don’t lose them on refresh.
            </p>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-200/80 flex items-center justify-between gap-3">
          <button
            onClick={() => {
              onClearLocalData();
              onClose();
            }}
            className="px-3 py-2 rounded-xl text-xs font-medium text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1.5 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear all local data</span>
          </button>

          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 shadow-sm transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
