/** What the card data says about a printing, as label and value rows, for a modal or the side panel. */
import { game } from '../games/current.ts'
import { finishesOf, finishLabel, priceFor } from './cards.ts'
import type { Printing } from './data/types.ts'
import { languageText } from './entryText.ts'
import { words } from './words.ts'

export interface PrintingFacts {
  /** About the printing itself: its language and the game's own rows, such as the border. */
  printing: [string, string | number][]
  /** About the card data: its release date, prices and rank. */
  source: [string, string | number][]
}

export function printingFacts(printing: Printing): PrintingFacts {
  const prices = finishesOf(printing)
    .map((f) => {
      const price = priceFor(printing, f)
      return `${finishLabel(f)} ${price ? `$${price}` : '—'}`
    })
    .join(' · ')
  const source: PrintingFacts['source'] = game.noReleaseDates ? [] : [['Released', printing.released]]
  if (!game.noPrices) source.push([`Prices in ${words().data}`, prices])
  if (printing.rank !== undefined) source.push([game.text.rankLabel, printing.rank])
  return {
    printing: [
      ...(game.conditionOnly ? [] : [['Printed language', languageText(printing.lang)] as [string, string]]),
      ...(printing.facts ?? []),
    ],
    source,
  }
}
