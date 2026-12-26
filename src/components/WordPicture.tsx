import type { Printing } from '../lib/data/types.ts'
import { ColorBand } from './ColorBand.tsx'

/** In place of an icon the page doesn't have: the printing's colors, and what it is in words. */
export function WordPicture({ printing, className }: { printing: Printing; className: string }) {
  return (
    <span data-testid="word-picture" className={`flex flex-col overflow-hidden text-center font-semibold ${className}`}>
      <ColorBand colors={printing.colors} className="flex h-1/3 w-full shrink-0" />
      <span className="flex flex-1 items-center justify-center p-1.5 leading-tight">{printing.type}</span>
    </span>
  )
}
