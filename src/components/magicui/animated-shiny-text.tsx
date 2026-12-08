import * as React from 'react';
import { cn } from '../../lib/utils';

export interface AnimatedShinyTextProps extends React.HTMLAttributes<HTMLSpanElement> {
  shimmerWidth?: number;
}

/**
 * Magic UI AnimatedShinyText — crisp subtle metallic shimmer sweep over text.
 */
export const AnimatedShinyText: React.FC<AnimatedShinyTextProps> = ({
  children,
  className,
  shimmerWidth = 110,
  style,
  ...props
}) => (
  <span
    style={{ '--shiny-width': `${shimmerWidth}px`, ...style } as React.CSSProperties}
    className={cn('jp-shiny-text', className)}
    {...props}
  >
    {children}
  </span>
);
