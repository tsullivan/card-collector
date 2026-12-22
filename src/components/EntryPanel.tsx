import { codeAndNumber } from '../lib/codes.ts'
import { useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { game } from '../games/current.ts'
import type { ImageStatus } from '../hooks/usePanelImage.ts'
import { useReplay } from '../hooks/useReplay.ts'
import { finishesOf, finishLabel, languageChoices, priceFor, variantBadges } from '../lib/cards.ts'
import type { Condition } from '../lib/cards.ts'
import { kindOf } from '../lib/data/kinds.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Finish, Printing } from '../lib/data/types.ts'
import type { EntrySettings } from '../lib/entryPayload.ts'
import { conditionText, languageText } from '../lib/entryText.ts'
import { printingFacts } from '../lib/printingFacts.ts'
import { instantText, searchFor } from '../lib/owned.ts'
import type { CardSearch } from '../lib/owned.ts'
import type { OwnedCard } from '../lib/owned.ts'
import { CardDetails } from './CardDetails.tsx'
import { CONTROL_CLASS } from './controlClass.ts'
import { Field } from './Field.tsx'
import { PrintingImage } from './PrintingImage.tsx'
import { VariantFields } from './VariantFields.tsx'

interface EntryProps {
  mode?: 'entry'
  printing: Printing | null
  sets: SetMap | null
  settings: EntrySettings | null
  imageStatus: ImageStatus
  onImageLoad: (url: string) => void
  onImageError: () => void
  /** Increases on each add. */
  added: number
  quantityRef: RefObject<HTMLInputElement | null>
  onQuantity: (qty: number | null) => void
  onFinish: (finish: Finish) => void
  onCondition: (condition: Condition) => void
  onLanguage: (language: string) => void
  onAdd: () => void
  onBack: () => void
}

/** Shows a card you have, with nothing to change. */
interface ReadonlyProps {
  mode: 'readonly'
  card: OwnedCard | null
  sets: SetMap | null
  imageStatus: ImageStatus
  onImageLoad: (url: string) => void
  onImageError: () => void
  /** Shown when there's no card. */
  emptyText: string
  /** A link to search for the card. Without it, the panel has none. */
  search?: {
    /** Where the link goes, so it can open in a new tab. */
    href: (search: CardSearch) => string
    /** A plain click: search here instead. */
    onOpen: (search: CardSearch) => void
  }
}

type Props = EntryProps | ReadonlyProps

/** The printing's picture, name, set, badges and token details. */
function PrintingSummary({ printing, sets, imageStatus, onImageLoad, onImageError, saved }: {
  printing: Printing
  /** The sheet row's details, if it has them. */
  saved?: Record<string, string>
  sets: SetMap | null
  imageStatus: ImageStatus
  onImageLoad: (url: string) => void
  onImageError: () => void
}) {
  const set = sets?.get(printing.set)
  const details = printing.faces ?? []
  const facts = printingFacts(printing)
  return (
    <>
      <PrintingImage
        printing={printing}
        setName={set?.name}
        status={imageStatus}
        onLoad={onImageLoad}
        onError={onImageError}
      />

      <h2 className="mt-3 text-lg font-bold">{printing.name}</h2>
      <p className="text-sm text-muted">
        {[set?.name ?? printing.set, codeAndNumber(printing.set, printing.num)].join(' · ')}
      </p>
      <div className="mt-1 flex flex-wrap gap-1">
        {kindOf(printing.kind).marked && (
          <span className="rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-950">
            {kindOf(printing.kind).label}
          </span>
        )}
        {variantBadges(printing).map((badge) => (
          <span key={badge} className="rounded bg-slate-200 px-1.5 text-xs dark:bg-slate-700">
            {badge}
          </span>
        ))}
      </div>
      {details.map((face, i) => (
        <div key={i} className="mt-2 text-sm">
          {face.typeLine && <p>{face.typeLine}</p>}
          <p className="font-medium">
            {details.length > 1 && `${face.name}: `}
            {[face.stats, face.colors].filter(Boolean).join(' · ')}
          </p>
          {face.text && (
            <p className="whitespace-pre-line text-muted">{face.text}</p>
          )}
        </div>
      ))}
      <dl aria-label="Printing details" className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        {[...facts.printing, ...facts.source].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <CardDetails cardId={printing.id} saved={saved} />
    </>
  )
}

/** A card the loaded card data doesn't have: what its sheet row says. */
function RowSummary({ card }: { card: OwnedCard }) {
  const [failed, setFailed] = useState(false)
  return (
    <>
      <div className="flex justify-center">
        {card.imageUrl && !failed ? (
          <img
            src={card.imageUrl}
            alt={card.name}
            className="aspect-[5/7] w-4/5 max-w-64 rounded-xl bg-slate-200 dark:bg-slate-800"
            onError={() => setFailed(true)}
          />
        ) : (
          <p className="flex aspect-[5/7] w-4/5 items-center justify-center rounded-xl border-2 border-dashed border-slate-400 text-sm text-muted">
            Image unavailable
          </p>
        )}
      </div>
      <h2 className="mt-3 text-lg font-bold">{card.name}</h2>
      <p className="text-sm text-muted">
        {[card.setName || card.set, codeAndNumber(card.set, card.collectorNumber)].join(' · ')}
      </p>
      {card.details && <p className="mt-2 text-sm">{card.details}</p>}
      <p className="mt-2 text-sm text-muted">This printing isn’t in the loaded card data.</p>
    </>
  )
}

/**
 * Goes to Search with this printing's set and number typed in and its printings open, as after
 * Enter, so Search shows this version in its side panel.
 */
function SearchLink({ card, search }: { card: OwnedCard; search: NonNullable<ReadonlyProps['search']> }) {
  const target = searchFor(card)
  return (
    <p className="mt-3 text-sm">
      <a
        className="font-medium underline"
        href={search.href(target)}
        onClick={(event) => {
          // A new tab, window or download keeps the link's own address.
          if (event.defaultPrevented || event.button !== 0) return
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          search.onOpen(target)
        }}
      >
        Search for {target.query}
      </a>
    </p>
  )
}

/** What the sheet row holds, as text. */
function ReadonlyPanel(props: ReadonlyProps) {
  const { card } = props
  if (!card) return <p className="py-16 text-center text-sm text-muted">{props.emptyText}</p>
  const rows: [string, string][] = [
    ['Quantity', String(card.quantity)],
    ['Finish', finishLabel(card.finish)],
    ['Condition', conditionText(card.condition)],
    ['Language', languageText(card.language)],
    ...(game.noPrices
      ? []
      : [['Price each, when added', card.priceUsd ? `$${card.priceUsd}` : 'Not recorded'] as [string, string]]),
  ]
  if (card.firstAdded !== null) rows.push(['First added', instantText(card.firstAdded)])
  return (
    <>
      {card.printing ? (
        <PrintingSummary
          printing={card.printing}
          saved={card.extras}
          sets={props.sets}
          imageStatus={props.imageStatus}
          onImageLoad={props.onImageLoad}
          onImageError={props.onImageError}
        />
      ) : (
        <RowSummary card={card} />
      )}
      <dl aria-label="In this deck" className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {props.search && <SearchLink card={card} search={props.search} />}
      <p className="mt-3 text-center text-sm text-muted">
        Select cards, then Transfer to move them.{' '}
        {card.cardUrl && (
          <a className="underline" href={card.cardUrl} target="_blank" rel="noreferrer" tabIndex={-1}>
            {game.source.name} page
          </a>
        )}
      </p>
    </>
  )
}

/**
 * The side panel. In entry mode it shows what Enter will add, with its settings. Read-only, it
 * shows a card you have, from its sheet row.
 */
export function EntryPanel(props: Props) {
  const panelRef = useRef<HTMLElement>(null)
  useReplay(panelRef, props.mode === 'readonly' ? 0 : props.added, 'animate-flash')
  return (
    <section
      ref={panelRef}
      aria-label={props.mode === 'readonly' ? 'Card panel' : 'Entry panel'}
      className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
    >
      {props.mode === 'readonly' ? <ReadonlyPanel {...props} /> : <EntryForm {...props} />}
    </section>
  )
}

function EntryForm(props: EntryProps) {
  const { printing, sets, settings, imageStatus } = props

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) props.onAdd()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      props.onBack()
    }
  }

  if (!printing || !settings) {
    return (
      <p className="py-16 text-center text-sm text-muted">
        {game.text.emptyEntry}
      </p>
    )
  }
  return (
    // Keys from the fields inside bubble up to here.
    <div onKeyDown={onKeyDown}>
      <PrintingSummary
        printing={printing}
        sets={sets}
        imageStatus={imageStatus}
        onImageLoad={props.onImageLoad}
        onImageError={props.onImageError}
      />
      {!game.noPrices && (
        <p className="mt-2 text-sm">
          Price:{' '}
          <span className="font-semibold">
            {priceFor(printing, settings.finish)
              ? `$${priceFor(printing, settings.finish)}`
              : '—'}
          </span>
        </p>
      )}

      <div className="mt-2 grid grid-cols-2 gap-2">
        <Field label="Quantity" hint="3x …">
          <input
            ref={props.quantityRef}
            inputMode="numeric"
            className={CONTROL_CLASS}
            value={settings.qty}
            onFocus={(e) => e.target.select()}
            onChange={(e) =>
              props.onQuantity(Number(e.target.value.replace(/\D/g, '').slice(-2)) || null)
            }
          />
        </Field>
        <VariantFields
          finishes={finishesOf(printing)}
          finish={settings.finish}
          finishHint="⌥F"
          condition={settings.condition}
          languages={languageChoices(printing)}
          language={settings.language}
          onFinish={props.onFinish}
          onCondition={props.onCondition}
          onLanguage={props.onLanguage}
        />
      </div>
      <button
        type="button"
        className="mt-3 w-full rounded-md bg-indigo-600 py-2 font-semibold text-white"
        onClick={props.onAdd}
      >
        Add <kbd className="ml-1 text-xs opacity-90">Enter</kbd>
      </button>
      <p className="mt-1 text-center text-sm text-muted">
        Shift+Enter in the grid edits these first.{' '}
        <a className="underline" href={printing.url} target="_blank" rel="noreferrer" tabIndex={-1}>
          {game.source.name} page
        </a>
      </p>
    </div>
  )
}
