import type { Mode } from '../lib/modes.ts'

/** The same purple as the tick beside the active mode in the mode menu. */
const ACTIVE_COLOR = 'text-indigo-700 dark:text-indigo-300'

/**
 * Each mode's icon, a solid shape in `currentColor` on a 32×32 grid. Both use tapered, pointed
 * strokes, to sit with the logo's serif lettering and the mana symbols behind the page.
 * - Search: an eye with a four-point spark in the iris.
 * - Trade: an open hand offering a card.
 *
 * With `colored`, it's purple, to mark the mode that's active.
 */
export function ModeIcon({
  mode,
  className = 'size-5',
  colored = false,
}: {
  mode: Mode
  className?: string
  colored?: boolean
}) {
  return (
    <svg aria-hidden="true" data-mode-icon={mode} viewBox="0 0 32 32" className={colored ? `${className} ${ACTIVE_COLOR}` : className} fill="currentColor">
      {mode === 'search' ? (
        <>
          {/* The upper and lower lids. */}
          <path d="M.5 17.5C5 8.5 10.5 4.5 17 4.5c6 0 10.5 3.5 14.5 9.5-4.5-3.5-9-5.3-14.5-5.2C10.8 8.9 5.8 11.8.5 17.5Z" />
          <path d="M2.5 18.3C7 23.5 11 26.2 16.5 26.2s10-3.2 14.5-9.7c-4.5 4.3-9 6.5-14.5 6.5S7 21.5 2.5 18.3Z" />
          {/* The iris, with the spark cut out of it. */}
          <path
            fillRule="evenodd"
            d="M16 10.2a5.9 5.9 0 1 1 0 11.8 5.9 5.9 0 0 1 0-11.8ZM16 11.6q.5 3.9 3 4.5-2.5.6-3 4.5-.5-3.9-3-4.5 2.5-.6 3-4.5Z"
          />
        </>
      ) : (
        <>
          {/* The card, with the same spark. */}
          <path
            fillRule="evenodd"
            d="M13.5.8l10.3 2.8-3.7 13.8-10.3-2.8ZM16.9 5.2q-.1 3-2.3 4 2.6.2 3.3 3 .1-3 2.3-4-2.6-.2-3.3-3Z"
          />
          {/* The hand, palm up, the thumb over it. */}
          <path d="M.8 22.5c2.7-2.5 5-3.7 8-4 2.8-.3 4.6.5 7 1.3l5 .9c2.3.7 2 3.8-.6 3.7l-5.7-.5c2 1.8 5 2.2 7.8.6 2.7-1.6 5.2-4.8 9.2-6.3.4 4-4.5 9-9.5 11.6-4 2-8.3 1.2-11.5.3-2.5-.5-4.5.2-6.7 1.9Z" />
        </>
      )}
    </svg>
  )
}
