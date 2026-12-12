// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useId } from "react";

/** A cloud above a local server, with traces to the two emulators. */
export function WorkspaceIllustration() {
  const grid = useId();
  const ink = useId();
  return (
    <svg
      viewBox="0 0 340 212"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <pattern id={grid} width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r="1" stroke="none" fill="currentColor" />
        </pattern>
        <linearGradient id={ink} x1="0" y1="0" x2="0.9" y2="1">
          <stop stopColor="currentColor" stopOpacity="0.65" />
          <stop offset="1" stopColor="currentColor" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="324" height="196" fill={`url(#${grid})`} opacity="0.22" stroke="none" />
      <path d="M22 137 170 65 318 137 170 209Z" strokeDasharray="3 5" opacity="0.35" />
      <path d="M41 101 98 130M299 101 242 130M44 161 98 135M296 161 242 135" opacity="0.65" />
      {[0, 1].map((side) => (
        <g key={side} transform={side ? "translate(340 0) scale(-1 1)" : undefined}>
          <circle cx="44" cy="161" r="4" fill="var(--card)" />
          <circle cx="68" cy="149.5" r="2" fill="currentColor" />
          <path d="M22 80 42 70 62 80V102L42 112 22 102Z" fill="var(--card)" />
          <path d="M22 80 42 90 62 80M42 90V112" />
          <path d="M42 90 62 80V102L42 112Z" fill="currentColor" opacity="0.25" />
        </g>
      ))}
      {[19, 0].map((offset) => (
        <g key={offset} transform={`translate(0 ${offset})`}>
          <path d="M90 123 170 84 250 123V140L170 179 90 140Z" fill="var(--card)" />
          <path d="M90 123 170 162 250 123V140L170 179 90 140Z" fill="currentColor" opacity="0.12" />
          <path d="M90 123 170 162 250 123V140L170 179V162" />
          <path d="M170 162 250 123V140L170 179Z" fill={`url(#${ink})`} />
          <path d="M102 137 106 139M114 143 118 145M133 152 155 163" strokeWidth="3" />
        </g>
      ))}
      <ellipse cx="170" cy="121" rx="36" ry="12" fill="currentColor" opacity="0.12" />
      <path d="M150 82V111M170 82V124M190 82V111" strokeDasharray="2 4" />
      <path d="M136 85a22 22 0 0 1-2-44 34 34 0 0 1 66 4 20 20 0 0 1 3 40Z" fill="var(--card)" />
      <path d="M136 85a22 22 0 0 1-2-44 34 34 0 0 1 66 4 20 20 0 0 1 3 40Z" fill={`url(#${ink})`} strokeWidth="2" />
      <path d="M137 52a11 11 0 0 0-11 11M145 43a23 23 0 0 1 24-17" stroke="white" opacity="0.65" strokeWidth="3" />
    </svg>
  );
}
