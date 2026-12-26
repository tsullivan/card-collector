/** A tile for a row of a deck, or for one copy of its card. */
import { memo } from 'react'
import { game } from '../games/current.ts'
import { finishesOf, finishLabel } from '../lib/cards.ts'
import { codeAndNumber } from '../lib/codes.ts'
import type { SetInfo } from '../lib/data/types.ts'
import { describeCopy, describeOwned } from '../lib/owned.ts'
import type { DeckTile, OwnedCard } from '../lib/owned.ts'
import { CardTile } from './CardTile.tsx'
import { PICTURE, PICTURE_IMAGE } from './pictures.ts'
import { QueuedImg } from './QueuedImg.tsx'
import { TileBadge, TileBody } from './TileBody.tsx'

/**
 * The row's own variant, as badges. The plain finish, NM and English go without saying, and so does
 * the finish of a printing that comes in only one ("Foil only" already says it).
 */
function rowBadges(card: OwnedCard): string[] {
  const onlyFinish = !!card.printing && finishesOf(card.printing).length === 1
  return [
    card.finish !== game.finishes[0]!.id && !onlyFinish ? finishLabel(card.finish) : '',
    card.condition !== 'NM' ? card.condition : '',
    card.language !== 'en' ? card.language.toUpperCase() : '',
  ].filter(Boolean)
}

/** A tile for a row the loaded card data doesn't have. */
function RowTileBody({ card }: { card: OwnedCard }) {
  return (
    <>
      <div className={`overflow-hidden rounded-md ${PICTURE}`}>
        <QueuedImg url={card.imageUrl} priority="screen" size="tile" alt="" className="size-full" imageClassName={PICTURE_IMAGE} />
      </div>
      <div className="mt-1 truncate text-xs font-medium">
        {codeAndNumber(card.set, card.collectorNumber) || card.setName}
      </div>
      <div className="truncate text-sm">{card.name}</div>
      {rowBadges(card).length > 0 && (
        <div className="mt-0.5 flex flex-wrap gap-1">
          {rowBadges(card).map((badge) => (
            <TileBadge key={badge}>{badge}</TileBadge>
          ))}
        </div>
      )}
    </>
  )
}

interface TileProps {
  tile: DeckTile
  set: SetInfo | undefined
  /** Left out where cards can't be checked. */
  checked?: boolean
  /** How many copies of the row are checked. */
  picked?: number
  /** Picked to show in the side panel: by a click, by focus, or with the arrow keys. */
  highlighted: boolean
  onHighlight: (id: string) => void
  onToggle?: (tile: DeckTile) => void
}

export const OwnedTile = memo(function OwnedTile({ tile, set, checked, picked = 0, highlighted, onHighlight, onToggle }: TileProps) {
  const { card, copy } = tile
  // A row with only some of its copies checked, one by one, in the order that shows them apart.
  const partial = copy === null && picked > 0 && picked < card.quantity
  return (
    <CardTile
      id={tile.id}
      label={
        copy === null
          ? `${describeOwned(card)}${partial ? `, ${picked} of ${card.quantity} selected` : ''}`
          : describeCopy(card, copy)
      }
      highlighted={highlighted}
      checked={checked}
      partial={partial}
      quantity={copy === null ? card.quantity : undefined}
      onHighlight={onHighlight}
      onToggle={() => onToggle?.(tile)}
    >
      {card.printing ? (
        <TileBody printing={card.printing} set={set} showName extraBadges={rowBadges(card)} />
      ) : (
        <RowTileBody card={card} />
      )}
    </CardTile>
  )
})
