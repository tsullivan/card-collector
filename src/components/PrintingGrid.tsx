import { memo } from 'react'
import type { RefObject } from 'react'
import { game } from '../games/current.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'
import { typeSubgroupOf } from '../lib/sortOwned.ts'
import { PRINTING_SORTS, printingKindGroup, printingTypeGroup } from '../lib/sortPrintings.ts'
import type { PrintingSortId } from '../lib/sortPrintings.ts'
import { CardGrid } from './CardGrid.tsx'
import { CardTile } from './CardTile.tsx'
import { TileBody } from './TileBody.tsx'
import { tileLabel } from './tiles.ts'
import { capital, words } from '../lib/words.ts'

interface TileProps {
  printing: Printing
  set: SetInfo | undefined
  selected: boolean
  /** For grids of different cards. */
  showName: boolean
  onSelect: (id: string) => void
}

const Tile = memo(function Tile({ printing, set, selected, showName, onSelect }: TileProps) {
  return (
    <CardTile id={printing.id} label={tileLabel(printing, set)} highlighted={selected} onHighlight={onSelect}>
      <TileBody printing={printing} set={set} showName={showName} />
    </CardTile>
  )
})

interface Props {
  title: string
  printings: Printing[]
  total: number
  sets: SetMap
  highlightedId: string | null
  filter: string
  filterRef: RefObject<HTMLInputElement | null>
  /** Updated with the number of columns, for preloading neighbors. */
  columnsRef: RefObject<number>
  preferred: string | null
  sort: PrintingSortId
  onSortChange: (sort: PrintingSortId) => void
  onFilterChange: (value: string) => void
  /** Everything in one set, rather than one card's printings. */
  wholeSet: boolean
  onHighlight: (id: string) => void
  onAdd: () => void
  onEditDetails: () => void
  onBack: () => void
  onClearPreferred: () => void
}

/** One card's printings, or a whole set, to choose what to add. */
export function PrintingGrid(props: Props) {
  const { printings, total } = props
  return (
    <CardGrid
      listId="printing-grid"
      sectionLabel={capital(words().printings)}
      listLabel={`${props.title} ${words().printings}`}
      title={props.title}
      count={
        printings.length === total
          ? `${total} ${total === 1 ? words().printing : words().printings}`
          : `${printings.length} of ${total}`
      }
      chips={
        props.preferred && (
          <button
            type="button"
            className="rounded-full border border-indigo-400 px-2 py-0.5 text-xs"
            onMouseDown={(e) => e.preventDefault()}
            onClick={props.onClearPreferred}
          >
            Preferring {props.preferred.toUpperCase()} ✕
          </button>
        )
      }
      items={printings}
      groupOf={
        props.sort === 'type'
          ? (p) => printingTypeGroup(p, props.sets)
          : props.sort === 'kind'
            ? (p) => printingKindGroup(p, props.sets)
            : undefined
      }
      // The smaller headings belong to the type sort's groups.
      subgroupOf={props.sort === 'type' ? typeSubgroupOf : undefined}
      colorsOf={(p) => p.colors}
      sort={{ value: props.sort, options: PRINTING_SORTS, onChange: (id) => props.onSortChange(id as PrintingSortId) }}
      getId={(p) => p.id}
      renderTile={(p) => (
        <Tile
          key={p.id}
          printing={p}
          set={props.sets.get(p.set)}
          selected={p.id === props.highlightedId}
          showName={props.wholeSet}
          onSelect={props.onHighlight}
        />
      )}
      highlightedId={props.highlightedId}
      filter={props.filter}
      filterLabel={`Filter ${words().printings}`}
      filterPlaceholder={props.wholeSet ? game.text.setFilter : game.text.printingFilter}
      filterRef={props.filterRef}
      columnsRef={props.columnsRef}
      emptyText={`No ${words().printings} match the filter.`}
      onFilterChange={props.onFilterChange}
      onHighlight={props.onHighlight}
      onEnter={(event) => (event.shiftKey ? props.onEditDetails() : props.onAdd())}
      onBack={props.onBack}
    />
  )
}
