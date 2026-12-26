import { game } from '../games/current.ts'

/** Says why there's no picture. */
export function noImageText(pausedUntil: number | null): string {
  if (!pausedUntil) return game.noPictureText ?? 'Image unavailable'
  const time = new Date(pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `Covers paused until ${time}: too many lookups`
}
