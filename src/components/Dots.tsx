import { game } from '../games/current.ts'
import type { Printing } from '../lib/data/types.ts'

interface Props {
  printing: Printing
  /** Keep the row's height for a printing with no rating, so what's under it lines up in a grid. */
  keepSpace?: boolean
  className?: string
}

/** A printing's rating as a row of dots, some filled, such as a die's health out of four. */
export function Dots({ printing, keepSpace = false, className = '' }: Props) {
  if (!game.rating) return null
  const rating = game.rating(printing)
  if (!rating) return keepSpace ? <div aria-hidden="true" className={`h-4 ${className}`} /> : null
  return (
    <div role="img" aria-label={rating.label} title={rating.label} className={`flex h-4 w-fit gap-1.5 ${className}`}>
      {Array.from({ length: rating.of }, (_, i) => (
        <span
          key={i}
          data-filled={i < rating.value}
          className={`size-4 rounded-full ${
            i < rating.value ? 'bg-slate-900 dark:bg-white' : 'border-2 border-slate-500 dark:border-slate-400'
          }`}
        />
      ))}
    </div>
  )
}
