'use client';

import React from 'react';

interface FounderSignatureMarkProps {
  className?: string;
}

/**
 * Original handwritten-style dark-blue vector electronic authorization mark for Lav Sharma.
 * Inline SVG ensures instantaneous crisp vector rendering in UI preview, print, and A4 PDF export.
 */
export function FounderSignatureMark({ className = 'w-48 h-14' }: FounderSignatureMarkProps) {
  return (
    <svg
      viewBox="0 0 280 78"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Electronic Authorization Signature of Lav Sharma"
      className={className}
    >
      <g stroke="#1E3A8A" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path
          d="M 24 22 C 29 14 38 11 40 16 C 42 21 31 38 22 48 C 19 52 24 54 31 52 C 39 50 47 47 54 45"
          strokeWidth="2.7"
        />
        <path
          d="M 54 45 C 51 40 45 41 44 46 C 43 51 49 51 54 46 C 56 44 57 42 57 47 C 58 50 61 49 64 44 C 66 41 68 48 72 48 C 75 48 78 42 82 40"
          strokeWidth="2.1"
        />
        <path
          d="M 118 18 C 110 13 96 17 97 26 C 98 34 116 34 116 44 C 116 52 101 55 92 49 C 89 47 91 44 95 45"
          strokeWidth="2.7"
        />
        <path
          d="M 118 48 C 124 38 131 21 132 14 C 133 11 129 13 128 19 C 126 30 124 41 124 49 C 127 42 133 39 136 42 C 138 45 137 49 141 48"
          strokeWidth="2.1"
        />
        <path
          d="M 152 44 C 148 39 142 41 142 46 C 142 50 148 50 152 44 C 153 47 155 49 158 45 C 161 41 163 40 164 43 C 165 46 164 48 167 45 C 170 42 173 41 174 46 C 175 49 178 42 181 42 C 183 42 184 48 187 47 C 190 46 192 41 195 41 C 197 41 198 47 202 46"
          strokeWidth="2.1"
        />
        <path
          d="M 213 43 C 209 39 203 41 203 46 C 203 50 209 49 213 44 C 215 47 219 48 228 45 C 239 42 250 40 258 41"
          strokeWidth="2.1"
        />
        <path d="M 28 60 C 92 55 182 53 246 57" strokeWidth="1.6" strokeOpacity="0.82" />
      </g>
    </svg>
  );
}

