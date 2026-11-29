/** The same card's versions within one set, such as regular and borderless. */
import { detailsText, isRegular, variantBadges } from './cards.ts'
import type { CardData } from './data/load.ts'
import { compareNumbers } from './data/lookup.ts'
import type { SetMap } from './data/sets.ts'
import type { Printing } from './data/types.ts'
import { languageText } from './entryText.ts'
import { entryFor } from './suggestions.ts'

/** In collector number order, including `printing` itself. */
export function sameSetVersions(data: CardData, printing: Printing): Printing[] {
  const group = entryFor(data, printing)?.printings ?? [printing]
  return group
    .filter(
      (p) =>
        p.set === printing.set &&
        // Token groups go by face name, so they can hold different tokens.
        (printing.kind === 'card' || p.name === printing.name),
    )
    .sort((a, b) => compareNumbers(a.num, b.num))
}

export function versionLabel(printing: Printing, sets: SetMap): string {
  const special = [
    ...(isRegular(printing, sets) ? ['Regular'] : []),
    ...variantBadges(printing),
  ].join(', ')
  const parts = [`#${printing.num}${special ? ` ${special}` : ''}`]
  // One set can have different tokens with the same name.
  if (printing.kind === 'token') parts.push(detailsText(printing))
  if (printing.lang !== 'en') parts.push(languageText(printing.lang))
  return parts.filter(Boolean).join(' · ')
}
