// Shared JobPilot Brand Motion Identity
// Grounded in Precision SaaS motion craft: fast expo arrivals, crisp physical springs,
// compositor-only properties, and automatic prefers-reduced-motion compliance via <MotionConfig>.

export const EASE_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const EASE_QUINT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.75,
};

export const SPRING_SMOOTH = {
  type: 'spring' as const,
  stiffness: 300,
  damping: 30,
  mass: 0.9,
};

export function blurRiseProps(delay = 0, y = 20) {
  return {
    initial: { opacity: 0, y, filter: 'blur(8px)' },
    animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
    transition: { duration: 0.78, delay, ease: EASE_EXPO },
  };
}

export function softRiseProps(delay = 0, y = 16) {
  return {
    initial: { opacity: 0, y },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.65, delay, ease: EASE_EXPO },
  };
}
