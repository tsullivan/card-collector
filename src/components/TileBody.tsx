import { codeAndNumber } from '../lib/codes.ts'
import { QueuedImg } from './QueuedImg.tsx'
import type { ReactNode } from 'react'
import { variantBadges } from '../lib/cards.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'

/** A small badge under a tile, such as "Borderless" or "Foil". */
export function TileBadge({ children }: { children: ReactNode }) {
  return <span className="rounded bg-slate-200 px-1 text-xs font-medium dark:bg-slate-700">{children}</span>
}

interface Props {
  printing: Printing
  set: SetInfo | undefined
  /** For grids of different cards. */
  showName: boolean
  /** More badges after the printing's own. */
  extraBadges?: string[]
}

/** What every card tile shows: image, set and number, and the printing's details. */
export function TileBody({ printing, set, showName, extraBadges = [] }: Props) {
  const image = printing.images[0]
  const badges = [...variantBadges(printing), ...extraBadges]
  const details = printing.faces ?? []
  const code = codeAndNumber(printing.set, printing.num)
  return (
    <>
      <div className="aspect-[5/7] overflow-hidden rounded-md bg-slate-200 dark:bg-slate-800">
        {/* The panel's picture, so picking a card costs no second request. */}
        <QueuedImg url={image?.large ?? ''} priority="screen" size="tile" alt="" className="size-full" />
      </div>
      <div className="mt-1 flex items-center gap-1 text-xs font-medium">
        {set?.icon && (
          <QueuedImg url={set.icon} priority="icon" size="icon" alt="" className="size-3.5 shrink-0" imageClassName="dark:invert" />
        )}
        <span className="truncate">{code}</span>
      </div>
      {showName && <div className="truncate text-sm">{printing.name}</div>}
      {details.length > 0 && (
        <div className="text-xs text-muted">
          {details.length > 1 && <div className="font-semibold">Double-faced</div>}
          {details.map((face, i) => (
            <div key={i}>
              <div className="truncate">
                {details.length > 1 && `${face.name} `}
                {[face.stats, face.colors].filter(Boolean).join(' · ')}
              </div>
              {face.text && <div className="truncate italic">{face.text}</div>}
            </div>
          ))}
        </div>
      )}
      {badges.length > 0 && (
        <div className="mt-0.5 flex flex-wrap gap-1">
          {badges.map((badge) => (
            <TileBadge key={badge}>{badge}</TileBadge>
          ))}
        </div>
      )}
    </>
  )
}
