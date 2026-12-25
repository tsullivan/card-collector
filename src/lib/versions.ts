/** The same card's versions within one set, such as regular and borderless. */
import { facesText, variantBadges } from './cards.ts'
import type { CardData } from './data/load.ts'
import { kindOf } from './data/kinds.ts'
import { compareNumbers } from './data/lookup.ts'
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
        (!kindOf(printing.kind).byFace || p.name === printing.name),
    )
    .sort((a, b) => compareNumbers(a.num, b.num))
}

export function versionLabel(printing: Printing): string {
  const special = [
    ...(printing.regular ? ['Regular'] : []),
    ...variantBadges(printing),
  ].join(', ')
  const parts = [[printing.num && `#${printing.num}`, special].filter(Boolean).join(' ')]
  // One set can have different tokens with the same name.
  parts.push(facesText(printing))
  if (printing.lang !== 'en') parts.push(languageText(printing.lang))
  return parts.filter(Boolean).join(' · ')
}
