import { bandsOf } from '../lib/bands.ts'

/**
 * A thick band in the game's colors for something, split when it has two. Outlined, so black shows
 * in dark mode and ivory in light. Only for the eye: its names go beside it, as `bandText`.
 */
export function ColorBand({ colors, className }: { colors: string[] | undefined; className: string }) {
  const bands = bandsOf(colors)
  if (!bands.length) return null
  return (
    <span
      aria-hidden="true"
      data-testid="color-band"
      className={`overflow-hidden rounded-sm border border-slate-500 dark:border-slate-400 ${className}`}
    >
      {bands.map((b) => (
        <span key={b.label} className="flex-1" style={{ backgroundColor: b.color }} />
      ))}
    </span>
  )
}
