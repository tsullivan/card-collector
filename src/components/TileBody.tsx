import { codeAndNumber } from '../lib/codes.ts'
import { QueuedImg } from './QueuedImg.tsx'
import { WordPicture } from './WordPicture.tsx'
import type { ReactNode } from 'react'
import { game } from '../games/current.ts'
import { bandText } from '../lib/bands.ts'
import { variantBadges } from '../lib/cards.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'
import { Dots } from './Dots.tsx'
import { PICTURE, PICTURE_IMAGE, pictureColors } from './pictures.ts'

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
  // A die has no code or number, so its species is named.
  const code = codeAndNumber(printing.set, printing.num) || set?.name
  const elements = bandText(printing.colors)
  return (
    <>
      <div className={`overflow-hidden rounded-md ${PICTURE}`}>
        {/* The panel's picture, so picking a card costs no second request. */}
        {!image && game.squarePictures ? (
          <WordPicture printing={printing} className="size-full text-base" />
        ) : (
          <QueuedImg url={image?.large ?? ''} priority="screen" size="tile" alt="" className="size-full" imageClassName={PICTURE_IMAGE} colors={pictureColors(printing)} />
        )}
      </div>
      <Dots printing={printing} keepSpace className="mt-1.5" />
      <div className="mt-1 flex items-center gap-1 text-xs font-medium">
        {set?.icon && (
          <QueuedImg url={set.icon} priority="icon" size="icon" alt="" className="size-3.5 shrink-0" imageClassName="dark:invert" />
        )}
        <span className="truncate">{code}</span>
      </div>
      {showName && <div className="truncate text-sm">{printing.name}</div>}
      {elements && <div className="text-xs text-muted">{elements}</div>}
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
