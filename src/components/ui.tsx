import React, { useEffect } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={`jp-btn jp-btn-${variant} jp-btn-${size} ${className}`.trim()}
    {...props}
  />
);

export interface ChipProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';
}

export const Chip: React.FC<ChipProps> = ({
  variant = 'neutral',
  className = '',
  ...props
}) => (
  <span
    className={`jp-chip ${variant !== 'neutral' ? `jp-chip-${variant}` : ''} ${className}`.trim()}
    {...props}
  />
);

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  recessed?: boolean;
}

export const Card: React.FC<CardProps> = ({
  recessed = false,
  className = '',
  ...props
}) => (
  <div
    className={`${recessed ? 'jp-card-recessed' : 'jp-card'} ${className}`.trim()}
    {...props}
  />
);

export interface TabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface TabsProps<T extends string> {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={`jp-tabs ${className}`.trim()}>
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active}
            onClick={() => onChange(opt.id)}
            className="jp-tab inline-flex items-center gap-1.5"
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="font-mono-data text-[11px] opacity-75">{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  badge,
  maxWidthClass = 'max-w-2xl',
  children,
  footer,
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto no-print">
      <div
        onClick={onClose}
        className="fixed inset-0 jp-modal-backdrop"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 w-full ${maxWidthClass} jp-modal-surface my-auto overflow-hidden animate-paper-reveal`}
      >
        <div
          className="px-5 sm:px-6 py-4 flex items-start justify-between gap-4 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-1 min-w-0">
            {badge && <Chip variant="ok">{badge}</Chip>}
            <h2
              className="font-editorial text-xl font-bold leading-snug"
              style={{ color: 'var(--text-primary)' }}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="jp-btn jp-btn-ghost p-2 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6">{children}</div>

        {footer && (
          <div
            className="px-5 sm:px-6 py-3.5 border-t flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-recessed)' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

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
      <Chip>{code}</Chip>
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
      <div className="font-mono-data text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>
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
        <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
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
