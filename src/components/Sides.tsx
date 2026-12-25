import type { PictureColors } from '../games/game.ts'
import type { Printing } from '../lib/data/types.ts'
import { inkStyles } from './pictures.ts'

/** Every face of a die: its icon, with its words below. Just the words for a face without an icon. */
export function Sides({ sides, colors, className = '' }: {
  sides: Printing['sides']
  colors?: PictureColors | null
  className?: string
}) {
  if (!sides?.length) return null
  const ink = inkStyles(colors)
  return (
    <section className={className}>
      <h3 className="text-sm font-semibold">{`All ${sides.length} faces`}</h3>
      <ul className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-x-1.5 gap-y-2">
        {sides.map(([words, picture], i) => (
          <li key={i} className="flex flex-col items-center text-center text-sm leading-tight">
            {/* A box either way, so the words line up. White for a face with no icon. */}
            <span
              className="mb-1 flex size-14 items-center justify-center rounded-md border border-slate-300 bg-white p-1 text-slate-900 dark:border-slate-500"
              style={picture ? ink.box : undefined}
            >
              {picture ? <img src={picture} alt="" className="size-full" style={ink.image} /> : <span aria-hidden="true" className="text-xs">No icon</span>}
            </span>
            {words}
          </li>
        ))}
      </ul>
    </section>
  )
}
