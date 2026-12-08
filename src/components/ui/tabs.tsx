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
}

/**
 * Controlled WAI-ARIA segmented tabs powered by @radix-ui/react-tabs
 * (Left/Right arrow key navigation, Home/End support, automatic roving tabindex).
 */
export function Tabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: TabsProps<T>) {
  return (
    <TabsPrimitive.Root
      value={value}
      onValueChange={(next) => onChange(next as T)}
      className={cn('inline-flex', className)}
    >
      <TabsList aria-label={ariaLabel} className={className}>
        {options.map((opt) => (
          <TabsTrigger key={opt.id} value={opt.id}>
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="font-mono-data text-[11px] opacity-75">{opt.count}</span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </TabsPrimitive.Root>
  );
}
