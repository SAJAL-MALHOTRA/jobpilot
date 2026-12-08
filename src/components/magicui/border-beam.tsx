import * as React from 'react';
import { motion, useReducedMotion, type Transition } from 'motion/react';
import { cn } from '../../lib/utils';

export interface BorderBeamProps {
  /** Size of the light beam in pixels */
  size?: number;
  /** Duration of one full revolution in seconds */
  duration?: number;
  /** Animation delay in seconds */
  delay?: number;
  /** Leading beam color */
  colorFrom?: string;
  /** Trailing beam color */
  colorTo?: string;
  /** Border width mask in pixels */
  borderWidth?: number;
  /** Reverse orbit direction */
  reverse?: boolean;
  /** Starting offset percentage (0-100) */
  initialOffset?: number;
  className?: string;
  transition?: Transition;
}

/**
 * Magic UI BorderBeam — an animated light trace orbiting cleanly inside the
 * parent's 1px border perimeter using CSS offset-path + border-box masking.
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
  size = 110,
  duration = 7,
  delay = 0,
  colorFrom = '#3B82F6',
  colorTo = '#1D4ED8',
  borderWidth = 1.5,
  reverse = false,
  initialOffset = 0,
  className,
  transition,
}) => {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]"
      style={{ borderWidth: `${borderWidth}px` }}
    >
      <motion.div
        className={cn('absolute aspect-square', className)}
        style={{
          width: size,
          offsetPath: `rect(0 auto auto 0 round ${size}px)`,
          background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
        }}
        initial={{ offsetDistance: `${initialOffset}%` }}
        animate={{
          offsetDistance: reverse
            ? [`${100 - initialOffset}%`, `${-initialOffset}%`]
            : [`${initialOffset}%`, `${100 + initialOffset}%`],
        }}
        transition={{
          repeat: Infinity,
          ease: 'linear',
          duration,
          delay: -delay,
          ...transition,
        }}
      />
    </div>
  );
};
