import { useId, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { game } from '../games/current.ts'
import type { InfoSection } from '../games/game.ts'
import type { DeckDescription } from '../hooks/useDeckDescription.ts'
import { deckStats } from '../lib/deckStats.ts'
import type { OwnedCard } from '../lib/owned.ts'
import { DescriptionEditor } from './DescriptionEditor.tsx'
import { bandsOf, bandText } from '../lib/bands.ts'
import { Modal } from './Modal.tsx'
import { cardsText } from '../lib/words.ts'

interface Props {
  deck: string
  /** Every row in the deck, whatever the list is filtered to. */
  cards: OwnedCard[]
  /** Null when descriptions can't be read or written. */
  description: DeckDescription | null
  /** When the card data's prices are from. */
  pricesUpdatedAt: string
  onClose: () => void
}

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mt-5">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
  )
}

function SectionBody({ section }: { section: InfoSection }) {
  if (section.type === 'counts') {
    return (
      <>
        <dl className="mt-1">
          {section.rows.map(({ label, cards }) => (
            <div key={label} className="flex justify-between border-b border-slate-200 py-1 dark:border-slate-800">
              <dt>{label}</dt>
              <dd className="font-semibold tabular-nums">{cards}</dd>
            </div>
          ))}
        </dl>
        {section.note && <p className="mt-1 text-sm text-muted">{section.note}</p>}
      </>
    )
  }
  if (section.type === 'groups') {
    if (!section.groups.length) return <p className="text-sm text-muted">{section.empty}</p>
    return (
      <ul className="mt-1">
        {section.groups.map((group) => (
          <li key={group.label} className="py-1">
            <div className="flex justify-between gap-3">
              <span>{group.label}</span>
              <span className="font-semibold tabular-nums">{group.cards}</span>
            </div>
            <div className="text-sm text-muted">
              {group.names.map((name) => `${name.cards}× ${name.label}`).join(', ')}
            </div>
          </li>
        ))}
      </ul>
    )
  }
  if (!section.rows.length) return <p className="text-sm text-muted">{section.empty}</p>
  const most = Math.max(...section.rows.map((r) => r.cards), 1)
  return (
    <ul className="mt-1">
      {section.rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[9rem_1fr_2.5rem] items-center gap-2 py-1">
          <span>
            {row.label}
            {bandText(row.colors) && <span className="block text-sm text-muted">{bandText(row.colors)}</span>}
          </span>
          <span aria-hidden="true">
            {bandsOf(row.colors).length ? (
              // One above the other, so each runs the bar's whole length.
              <span
                className="flex h-5 flex-col overflow-hidden rounded-r border border-slate-500 dark:border-slate-400"
                style={{ width: `${(row.cards / most) * 100}%` }}
              >
                {bandsOf(row.colors).map((b) => (
                  <span key={b.label} className="flex-1" style={{ backgroundColor: b.color }} />
                ))}
              </span>
            ) : (
              <span
                className="block h-3 rounded-r bg-indigo-600 dark:bg-indigo-400"
                style={{ width: `${(row.cards / most) * 100}%` }}
              />
            )}
          </span>
          <span className="text-right font-semibold tabular-nums">{row.cards}</span>
        </li>
      ))}
    </ul>
  )
}

/** A deck's description and value, then what the game says it holds. */
export function DeckInfoDialog({ deck, cards, description, pricesUpdatedAt, onClose }: Props) {
  const stats = useMemo(() => deckStats(cards), [cards])
  const sections = useMemo(() => game.deckInfo(cards), [cards])
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  const asOf = new Date(pricesUpdatedAt)

  return (
    <Modal
      labelledBy={titleId}
      dialogRef={dialogRef}
      className="w-[min(30rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-300 p-4 dark:border-slate-700">
        <h2 id={titleId} className="min-w-0 text-lg font-bold break-words">
          {deck}
          <span className="block text-sm font-normal text-muted">
            {cardsText(stats.cards)}
          </span>
        </h2>
        <button
          type="button"
          className="cursor-pointer rounded-md border border-slate-400 px-4 py-2 dark:border-slate-500"
          onClick={() => dialogRef.current?.close()}
        >
          Close
        </button>
      </div>
      <div className="max-h-[70dvh] overflow-y-auto px-4 pb-4">
        {description && (
          <Section title="Description">
            <DescriptionEditor description={description} />
          </Section>
        )}

        {!game.noPrices && (
          <Section title="Total value">
            <p className="text-xl font-bold tabular-nums">{USD.format(stats.value)}</p>
            <p className="text-sm text-muted">
              {game.source.name} prices{Number.isNaN(asOf.getTime()) ? '' : ` as of ${asOf.toLocaleDateString()}`}, not
              adjusted for condition.
              {stats.unpriced > 0 && ` No price for ${cardsText(stats.unpriced)}.`}
            </p>
          </Section>
        )}

        {sections.map((section) => (
          <Section key={section.title} title={section.title}>
            <SectionBody section={section} />
          </Section>
        ))}
      </div>
    </Modal>
  )
}
