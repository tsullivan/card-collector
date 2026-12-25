import { game } from '../games/current.ts'
import { copyText } from '../lib/codes.ts'
import { useId, useRef, useState } from 'react'
import { finishLabel } from '../lib/cards.ts'
import { sameDeck } from '../lib/decks.ts'
import type { OwnedCard } from '../lib/owned.ts'
import type { TransferReply } from '../lib/sheets/transport.ts'
import { planTransfer, transferText } from '../lib/transfer.ts'
import type { TransferMove } from '../lib/transfer.ts'
import { QueuedImg } from './QueuedImg.tsx'
import { CONTROL_CLASS } from './controlClass.ts'
import { Modal } from './Modal.tsx'
import { PICTURE_IMAGE, pictureColors, THUMB } from './pictures.ts'
import { capital, words } from '../lib/words.ts'

interface Props {
  /** The deck the cards are in. */
  from: string
  decks: string[]
  cards: OwnedCard[]
  /** How many copies of each are checked, by card id. */
  picked: ReadonlyMap<string, number>
  /** Sends the moves. A refusal keeps the dialog open to say why; anything else closes it. */
  onTransfer: (plan: { moves: TransferMove[]; cards: number; to: string }) => Promise<TransferReply>
  onClose: () => void
}

/** Where the selected cards go, and how many of each: as many as are checked, unless you say otherwise. */
export function TransferDialog({ from, decks, cards, picked, onTransfer, onClose }: Props) {
  const [to, setTo] = useState('')
  // What's typed in each quantity box, by card id.
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [moving, setMoving] = useState(false)
  // Why the sheet refused the last try. Changing anything clears it.
  const [refused, setRefused] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const selectRef = useRef<HTMLSelectElement>(null)
  const titleId = useId()
  const deckId = useId()
  const statusId = useId()

  const startOf = (card: OwnedCard) => picked.get(card.id) ?? card.quantity
  const quantityOf = (card: OwnedCard): number | null => {
    const text = typed[card.id]
    if (text === undefined) return startOf(card)
    return /^\d+$/.test(text.trim()) ? Number(text) : null
  }
  const plan = planTransfer(
    from,
    to,
    cards.map((card) => ({ card, quantity: quantityOf(card) })),
  )
  const targets = decks.filter((d) => !sameDeck(d, from))

  return (
    <Modal
      labelledBy={titleId}
      dialogRef={dialogRef}
      initialFocus={selectRef}
      className="w-[min(40rem,calc(100vw-2rem))]"
      onClose={onClose}
      locked={moving}
    >
      <form
        className="flex max-h-[calc(100dvh-2rem)] flex-col"
        aria-busy={moving}
        onSubmit={(e) => {
          e.preventDefault()
          if (!plan.ok || moving) return
          setMoving(true)
          setRefused(null)
          void onTransfer({ moves: plan.moves, cards: plan.cards, to }).then((reply) => {
            setMoving(false)
            if (reply.type === 'rejected') setRefused(reply.message)
            else dialogRef.current?.close()
          })
        }}
      >
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 id={titleId} className="text-lg font-bold">
            Transfer from {from}
          </h2>
          <label htmlFor={deckId} className="mt-2 block text-sm">
            Move to
          </label>
          <select
            id={deckId}
            ref={selectRef}
            className={CONTROL_CLASS}
            value={to}
            disabled={moving}
            onChange={(e) => {
              setTo(e.target.value)
              setRefused(null)
            }}
          >
            <option value="">Choose a {words().deck}…</option>
            {targets.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <ul aria-label={`${capital(words().cards)} to move`} className="min-h-0 divide-y divide-slate-200 overflow-y-auto px-4 dark:divide-slate-800">
          {cards.map((card) => {
            const image = card.printing?.images[0]?.large ?? card.imageUrl
            const value = typed[card.id] ?? String(startOf(card))
            const quantity = quantityOf(card)
            const bad = quantity === null || quantity < 1 || quantity > card.quantity
            return (
              <li key={card.id} className="flex items-center gap-3 py-2">
                <QueuedImg
                  url={image}
                  priority="screen"
                  size="thumb"
                  alt=""
                  className={`shrink-0 rounded ${THUMB} ${game.squarePictures ? '' : 'bg-slate-200 dark:bg-slate-800'}`}
                  imageClassName={PICTURE_IMAGE}
                  colors={pictureColors(card.printing)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{card.name}</span>
                  <span className="block truncate text-sm text-muted">
                    {copyText({ ...card, finish: finishLabel(card.finish) })}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-sm">
                  <label>
                    <span className="sr-only">How many of {card.name} to move</span>
                    <input
                      inputMode="numeric"
                      className={`${CONTROL_CLASS} w-16! text-right aria-invalid:border-red-600 aria-invalid:ring-2 aria-invalid:ring-red-500`}
                      value={value}
                      disabled={moving}
                      aria-invalid={bad}
                      aria-describedby={statusId}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        setTyped((t) => ({ ...t, [card.id]: e.target.value.replace(/[^\d]/g, '').slice(0, 4) }))
                        setRefused(null)
                      }}
                    />
                  </label>
                  <span className="whitespace-nowrap text-muted">of {card.quantity}</span>
                </span>
              </li>
            )
          })}
        </ul>
        <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <p
            id={statusId}
            role="status"
            className={`text-sm ${
              refused ? 'font-semibold text-red-700 dark:text-red-300' : plan.ok ? '' : 'font-medium text-amber-800 dark:text-amber-300'
            }`}
          >
            {moving && plan.ok
              ? `Moving ${transferText(plan.cards, from, to)}…`
              : refused
                ? `Not moved: ${refused}`
                : plan.ok
                  ? `Moves ${transferText(plan.cards, from, to)}.`
                  : plan.problem}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              className="cursor-pointer rounded-md border border-slate-400 px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-500"
              disabled={moving}
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!plan.ok || moving}
              className="cursor-pointer rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {moving ? 'Moving…' : 'Transfer'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
