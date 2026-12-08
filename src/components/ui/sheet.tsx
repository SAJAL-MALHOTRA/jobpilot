import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '../../lib/utils';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetTitle = DialogPrimitive.Title;
export const SheetDescription = DialogPrimitive.Description;

export interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  side?: 'right' | 'top';
}

/**
 * Accessible slide-over drawer powered by @radix-ui/react-dialog
 * (focus trap, scroll lock, portal rendering, and keyboard Escape).
 */
export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ side = 'right', className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 jp-modal-backdrop no-print" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed z-50 no-print focus:outline-none flex flex-col',
        side === 'right'
          ? 'inset-y-0 right-0 w-full max-w-2xl border-l animate-sheet-in'
          : 'inset-x-3 top-3 rounded-lg border animate-paper-reveal',
        className,
      )}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
        boxShadow: 'var(--shadow-overlay)',
      }}
      {...props}
    >
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = 'SheetContent';
