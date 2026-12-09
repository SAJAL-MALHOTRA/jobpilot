import React from 'react';

export interface BrandMarkProps {
  className?: string;
  size?: number;
}

/**
 * JobPilot geometric "Pilot Wing" emblem.
 * Precision two-facet flight vector housed inside a balanced squircle —
 * crisp at 16px favicon, 26px navbar, and large display sizes.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ className = '', size = 26 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect x="1.5" y="1.5" width="29" height="29" rx="8.5" fill="currentColor" />
    {/* Upper primary wing facet */}
    <path d="M8.5 15.2L23.2 8.8L15.6 16.4L8.5 15.2Z" fill="#FFFFFF" />
    {/* Lower directional keel facet */}
    <path d="M23.2 8.8L16.8 23.5L15.6 16.4L23.2 8.8Z" fill="#FFFFFF" fillOpacity="0.72" />
  </svg>
);
