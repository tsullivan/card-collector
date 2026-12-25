import { game } from '../games/current.ts'
import { inkId } from './pictures.ts'

/** A filter that draws whatever isn't transparent in one color. */
function Ink({ color }: { color: string }) {
  return (
    <filter id={inkId(color)} colorInterpolationFilters="sRGB">
      <feFlood floodColor={color} />
      <feComposite in2="SourceAlpha" operator="in" />
    </filter>
  )
}

/** The filters that color a game's pictures. One on the page serves them all. */
export function Inks() {
  if (!game.inks) return null
  return (
    // Not `display: none`, which would turn the filters off.
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      {game.inks.map((color) => (
        <Ink key={color} color={color} />
      ))}
    </svg>
  )
}
