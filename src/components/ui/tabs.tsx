import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../../lib/utils';

export const TabsRoot = TabsPrimitive.Root;

export const TabsList = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List ref={ref} className={cn('jp-tabs', className)} {...props} />
));
TabsList.displayName = TabsPrimitive.List.displayName;

export const TabsTrigger = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'jp-tab inline-flex items-center gap-1.5 data-[state=active]:bg-[var(--bg-surface)] data-[state=active]:text-[var(--text-primary)] data-[state=active]:font-semibold data-[state=active]:border data-[state=active]:border-[var(--border-subtle)]',
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

export const TabsContent = TabsPrimitive.Content;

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
  mode?: 'tabs' | 'filter';
  panelId?: string;
}

/**
 * Controlled WAI-ARIA segmented tabs (mode="tabs") or toggle filter group (mode="filter").
 * Avoids dangling aria-controls by only emitting aria-controls when panelId is supplied.
 */
export function Tabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  mode = 'tabs',
  panelId,
}: TabsProps<T>) {
  const btnRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  if (mode === 'filter') {
    return (
      <div role="group" aria-label={ariaLabel} className={cn('jp-tabs', className)}>
        {options.map((opt) => {
          const isSelected = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isSelected}
              data-active={isSelected ? 'true' : undefined}
              onClick={() => onChange(opt.id)}
              className={cn(
                'jp-tab inline-flex items-center gap-1.5 border min-h-11 sm:min-h-8',
                isSelected
                  ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold'
                  : 'border-transparent',
              )}
            >
              <span>{opt.label}</span>
              {typeof opt.count === 'number' && (
                <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {opt.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const selectedIdx = options.findIndex((opt) => opt.id === value);
  const activeTabIndex = selectedIdx >= 0 ? selectedIdx : 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = options.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextOpt = options[nextIdx];
      if (nextOpt) {
        onChange(nextOpt.id);
        btnRefs.current[nextIdx]?.focus();
      }
    }
  };

  return (
    <div role="tablist" aria-label={ariaLabel} className={cn('jp-tabs', className)}>
      {options.map((opt, idx) => {
        const isSelected = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={panelId || undefined}
            tabIndex={idx === activeTabIndex ? 0 : -1}
            onClick={() => onChange(opt.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'jp-tab inline-flex items-center gap-1.5 border min-h-11 sm:min-h-8',
              isSelected
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent',
            )}
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
