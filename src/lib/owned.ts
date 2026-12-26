/** The cards in a deck, as Trade shows them. */
import { game } from '../games/current.ts'
import { bandText } from './bands.ts'
import { finishLabel } from './cards.ts'
import { rowPlace, setCode } from './codes.ts'
import type { CardData } from './data/load.ts'
import { compareNames, compareNumbers, findById } from './data/lookup.ts'
import { namesOf } from './data/kinds.ts'
import { normalize } from './data/rank.ts'
import { preferredSetFor } from './data/sets.ts'
import type { SetMap } from './data/sets.ts'
import type { Printing } from './data/types.ts'
import { parseQuantity, withQuantity } from './parseQuery.ts'
import type { DeckRow } from './sheets/transport.ts'
import { filterTerms, printingMatches } from './suggestions.ts'

/** A deck row, with its printing when the loaded card data has it. */
export interface OwnedCard extends DeckRow {
  /** Stays the same across reloads: the Key, plus the row number for a second row with that Key. */
  id: string
  printing: Printing | null
}

/** By name, then set and collector number, then the row's order. */
function compareOwned(a: OwnedCard, b: OwnedCard): number {
  return (
    compareNames(a.name, b.name) ||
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

/** Where a card's link to Search goes. */
export interface CardSearch {
  /** The words typed in the search box. */
  query: string
  /** The suggestion to open straight away, as if Enter were pressed. Null: just the words. */
  pick: string | null
}

/** What a search needs to know of a card. */
export type SearchableCard = Pick<OwnedCard, 'printing' | 'name' | 'quantity'>

/** Words for the search box, with the number held in front when it's more than one, as "2 NCC 205". */
const withCopies = (card: SearchableCard, words: string) => (card.quantity > 1 ? withQuantity(card.quantity, words) : words)

/**
 * How to search for a card: its own printing, by set and number ("SLD 2587"), opened at once, so
 * Search shows that version, active in its side panel, and not whichever one it would offer first
 * for the name. A row the card data lacks, or a set or number the search box can't read, is
 * searched by name, which Search lists but doesn't open.
 */
export function searchFor(card: SearchableCard): CardSearch {
  const { printing } = card
  if (printing) {
    const query = `${printing.set.toUpperCase()} ${printing.num}`
    const parsed = game.parseSetNumber(query)
    if (parsed && parsed.set.toLowerCase() === printing.set && parsed.num === printing.num) {
      return { query: withCopies(card, query), pick: `id|${printing.id}` }
    }
  }
  // The name Search lists it under: a token's first face, otherwise its full name.
  return { query: withCopies(card, (printing && namesOf(printing)[0]) || card.name), pick: null }
}

/**
 * How to search for the set a card is in: the set's code, or its name where codes mean nothing to
 * read (a comic's series), with the set's grid opened at once. A token goes to its parent set, whose
 * grid holds it. Null when the card data lacks its set.
 */
export function searchForSet(printing: Printing, sets: SetMap): CardSearch | null {
  const code = preferredSetFor(printing, sets)
  const words = setCode(code) || sets.get(code)?.name
  if (!words) return null
  // A name such as "52 (2006)" would be read as a quantity and a name, so it gets a quantity of one.
  return { query: parseQuantity(words).qty === null ? words : withQuantity(1, words), pick: `set|${code}` }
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

/** A card and which one it is, as in "Lightning Bolt (M10 #146, Foil, LP, ja)". */
function cardAndDetails(card: OwnedCard): string {
  const details = [
    rowPlace(card.set, card.collectorNumber, card.setName),
    ...(game.conditionOnly ? [bandText(card.printing?.colors), card.condition] : [finishLabel(card.finish), card.condition, card.language]),
  ].filter(Boolean)
  return `${card.name} (${details.join(', ')})`
}

/** "4× Lightning Bolt (M10 #146, Foil, LP, ja)", for labels and messages. */
export function describeOwned(card: OwnedCard): string {
  return `${card.quantity}× ${cardAndDetails(card)}`
}

/** One copy shown by itself, numbered from 0 and told apart from any others. */
export function describeCopy(card: OwnedCard, copy: number): string {
  const which = card.quantity > 1 ? `, copy ${copy + 1} of ${card.quantity}` : ''
  return `${cardAndDetails(card)}${which}`
}

/** An id for each copy of a row. The first has the row's own, so a link to the card finds it. */
export const copyIds = (card: OwnedCard): string[] =>
  Array.from({ length: card.quantity }, (_, copy) => (copy ? `${card.id}#${copy + 1}` : card.id))

/** One tile of a deck's grid: a row, or a single copy of its card. */
export interface DeckTile {
  id: string
  card: OwnedCard
  /** Which copy, from 0, or null for the whole row. */
  copy: number | null
}

/** A tile for each row, or for each copy when they're shown apart. */
export function deckTiles(cards: OwnedCard[], apart: boolean): DeckTile[] {
  if (!apart) return cards.map((card) => ({ id: card.id, card, copy: null }))
  return cards.flatMap((card) => copyIds(card).map((id, copy) => ({ id, card, copy })))
}

/** A moment's date and time in the browser's time zone, e.g. "12/5/2026, 2:30 PM". */
export function instantText(ms: number | null): string {
  if (ms === null) return ''
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
}
