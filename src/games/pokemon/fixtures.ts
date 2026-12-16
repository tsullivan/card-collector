/** Small Pokémon fixtures. Tests never contact TCGCSV. */
import type { Printing } from '../../lib/data/types.ts'
import { transform } from './transform.ts'
import type { RawGroup, RawPrice, RawProduct } from './transform.ts'

export const rawGroup = (overrides: Partial<RawGroup> = {}): RawGroup => ({
  groupId: 23237,
  name: 'SV: Scarlet & Violet 151',
  abbreviation: 'MEW',
  publishedOn: '2023-09-22T00:00:00',
  ...overrides,
})

/** A card as TCGplayer lists it. `data` is its extendedData, by name. */
export function rawProduct(
  productId = 502548,
  name = 'Squirtle - 007/165',
  data: Record<string, string> = { Number: '007/165', Rarity: 'Common', 'Card Type': 'Water', HP: '60', Stage: 'Basic' },
  overrides: Partial<RawProduct> = {},
): RawProduct {
  return {
    productId,
    name,
    url: `https://www.tcgplayer.com/product/${productId}`,
    imageUrl: `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg`,
    imageCount: 1,
    extendedData: Object.entries(data).map(([name, value]) => ({ name, value })),
    ...overrides,
  }
}

export const rawPrice = (productId = 502548, subTypeName = 'Normal', marketPrice: number | null = 0.26): RawPrice => ({
  productId,
  subTypeName,
  marketPrice,
  midPrice: 0.3,
})

/** The printing for a sample card in the sample set. */
export function printing(
  productId: number,
  name: string,
  data: Record<string, string>,
  finishes: string[] = ['Normal'],
): Printing {
  const product = rawProduct(productId, `${name} - ${data.Number}`, data)
  const prices = finishes.map((finish) => rawPrice(productId, finish))
  return transform(product, prices, { code: 'mew', group: rawGroup() })!
}
