import React from 'react';

export const CheckboxMark: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span className={`hand-drawn-checkbox${checked ? ' is-checked' : ''}`} aria-hidden="true">
    {checked && (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="var(--status-normal-text)"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ display: 'block', transform: 'rotate(-4deg)' }}
      >
        <path d="M4 12.5l5.2 5.5L20 6" />
      </svg>
    )}
  </span>
);
