import type { Mode } from '../lib/modes.ts'

/**
 * Each mode's icon, drawn with `currentColor` on a 24×24 grid.
 * - Search and build: a telescope on a tripod: look for a printing.
 * - View and manage: a pencil over a page: go over a deck's list and change it.
 */
export function ModeIcon({ mode, className = 'size-5' }: { mode: Mode; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      data-mode-icon={mode}
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {mode === 'build' ? (
        <>
          {/* The tube tilts up to the right: eyepiece, body, then the wider lens end. */}
          <g transform="translate(0 -2) rotate(-25 12 10)">
            <rect x="2.5" y="8.5" width="3" height="3" rx="0.5" />
            <rect x="5.5" y="7.5" width="10" height="5" rx="1" />
            <rect x="15.5" y="6.5" width="4" height="7" rx="1" />
          </g>
          {/* The tripod. */}
          <path d="M13 10.5L8.5 22M13 10.5l4.5 11.5M13 10.5V22" />
        </>
      ) : (
        <>
          {/* The page stops where the pencil crosses its upper right corner. */}
          <path d="M15 4H6.5A1.5 1.5 0 0 0 5 5.5v14A1.5 1.5 0 0 0 6.5 21h8a1.5 1.5 0 0 0 1.5-1.5V11" />
          {/* Lines of writing, clear of the pencil. */}
          <path d="M8 7h3M8 15.5h5M8 18h3" />
          {/* The pencil, its point near the middle of the page: body, then the band where the eraser starts. */}
          <g transform="translate(0 -5.5)">
            <path d="M19 7.5l2.5 2.5L13 18.5l-3.5 1 1-3.5z" />
            <path d="M17 9.5l2.5 2.5" />
          </g>
        </>
      )}
    </svg>
  )
}
