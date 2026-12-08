import React from 'react';

export interface BrandMarkProps {
  className?: string;
  size?: number;
}

/**
 * JobPilot "Vector Wing J" geometric mark.
 * Flat single-color two-polygon silhouette engineered for legibility down to 16px.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ className = '', size = 24 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M19 4H25.5V20C25.5 25.25 21.25 29 15.5 29C10.9 29 7.5 26.6 6.2 22.6L11.8 20.5C12.4 22.5 13.7 23.6 15.6 23.6C17.9 23.6 19 22.2 19 19.9V4Z"
      fill="currentColor"
    />
    <path d="M5.5 16.5L16.5 5.5V13.8H11.8L5.5 16.5Z" fill="currentColor" />
  </svg>
);
