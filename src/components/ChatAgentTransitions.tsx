import React, { useEffect, useRef, useState } from 'react';

const CORNERS = [0, 3, 12, 15];
const RING = [1, 2, 7, 11, 14, 13, 8, 4];
const INNER = [5, 6, 9, 10];
const TWINKLE = [7, 2, 11, 5, 14, 9, 0, 12, 3, 15, 6, 10, 13, 1, 8, 4];

function readRootMs(name: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const v = parseFloat(raw);
  if (!Number.isFinite(v)) return fallback;
  if (raw.endsWith('ms')) return v;
  if (raw.endsWith('s')) return v * 1000;
  return v;
}

export interface MatrixDotLoaderProps {
  variant?: 'scan' | 'twinkle' | 'orbit' | 'pulse';
  rounded?: boolean;
  className?: string;
}

/**
 * transitions.dev Recipe 31 — Matrix dot loader.
 * Renders a 4x4 grid of 2px dots using the documented delay tables.
 */
export const MatrixDotLoader: React.FC<MatrixDotLoaderProps> = ({
  variant = 'twinkle',
  rounded = false,
  className = '',
}) => {
  const cycle = 1200;

  return (
    <div
      className={`t-matrix shrink-0 ${className}`}
      data-variant={variant}
      data-rounded={rounded ? 'true' : undefined}
      aria-hidden="true"
    >
      {Array.from({ length: 16 }).map((_, idx) => {
        const col = idx % 4;
        if (rounded && CORNERS.includes(idx)) {
          return <i key={idx} className="is-gap" />;
        }
        let delay = 0;
        let disableAnim = false;
        if (variant === 'scan') {
          delay = Math.round(col * (cycle / 10));
        } else if (variant === 'twinkle') {
          delay = Math.round(TWINKLE[idx] * (cycle / 16));
        } else if (variant === 'orbit') {
          const k = RING.indexOf(idx);
          if (k !== -1) delay = Math.round(k * (cycle / 8));
          else disableAnim = true;
        } else if (variant === 'pulse') {
          const ring = INNER.includes(idx) ? 0 : 1;
          delay = Math.round(ring * (cycle * 0.16));
        }
        return (
          <i
            key={idx}
            style={
              disableAnim
                ? { animation: 'none' }
                : ({ '--d': String(delay) } as React.CSSProperties)
            }
          />
        );
      })}
    </div>
  );
};

export interface AgentThinkingLineProps {
  states: string[];
  className?: string;
}

/**
 * transitions.dev Recipe 28 — Thinking states.
 * Shimmers the active agent status line while it holds, then swaps to the next
 * state with blurred up/down exit + enter animation.
 */
export const AgentThinkingLine: React.FC<AgentThinkingLineProps> = ({
  states,
  className = '',
}) => {
  const boxRef = useRef<HTMLSpanElement>(null);
  const statesKey = states.join('\u0001');
  const longest = states.reduce((acc, s) => (s.length > acc.length ? s : acc), states[0] ?? '');

  useEffect(() => {
    const list = statesKey.split('\u0001').filter(Boolean);
    const box = boxRef.current;
    if (!box || list.length === 0) return;

    let live = box.querySelector<HTMLSpanElement>('.t-think-text');
    if (!live) return;

    live.textContent = list[0];
    live.setAttribute('data-text', list[0]);

    let idx = 0;
    let alive = true;
    const timers: number[] = [];

    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (alive) fn();
      }, ms);
      timers.push(id);
    };

    const cycle = () => {
      if (list.length <= 1) return;
      schedule(() => {
        const swap = readRootMs('--think-swap', 110);
        const gap = readRootMs('--think-gap', 30);
        const leaving = live;
        if (!leaving) return;

        idx = (idx + 1) % list.length;
        leaving.classList.add('is-exit');

        const next = document.createElement('span');
        next.className = 't-think-text is-enter-start';
        next.textContent = list[idx];
        next.setAttribute('data-text', list[idx]);
        box.appendChild(next);
        live = next;

        const release = () => {
          void next.offsetWidth; // flush enter-start rest state
          next.classList.remove('is-enter-start');
        };
        if (gap > 0) schedule(release, gap);
        else release();

        schedule(() => {
          leaving.remove();
          cycle();
        }, swap + gap);
      }, readRootMs('--think-hold', 300));
    };

    cycle();

    return () => {
      alive = false;
      timers.forEach((id) => window.clearTimeout(id));
      const nodes = box.querySelectorAll('.t-think-text');
      nodes.forEach((n, i) => {
        if (i > 0) n.remove();
      });
    };
  }, [statesKey]);

  return (
    <span ref={boxRef} className={`t-think ${className}`} role="status" aria-live="polite">
      <span className="t-think-sizer" aria-hidden="true">
        {longest}
      </span>
      <span className="t-think-text" data-text={states[0] ?? ''}>
        {states[0] ?? ''}
      </span>
    </span>
  );
};

export interface TextSwapLabelProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * transitions.dev Recipe 04 — Text states swap.
 * Swaps short status text in place with blurred vertical exit/enter.
 */
export const TextSwapLabel: React.FC<TextSwapLabelProps> = ({ text, className = '', style }) => {
  const elRef = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);

  useEffect(() => {
    const el = elRef.current;
    if (!el || shown === text) return;
    const dur = readRootMs('--text-swap-dur', 150);

    el.classList.add('is-exit');
    const id = window.setTimeout(() => {
      setShown(text);
      el.classList.remove('is-exit');
      el.classList.add('is-enter-start');
      void el.offsetHeight; // force reflow
      el.classList.remove('is-enter-start');
    }, dur);

    return () => window.clearTimeout(id);
  }, [text, shown]);

  return (
    <span ref={elRef} className={`t-text-swap ${className}`} style={style}>
      {shown}
    </span>
  );
};
