import { bandText } from '../lib/bands.ts'
import { codeAndNumber } from '../lib/codes.ts'
import { useRef } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { game } from '../games/current.ts'
import { useReplay } from '../hooks/useReplay.ts'
import { finishesOf, finishLabel, languageChoices, priceFor, variantBadges } from '../lib/cards.ts'
import type { Condition } from '../lib/cards.ts'
import { kindOf } from '../lib/data/kinds.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Finish, Printing } from '../lib/data/types.ts'
import type { EntrySettings } from '../lib/entryPayload.ts'
import { conditionText, languageText } from '../lib/entryText.ts'
import { printingFacts } from '../lib/printingFacts.ts'
import { instantText, searchForSet } from '../lib/owned.ts'
import type { OwnedCard } from '../lib/owned.ts'
import { CardDetails } from './CardDetails.tsx'
import { Dots } from './Dots.tsx'
import { CONTROL_CLASS } from './controlClass.ts'
import { Field } from './Field.tsx'
import { Badges, CardFaces, DetailList } from './Metadata.tsx'
import { PICTURE, pictureColors } from './pictures.ts'
import { PrintingImage } from './PrintingImage.tsx'
import { QueuedImg } from './QueuedImg.tsx'
import { Sides } from './Sides.tsx'
import { SearchLink, SearchLinks } from './SearchLinks.tsx'
import type { SearchTo } from './SearchLinks.tsx'
import { VariantFields } from './VariantFields.tsx'
import { capital, words } from '../lib/words.ts'

interface EntryProps {
  mode?: 'entry'
  printing: Printing | null
  sets: SetMap | null
  settings: EntrySettings | null
  /** Increases on each add. */
  added: number
  quantityRef: RefObject<HTMLInputElement | null>
  onQuantity: (qty: number | null) => void
  onFinish: (finish: Finish) => void
  onCondition: (condition: Condition) => void
  onLanguage: (language: string) => void
  onAdd: () => void
  onBack: () => void
  /** A link to the printing's whole set. Without it, the panel has none. */
  search?: SearchTo
}

/** Shows a card you have, with nothing to change. */
interface ReadonlyProps {
  mode: 'readonly'
  card: OwnedCard | null
  sets: SetMap | null
  /** Shown when there's no card. */
  emptyText: string
  /** Links to search for the card and its set. Without it, the panel has none. */
  search?: SearchTo
  /** Cards can't be moved from here, so the panel doesn't say how. */
  viewOnly?: boolean
}

type Props = EntryProps | ReadonlyProps

/** The printing's picture, name, set, badges and token details. */
function PrintingSummary({ printing, sets, saved }: {
  printing: Printing
  /** The sheet row's details, if it has them. */
  saved?: Record<string, string>
  sets: SetMap | null
}) {
  const set = sets?.get(printing.set)
  const facts = printingFacts(printing)
  const kind = kindOf(printing.kind)
  return (
    <>
      <PrintingImage printing={printing} setName={set?.name} priority="panel" />

      <h2 className="mt-3 text-lg font-bold">{printing.name}</h2>
      <p className="text-sm text-muted">
        {[set?.name ?? printing.set, codeAndNumber(printing.set, printing.num), bandText(printing.colors)].filter(Boolean).join(' · ')}
      </p>
      <Dots printing={printing} className="mt-1.5" />
      <Badges kind={kind.marked ? kind.label : undefined} badges={variantBadges(printing)} />
      <CardFaces faces={printing.faces} className="mt-2" />
      <Sides sides={printing.sides} colors={pictureColors(printing)} className="mt-3" />
      <DetailList label={`${capital(words().printing)} details`} rows={[...facts.printing, ...facts.source]} className="mt-3 gap-y-0.5" />
      <CardDetails cardId={printing.id} saved={saved} />
    </>
  )
}

/** A card the loaded card data doesn't have: what its sheet row says. */
function RowSummary({ card }: { card: OwnedCard }) {
  return (
    <>
      <div className="flex justify-center">
        <QueuedImg
          url={card.imageUrl}
          priority="panel"
          size="panel"
          alt={card.name}
          className={`w-4/5 max-w-64 rounded-xl ${PICTURE}`}
        />
      </div>
      <h2 className="mt-3 text-lg font-bold">{card.name}</h2>
      <p className="text-sm text-muted">
        {[card.setName || card.set, codeAndNumber(card.set, card.collectorNumber)].filter(Boolean).join(' · ')}
      </p>
      {card.details && <p className="mt-2 text-sm">{card.details}</p>}
      <p className="mt-2 text-sm text-muted">This {words().printing} isn’t in the loaded {words().data}.</p>
    </>
  )
}

/** What the sheet row holds, as text. */
function ReadonlyPanel(props: ReadonlyProps) {
  const { card } = props
  if (!card) return <p className="py-16 text-center text-sm text-muted">{props.emptyText}</p>
  const rows: [string, string][] = [
    ['Quantity', String(card.quantity)],
    ...(game.conditionOnly ? [] : [['Finish', finishLabel(card.finish)] as [string, string]]),
    ['Condition', conditionText(card.condition)],
    ...(game.conditionOnly ? [] : [['Language', languageText(card.language)] as [string, string]]),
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
        />
      ) : (
        <RowSummary card={card} />
      )}
      <DetailList label={`In this ${words().deck}`} rows={rows} className="mt-3 gap-y-0.5" valueClassName="font-medium" />
      {props.search && <SearchLinks card={card} sets={props.sets} search={props.search} />}
      <p className="mt-3 text-center text-sm text-muted">
        {!props.viewOnly && <>Select {words().cards}, then Transfer to move them. </>}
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
      aria-label={props.mode === 'readonly' ? `${capital(words().card)} panel` : 'Entry panel'}
      className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
    >
      {props.mode === 'readonly' ? <ReadonlyPanel {...props} /> : <EntryForm {...props} />}
    </section>
  )
}

function EntryForm(props: EntryProps) {
  const { printing, sets, settings } = props
  const set = printing && sets && searchForSet(printing, sets)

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
      <PrintingSummary printing={printing} sets={sets} />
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
        {printing.url && (
          <a className="underline" href={printing.url} target="_blank" rel="noreferrer" tabIndex={-1}>
            {game.source.name} page
          </a>
        )}
      </p>
      {props.search && set && (
        <p className="mt-2 text-center text-sm">
          <SearchLink target={set} label={`Search for ${words().set}`} search={props.search} />
        </p>
      )}
    </div>
  )
}
