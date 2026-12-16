import { game } from '../games/current.ts'

/**
 * The app's name as lettering. The SVG picks its own colour for light and dark mode, and as an
 * image it stays visible in Windows' high-contrast mode.
 */
export function Logo() {
  return (
    <h1>
      <img
        src={game.logo.url}
        alt={game.name}
        width={game.logo.width}
        height={game.logo.height}
        // Shrinks, keeping its shape, only on a screen narrower than the logo.
        className="h-8 w-auto max-w-full object-contain object-left"
      />
    </h1>
  )
}
