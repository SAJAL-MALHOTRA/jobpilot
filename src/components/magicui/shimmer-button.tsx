import * as React from 'react';
import { cn } from '../../lib/utils';

export interface ShimmerButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md';
}

/**
 * Magic UI ShimmerButton — tactile Cobalt CTA with a restrained specular
 * light sweep across the button surface and machined top edge highlight.
 */
export const ShimmerButton = React.forwardRef<HTMLButtonElement, ShimmerButtonProps>(
  ({ className, children, size = 'md', type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        'jp-btn jp-btn-primary jp-shimmer-btn relative overflow-hidden',
        size === 'sm' ? 'jp-btn-sm' : 'jp-btn-md',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="jp-shimmer-sweep pointer-events-none" />
      <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
    </button>
  ),
);
ShimmerButton.displayName = 'ShimmerButton';
