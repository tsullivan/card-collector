import { useId, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { game } from '@game'
import type { DeckDescription } from '../hooks/useDeckDescription.ts'
import { deckStats } from '../lib/deckStats.ts'
import type { OwnedCard } from '../lib/owned.ts'
import { DescriptionEditor } from './DescriptionEditor.tsx'
import { Modal } from './Modal.tsx'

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

/** A deck's description, value, types, lands and colors. */
export function DeckInfoDialog({ deck, cards, description, pricesUpdatedAt, onClose }: Props) {
  const stats = useMemo(() => deckStats(cards), [cards])
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  const types: [string, number][] = [
    ['Lands', stats.lands],
    ['Creatures', stats.creatures],
    ['Artifacts', stats.artifacts],
    ['Other spells', stats.otherSpells],
  ]
  if (stats.tokens) types.push(['Tokens', stats.tokens])
  if (stats.unknown) types.push(['Not in card data', stats.unknown])
  const most = Math.max(...stats.colors.map((c) => c.cards), 1)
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
            {stats.cards} {stats.cards === 1 ? 'card' : 'cards'}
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

        <Section title="Total value">
          <p className="text-xl font-bold tabular-nums">{USD.format(stats.value)}</p>
          <p className="text-sm text-muted">
            {game.source.name} prices{Number.isNaN(asOf.getTime()) ? '' : ` as of ${asOf.toLocaleDateString()}`}, not
            adjusted for condition.
            {stats.unpriced > 0 && ` No price for ${stats.unpriced} ${stats.unpriced === 1 ? 'card' : 'cards'}.`}
          </p>
        </Section>

        <Section title="Card types">
          <dl className="mt-1">
            {types.map(([label, n]) => (
              <div key={label} className="flex justify-between border-b border-slate-200 py-1 dark:border-slate-800">
                <dt>{label}</dt>
                <dd className="font-semibold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1 text-sm text-muted">
            Each card counts once: artifact creatures as creatures, artifact lands as lands.
          </p>
        </Section>

        <Section title="Land types">
          {stats.landTypes.length ? (
            <ul className="mt-1">
              {stats.landTypes.map((type) => (
                <li key={type.label} className="py-1">
                  <div className="flex justify-between gap-3">
                    <span>{type.label}</span>
                    <span className="font-semibold tabular-nums">{type.cards}</span>
                  </div>
                  <div className="text-sm text-muted">
                    {type.names.map((land) => `${land.cards}× ${land.label}`).join(', ')}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No lands.</p>
          )}
        </Section>

        <Section title="Colors of nonland cards">
          {stats.colors.length ? (
            <ul className="mt-1">
              {stats.colors.map((color) => (
                <li key={color.label} className="grid grid-cols-[9rem_1fr_2.5rem] items-center gap-2 py-1">
                  <span>{color.label}</span>
                  <span aria-hidden="true">
                    <span
                      className="block h-3 rounded-r bg-indigo-600 dark:bg-indigo-400"
                      style={{ width: `${(color.cards / most) * 100}%` }}
                    />
                  </span>
                  <span className="text-right font-semibold tabular-nums">{color.cards}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No nonland cards.</p>
          )}
        </Section>
      </div>
    </Modal>
  )
}
