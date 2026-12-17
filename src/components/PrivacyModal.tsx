import React, { useState } from 'react';
import type { FeedSourceMeta } from '../types';
import { Button, ModalShell } from './ui';
import { ExternalLink, Terminal, Trash2 } from 'lucide-react';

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
  const [confirmClear, setConfirmClear] = useState(false);

  const handleClose = () => {
    setConfirmClear(false);
    onClose();
  };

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
    <ModalShell
      isOpen={isOpen}
      onClose={handleClose}
      badge="CLIENT-SIDE ONLY · 0 KB UPLOADED"
      title="Privacy & Data Sources"
      subtitle="Verify every privacy claim directly in your browser DevTools."
      maxWidthClass="max-w-xl"
      footer={
        <>
          {confirmClear ? (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onClearLocalData();
                  setConfirmClear(false);
                  onClose();
                }}
                style={{ color: 'var(--danger-fg)', borderColor: 'var(--danger-border)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm wipe all</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmClear(true)}
              style={{ color: 'var(--warn-fg)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear local data</span>
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={handleClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        <div className="space-y-1.5">
          <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            1. How to verify your PDF never uploads (DevTools check)
          </h3>
          <div
            className="rounded-md border p-3.5 space-y-2 font-mono-data text-xs"
            style={{
              backgroundColor: 'var(--bg-recessed)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <Terminal className="w-3.5 h-3.5" />
              <span>Network tab verification</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <li>Open DevTools (<code className="font-semibold">F12</code>) → <strong>Network</strong> tab and filter by <strong>Fetch/XHR</strong>.</li>
              <li>Drop your PDF resume into JobPilot.</li>
              <li>Confirm <strong>0 POST/PUT requests</strong> occur — only the static <code className="font-semibold">pdf.worker.min.mjs</code> script loads once from this origin.</li>
            </ol>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Extraction runs via <code className="font-mono-data">pdfjs-dist</code> inside a browser Web Worker.
            Static GitHub Pages hosting has no backend server, no accounts, and no resume database.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            2. Public job feed sources
          </h3>
          <p className="text-xs leading-relaxed">
            Listings are fetched from public Hacker News &ldquo;Who is hiring?&rdquo; threads and curated public
            Greenhouse, Lever, and Ashby career APIs (sampled up to 24–30 roles per board). Snapshot built{' '}
            <span className="font-mono-data font-medium" style={{ color: 'var(--text-primary)' }}>
              {formattedFetch}
            </span>
            .
          </p>
          {sources.length > 0 && (
            <ul className="space-y-1 pt-1">
              {sources.map((src) => (
                <li key={src.url}>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium hover:underline inline-flex items-center gap-1"
                    style={{ color: 'var(--accent-text)' }}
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
          <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            3. Local browser storage
          </h3>
          <p className="text-xs leading-relaxed">
            Parsed resume text, saved roles, imported startup leads, notes, and theme preference stay strictly in{' '}
            <code className="font-mono-data">localStorage</code> on this device. Use{' '}
            <strong>Clear local data</strong> below to wipe your resume, tracked applications, startup leads, and saved state immediately (theme preference is kept).
          </p>
        </div>
      </div>
    </ModalShell>
  );
};
