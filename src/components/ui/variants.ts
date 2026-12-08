import { cva } from 'class-variance-authority';

export const buttonVariants = cva('jp-btn', {
  variants: {
    variant: {
      primary: 'jp-btn-primary',
      secondary: 'jp-btn-secondary',
      ghost: 'jp-btn-ghost',
      destructive:
        'border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)] hover:opacity-90',
    },
    size: {
      sm: 'jp-btn-sm',
      md: 'jp-btn-md',
      icon: 'h-9 w-9 p-0',
    },
  },
  defaultVariants: {
    variant: 'secondary',
    size: 'md',
  },
});

export const badgeVariants = cva('jp-chip', {
  variants: {
    variant: {
      neutral: '',
      accent: 'jp-chip-accent',
      ok: 'jp-chip-ok',
      warn: 'jp-chip-warn',
      danger: 'jp-chip-danger',
    },
  },
  defaultVariants: {
    variant: 'neutral',
  },
});
