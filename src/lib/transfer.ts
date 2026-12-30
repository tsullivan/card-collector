/**
 * Moving cards between decks: checking what the dialog asks for, before anything is sent.
 * The Sheets API writes the moves (see `transferRequests.ts`).
 */
import { sameDeck } from './decks.ts'
import type { OwnedCard } from './owned.ts'
import { cardsText, words } from './words.ts'

export interface TransferMove {
  from: string
  to: string
  /** The row's Key column. */
  key: string
  quantity: number
  /** The source row's number and First Added, as rows can share a Key. Moves saved before that lack them. */
  row?: number
  added?: number | null
  /** How many the source row had when the move was planned. Fewer by the time it's written, and it's refused. */
  seen: number
}

export const MAX_MOVES = 200
export const MAX_PER_MOVE = 999

export interface TransferLine {
  card: OwnedCard
  /** Null while the box is empty or not a number. */
  quantity: number | null
}

export type TransferPlan =
  | { ok: true; moves: TransferMove[]; cards: number }
  | { ok: false; problem: string }

/** The moves for a transfer, or the first thing that stops it. */
export function planTransfer(from: string, to: string, lines: TransferLine[]): TransferPlan {
  if (!lines.length) return { ok: false, problem: `Select the ${words().cards} to move.` }
  if (lines.length > MAX_MOVES) return { ok: false, problem: `Move at most ${MAX_MOVES} rows at a time.` }
  if (!to.trim()) return { ok: false, problem: `Choose the ${words().deck} to move them to.` }
  if (sameDeck(from, to)) return { ok: false, problem: `They’re already in ${from}. Choose another ${words().deck}.` }
  const moves: TransferMove[] = []
  let cards = 0
  for (const { card, quantity } of lines) {
    if (quantity === null || !Number.isInteger(quantity) || quantity < 1) {
      return { ok: false, problem: `Enter how many of ${card.name} to move.` }
    }
    if (quantity > card.quantity) {
      return { ok: false, problem: `${from} has only ${card.quantity} of ${card.name}.` }
    }
    if (quantity > MAX_PER_MOVE) {
      return { ok: false, problem: `Move at most ${MAX_PER_MOVE} of one ${words().card} at a time.` }
    }
    moves.push({ from, to, key: card.key, quantity, row: card.row, added: card.firstAdded, seen: card.quantity })
    cards += quantity
  }
  return { ok: true, moves, cards }
}

/** "7 cards from Box to Hit List". */
export function transferText(cards: number, from: string, to: string): string {
  return `${cardsText(cards)} from ${from} to ${to}`
}
