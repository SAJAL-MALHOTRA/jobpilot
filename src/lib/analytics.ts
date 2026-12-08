// Privacy-safe funnel instrumentation (Phase 1).
// Zero PII is ever sent: tracks only anonymous event names and high-level buckets.
// Automatically forwards to Plausible (if loaded on a custom domain) and keeps
// lightweight local counters in localStorage for local verification.

export type FunnelEvent =
  | 'resume_uploaded'
  | 'report_viewed'
  | 'card_exported'
  | 'job_opened'
  | 'pitch_copied'
  | 'feedback_submitted'
  | 'referral_visit';

declare global {
  interface Window {
    plausible?: (event: string, options?: { props?: Record<string, string | number | boolean> }) => void;
  }
}

const LS_METRICS = 'jobpilot_v3_metrics';

export function trackEvent(
  event: FunnelEvent,
  props?: Record<string, string | number | boolean>,
): void {
  try {
    if (typeof window !== 'undefined' && typeof window.plausible === 'function') {
      window.plausible(event, props ? { props } : undefined);
    }

    const raw = localStorage.getItem(LS_METRICS);
    const counters: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    counters[event] = (counters[event] ?? 0) + 1;
    localStorage.setItem(LS_METRICS, JSON.stringify(counters));
  } catch {
    // Analytics must never interrupt UX
  }
}

export function captureReferralParam(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      trackEvent('referral_visit', { ref: ref.slice(0, 32) });
      return ref;
    }
  } catch {
    // ignore
  }
  return null;
}
