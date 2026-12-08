import * as React from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  recessed?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, recessed = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(recessed ? 'jp-card-recessed' : 'jp-card', className)}
      {...props}
    />
  ),
);
Card.displayName = 'Card';
