import { memo } from 'react'
import type { RefObject } from 'react'
import type { SetMap } from '../lib/data/sets.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'
import { CardGrid, GridTile } from './CardGrid.tsx'
import { TileBody } from './TileBody.tsx'
import { tileLabel } from './tiles.ts'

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
    <GridTile
      id={printing.id}
      selected={selected}
      label={tileLabel(printing, set)}
      className="aria-selected:border-indigo-500 aria-selected:bg-indigo-500/15"
      onClick={() => onSelect(printing.id)}
    >
      <TileBody printing={printing} set={set} showName={showName} />
    </GridTile>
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
      sectionLabel="Printings"
      listLabel={`${props.title} printings`}
      title={props.title}
      count={
        printings.length === total
          ? `${total} printing${total === 1 ? '' : 's'}`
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
      filterLabel="Filter printings"
      filterPlaceholder={props.wholeSet ? 'Filter: name, number, 1/1' : 'Filter: set, number, 1/1, red'}
      filterRef={props.filterRef}
      columnsRef={props.columnsRef}
      emptyText="No printings match the filter."
      onFilterChange={props.onFilterChange}
      onHighlight={props.onHighlight}
      onEnter={(event) => (event.shiftKey ? props.onEditDetails() : props.onAdd())}
      onBack={props.onBack}
    />
  )
}
