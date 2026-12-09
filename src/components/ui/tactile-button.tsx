import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion, type HTMLMotionProps } from 'motion/react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface TactileButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  children: React.ReactNode;
  /** Controlled visual state; if omitted, clicking briefly shows the success morph when flashSuccessMs > 0 */
  status?: 'idle' | 'loading' | 'success';
  /** Label rendered alongside the checkmark in the success state */
  successLabel?: string;
  /** Optional loading label */
  loadingLabel?: string;
  /** When uncontrolled, briefly morph to success state for this many ms on click (0 = disabled) */
  flashSuccessMs?: number;
  size?: 'sm' | 'md';
}

/**
 * Machined 3D ceramic pillow button with spring-blur state morph (Label -> ✓ Success).
 * Styled with multi-layer inset bevel highlights and grounded physical press depth.
 */
export const TactileButton = React.forwardRef<HTMLButtonElement, TactileButtonProps>(
  (
    {
      children,
      status,
      successLabel = 'Success',
      loadingLabel = 'Working…',
      flashSuccessMs = 0,
      size = 'md',
      className,
      disabled,
      onClick,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const [internalSuccess, setInternalSuccess] = React.useState(false);
    const timerRef = React.useRef<number | null>(null);

    React.useEffect(
      () => () => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      },
      [],
    );

    const activeStatus = status ?? (internalSuccess ? 'success' : 'idle');

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (disabled) return;
      onClick?.(e);
      if (status === undefined && flashSuccessMs > 0 && !e.defaultPrevented) {
        setInternalSuccess(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setInternalSuccess(false), flashSuccessMs);
      }
    };

    const motionSpec = prefersReducedMotion
      ? { initial: { opacity: 1 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.08 } }
      : {
          initial: { opacity: 0, y: 4, filter: 'blur(3px)' },
          animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
          exit: { opacity: 0, y: -4, filter: 'blur(3px)' },
          transition: { duration: 0.16, ease: [0.22, 1, 0.36, 1] as const },
        };

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={disabled}
        onClick={handleClick}
        layout={!prefersReducedMotion}
        whileTap={disabled || prefersReducedMotion ? undefined : { scale: 0.975, y: 1 }}
        transition={{ type: 'spring', stiffness: 460, damping: 32 }}
        className={cn(
          'jp-tactile-btn',
          size === 'sm' ? 'jp-tactile-btn-sm' : 'jp-tactile-btn-md',
          className,
        )}
        {...props}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {activeStatus === 'success' ? (
            <motion.span
              key="success"
              {...motionSpec}
              className="inline-flex items-center justify-center gap-1.5 text-[#3F3F46]"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.4]" />
              <span>{successLabel}</span>
            </motion.span>
          ) : activeStatus === 'loading' ? (
            <motion.span
              key="loading"
              {...motionSpec}
              className="inline-flex items-center justify-center gap-1.5 text-[#52525B]"
            >
              <span>{loadingLabel}</span>
            </motion.span>
          ) : (
            <motion.span
              key="idle"
              {...motionSpec}
              className="inline-flex items-center justify-center gap-1.5"
            >
              {children}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    );
  },
);
TactileButton.displayName = 'TactileButton';
