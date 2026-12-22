/** The cards in a deck, as Trade shows them. */
import { codeAndNumber, setCode } from './codes.ts'
import { game } from '../games/current.ts'
import { finishLabel } from './cards.ts'
import { cardDataFrom } from './data/load.ts'
import type { CardData } from './data/load.ts'
import { compareNumbers, findById } from './data/lookup.ts'
import { namesOf } from './data/kinds.ts'
import { normalize } from './data/rank.ts'
import type { SetMap } from './data/sets.ts'
import type { Printing } from './data/types.ts'
import type { DeckRow } from './sheets/transport.ts'
import { filterTerms, printingMatches } from './suggestions.ts'
import type { Suggestion } from './suggestions.ts'

/** A deck row, with its printing when the loaded card data has it. */
export interface OwnedCard extends DeckRow {
  /** Stays the same across reloads: the Key, plus the row number for a second row with that Key. */
  id: string
  printing: Printing | null
}

/** By name, then set and collector number, then the row's order. */
function compareOwned(a: OwnedCard, b: OwnedCard): number {
  return (
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
    a.set.localeCompare(b.set) ||
    compareNumbers(a.collectorNumber, b.collectorNumber) ||
    a.row - b.row
  )
}

export function ownedCards(rows: DeckRow[], data: CardData | null): OwnedCard[] {
  const seen = new Set<string>()
  return rows
    .map((row) => {
      const id = seen.has(row.key) ? `${row.key}@${row.row}` : row.key
      seen.add(row.key)
      const printing =
        (data && findById(data.bySetNumber, row.set, row.collectorNumber, row.cardId)) || null
      return { ...row, id, printing }
    })
    .sort(compareOwned)
}

/** Card data holding only the printings in the deck, so search only offers those. */
export function ownedCardData(data: CardData, cards: OwnedCard[]): CardData {
  const printings = new Map<string, Printing>()
  for (const card of cards) if (card.printing) printings.set(card.printing.id, card.printing)
  return cardDataFrom([...printings.values()], data.sets.values(), data.sourceUpdatedAt)
}

/** Where a card's link to Search goes. */
export interface CardSearch {
  /** The words typed in the search box. */
  query: string
  /** The suggestion to open straight away, as if Enter were pressed. Null: just the words. */
  pick: string | null
}

/** Words for the search box, with the number held in front when it's more than one, as "2 NCC 205". */
const withQuantity = (card: OwnedCard, words: string) => (card.quantity > 1 ? `${card.quantity} ${words}` : words)

/**
 * How to search for a card: its own printing, by set and number ("SLD 2587"), opened at once, so
 * Search shows that version, active in its side panel, and not whichever one it would offer first
 * for the name. A row the card data lacks, or a set or number the search box can't read, is
 * searched by name, which Search lists but doesn't open.
 */
export function searchFor(card: OwnedCard): CardSearch {
  const { printing } = card
  if (printing) {
    const query = `${printing.set.toUpperCase()} ${printing.num}`
    const parsed = game.parseSetNumber(query)
    if (parsed && parsed.set.toLowerCase() === printing.set && parsed.num === printing.num) {
      return { query: withQuantity(card, query), pick: `id|${printing.id}` }
    }
  }
  // The name Search lists it under: a token's first face, otherwise its full name.
  return { query: withQuantity(card, (printing && namesOf(printing)[0]) || card.name), pick: null }
}

/** What an accepted search narrows the list to. */
export interface Scope {
  /** The suggestion's key, to find it again. */
  key: string
  label: string
  printingIds: ReadonlySet<string>
}

export function scopeOf(suggestion: Suggestion): Scope {
  if (suggestion.type === 'lookup') {
    const p = suggestion.printing
    return {
      key: suggestion.key,
      label: `${p.name} (${codeAndNumber(p.set, p.num)})`,
      printingIds: new Set([p.id]),
    }
  }
  const label =
    suggestion.type === 'name' && suggestion.set && setCode(suggestion.set)
      ? `${suggestion.entry.name} (${setCode(suggestion.set)})`
      : suggestion.entry.name
  return { key: suggestion.key, label, printingIds: new Set(suggestion.entry.printings.map((p) => p.id)) }
}

/**
 * Every word must match the start of a word in the name, flavor name or type line ("human", "legendary",
 * "token"), the printing (as in the printing grid), the row's finish, condition or language, or a
 * detail the row holds, such as a comic's writer.
 */
export function filterOwned(cards: OwnedCard[], filter: string, sets: SetMap | null): OwnedCard[] {
  const terms = filterTerms(filter)
  if (!terms.length) return cards
  return cards.filter((card) => {
    // The flavor name too: Snap is printed as "Kushala Daora's Fury" in one Secret Lair.
    const name = ` ${normalize(card.name)} ${normalize(card.printing?.flavorName ?? '')}`
    // The sheet's Kind column too, for a row the card data lacks.
    const types = ` ${normalize(card.printing?.type ?? '')} ${normalize(card.kind)}`
    const setName = ` ${normalize(card.setName)}`
    // The details the row holds, such as a comic's writers, artists and characters. Not the story or notes.
    const credits = ` ${normalize(
      Object.entries(card.extras ?? {})
        .filter(([column]) => column !== 'Synopsis' && column !== 'Notes')
        .map(([, value]) => value)
        .join(' '),
    )}`
    const finish = finishLabel(card.finish).toLowerCase()
    return terms.every((term) => {
      const word = normalize(term)
      if (word && (name.includes(` ${word}`) || types.includes(` ${word}`) || credits.includes(` ${word}`))) return true
      if (finish.startsWith(term) || card.condition.toLowerCase() === term || card.language.toLowerCase() === term) {
        return true
      }
      if (card.printing && sets) return printingMatches(card.printing, term, sets)
      // Without card data: the row's own set and number.
      return (
        card.set.toLowerCase().startsWith(term) ||
        card.collectorNumber.toLowerCase().startsWith(term) ||
        (!!word && setName.includes(` ${word}`))
      )
    })
  })
}

export function cardCount(cards: OwnedCard[]): number {
  return cards.reduce((n, c) => n + c.quantity, 0)
}

/** "4× Lightning Bolt (M10 #146, Foil, LP, ja)", for labels and messages. */
export function describeOwned(card: OwnedCard): string {
  const details = [
    `${card.set.toUpperCase()} #${card.collectorNumber}`,
    finishLabel(card.finish),
    card.condition,
    card.language,
  ]
  return `${card.quantity}× ${card.name} (${details.join(', ')})`
}

/** A moment's date and time in the browser's time zone, e.g. "12/5/2026, 2:30 PM". */
export function instantText(ms: number | null): string {
  if (ms === null) return ''
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
}
