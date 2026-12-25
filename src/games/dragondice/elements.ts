/**
 * The elements, and the colors that dice and rules show them in. A species' two elements say which
 * spells it casts and which terrains suit it.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
export const ELEMENTS: Record<string, { label: string; color: string }> = {
  air: { label: 'Air', color: '#2563eb' },
  water: { label: 'Water', color: '#16a34a' },
  earth: { label: 'Earth', color: '#facc15' },
  fire: { label: 'Fire', color: '#dc2626' },
  death: { label: 'Death', color: '#0a0a0a' },
  ivory: { label: 'Ivory', color: '#ede1bd' },
  white: { label: 'White', color: '#ffffff' },
}
