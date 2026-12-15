import * as React from 'react';
import { cn } from '../../lib/utils';

export interface MarqueeProps extends React.HTMLAttributes<HTMLDivElement> {
  reverse?: boolean;
  pauseOnHover?: boolean;
  repeat?: number;
  /** Duration in seconds for one complete seamless loop */
  durationSeconds?: number;
}

/**
 * Magic UI Marquee — GPU-composited infinite horizontal marquee with edge fade,
 * reverse direction support, hover pause, and prefers-reduced-motion support.
 */
export const Marquee: React.FC<MarqueeProps> = ({
  className,
  reverse = false,
  pauseOnHover = true,
  children,
  repeat = 2,
  durationSeconds = 42,
  style,
  ...props
}) => (
  <div
    className={cn(
      'group jp-marquee-mask flex overflow-hidden [--gap:0.65rem] [gap:var(--gap)]',
      className,
    )}
    style={
      {
        '--marquee-duration': `${durationSeconds}s`,
        ...style,
      } as React.CSSProperties
    }
    {...props}
  >
    {Array.from({ length: repeat }).map((_, i) => (
      <div
        key={i}
        aria-hidden={i > 0}
        inert={i > 0}
        className={cn(
          'flex shrink-0 items-center [gap:var(--gap)]',
          reverse ? 'jp-marquee-track-reverse' : 'jp-marquee-track-forward',
          pauseOnHover && 'group-hover:[animation-play-state:paused]',
        )}
      >
        {children}
      </div>
    ))}
  </div>
);
