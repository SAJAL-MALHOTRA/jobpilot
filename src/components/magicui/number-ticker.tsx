import * as React from 'react';
import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { cn } from '../../lib/utils';

export interface NumberTickerProps extends React.HTMLAttributes<HTMLSpanElement> {
  value: number;
  delay?: number;
  decimalPlaces?: number;
}

/**
 * Magic UI NumberTicker — animates live integer counters smoothly via
 * spring physics without triggering React re-renders per frame.
 */
export const NumberTicker: React.FC<NumberTickerProps> = ({
  value,
  delay = 0,
  decimalPlaces = 0,
  className,
  ...props
}) => {
  const ref = React.useRef<HTMLSpanElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const isInView = useInView(ref, { once: true, margin: '-20px' });

  const motionValue = useMotionValue(prefersReducedMotion ? value : 0);
  const springValue = useSpring(motionValue, {
    damping: 32,
    stiffness: 280,
    restDelta: 0.4,
  });

  React.useEffect(() => {
    if (prefersReducedMotion) {
      if (ref.current) {
        ref.current.textContent = Intl.NumberFormat('en-US', {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        }).format(value);
      }
      return;
    }

    if (!isInView) return;

    const timer = window.setTimeout(() => {
      motionValue.set(value);
    }, delay * 1000);

    return () => window.clearTimeout(timer);
  }, [motionValue, isInView, delay, value, decimalPlaces, prefersReducedMotion]);

  React.useEffect(() => {
    if (prefersReducedMotion) return;
    return springValue.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = Intl.NumberFormat('en-US', {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        }).format(Number(latest.toFixed(decimalPlaces)));
      }
    });
  }, [springValue, decimalPlaces, prefersReducedMotion]);

  return (
    <span
      ref={ref}
      className={cn('inline-block tabular-nums tracking-tight', className)}
      {...props}
    >
      {Intl.NumberFormat('en-US', {
        minimumFractionDigits: decimalPlaces,
        maximumFractionDigits: decimalPlaces,
      }).format(value)}
    </span>
  );
};
