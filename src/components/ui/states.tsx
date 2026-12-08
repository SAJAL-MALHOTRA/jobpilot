import * as React from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Badge } from './badge';
import { Button } from './button';

export interface EmptyStateProps {
  code?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  code = '0 RESULTS',
  title,
  description,
  action,
}) => (
  <div className="jp-card p-8 sm:p-10 text-center max-w-xl mx-auto space-y-3">
    <div className="inline-flex">
      <Badge>{code}</Badge>
    </div>
    <h2
      className="font-editorial text-lg sm:text-xl font-bold"
      style={{ color: 'var(--text-primary)' }}
    >
      {title}
    </h2>
    <p className="text-sm leading-relaxed max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
      {description}
    </p>
    {action && <div className="pt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
  </div>
);

export interface LoadingStateProps {
  label?: string;
  detail?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = 'Loading feed snapshot…',
  detail = 'Reading public/jobs.json locally in your browser.',
}) => (
  <div className="jp-card p-8 sm:p-10 max-w-xl mx-auto flex flex-col items-center text-center gap-3">
    <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--accent-text)' }} />
    <div className="space-y-1">
      <div
        className="font-mono-data text-xs font-semibold uppercase tracking-wide"
        style={{ color: 'var(--text-primary)' }}
      >
        {label}
      </div>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        {detail}
      </p>
    </div>
  </div>
);

export interface ErrorStateProps {
  title: string;
  description: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  description,
  onRetry,
  retryLabel = 'Reload feed',
}) => (
  <div
    role="alert"
    className="jp-card p-6 sm:p-8 max-w-xl mx-auto space-y-3"
    style={{ borderColor: 'var(--danger-border)' }}
  >
    <div className="flex items-start gap-3">
      <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--danger-fg)' }} />
      <div className="space-y-1.5 min-w-0">
        <h2
          className="font-editorial text-base sm:text-lg font-bold"
          style={{ color: 'var(--text-primary)' }}
        >
          {title}
        </h2>
        <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
        {onRetry && (
          <div className="pt-2">
            <Button variant="primary" size="sm" onClick={onRetry}>
              {retryLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  </div>
);
