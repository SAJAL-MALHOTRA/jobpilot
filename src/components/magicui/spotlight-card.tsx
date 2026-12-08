import * as React from 'react';
import { motion, useMotionTemplate, useMotionValue } from 'motion/react';
import { cn } from '../../lib/utils';

export interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Radius of the cursor spotlight in pixels */
  spotlightRadius?: number;
}

/**
 * Aceternity / Magic UI SpotlightCard — tracks pointer coordinates via
 * motion values (zero React re-renders on mousemove) to illuminate the card
 * border and surface subtly in JobPilot's Cobalt accent.
 */
export const SpotlightCard = React.forwardRef<HTMLDivElement, SpotlightCardProps>(
  ({ className, children, spotlightRadius = 320, onMouseMove, onMouseLeave, ...props }, ref) => {
    const mouseX = useMotionValue(-spotlightRadius);
    const mouseY = useMotionValue(-spotlightRadius);
    const [isHovered, setIsHovered] = React.useState(false);

    const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      mouseX.set(e.clientX - rect.left);
      mouseY.set(e.clientY - rect.top);
      if (!isHovered) setIsHovered(true);
      onMouseMove?.(e);
    };

    const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
      setIsHovered(false);
      mouseX.set(-spotlightRadius);
      mouseY.set(-spotlightRadius);
      onMouseLeave?.(e);
    };

    const surfaceHighlight = useMotionTemplate`radial-gradient(${spotlightRadius}px circle at ${mouseX}px ${mouseY}px, var(--spotlight-fill), transparent 72%)`;
    const borderHighlight = useMotionTemplate`radial-gradient(${Math.round(spotlightRadius * 0.72)}px circle at ${mouseX}px ${mouseY}px, var(--spotlight-border), transparent 70%)`;

    return (
      <div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={cn(
          'group relative overflow-hidden rounded-[var(--radius-md)] border transition-colors',
          className,
        )}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          ...props.style,
        }}
        {...props}
      >
        {/* Subtle cursor-following border glow */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent transition-opacity duration-300 [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]"
          style={{
            background: borderHighlight,
            opacity: isHovered ? 1 : 0,
            borderWidth: '1px',
          }}
        />

        {/* Whisper-subtle surface spotlight */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
          style={{
            background: surfaceHighlight,
            opacity: isHovered ? 1 : 0,
          }}
        />

        <div className="relative z-10 h-full">{children}</div>
      </div>
    );
  },
);
SpotlightCard.displayName = 'SpotlightCard';
