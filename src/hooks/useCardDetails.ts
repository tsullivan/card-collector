import { useEffect, useState } from 'react'
import { game } from '../games/current.ts'

/** What the panel shows of a card's details: the game's columns that have something. */
export type DetailsView =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; rows: [string, string][] }

/** The columns that have text, in the game's order. */
export function detailRows(values: Record<string, string> | undefined): [string, string][] {
  return (game.details?.columns ?? []).flatMap((column) => {
    const value = values?.[column]?.trim()
    return value ? [[column, value] as [string, string]] : []
  })
}

type Loaded = { id: string; view: DetailsView }

/**
 * The details of a card, for a game that has them: the ones its sheet row already holds, or else
 * what the helper says, read once per card. A game without them has none.
 */
export function useCardDetails(cardId: string | null, saved?: Record<string, string>): DetailsView {
  const have = detailRows(saved)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const needs = !!game.details && !!cardId && !have.length
  useEffect(() => {
    if (!needs || !cardId) return
    let live = true
    game.details!.load(cardId).then(
      (values) => live && setLoaded({ id: cardId, view: { status: 'ready', rows: detailRows(values) } }),
      (error: Error) => live && setLoaded({ id: cardId, view: { status: 'failed', message: error.message } }),
    )
    return () => {
      live = false
    }
  }, [needs, cardId])
  if (!game.details || !cardId) return { status: 'none' }
  if (have.length) return { status: 'ready', rows: have }
  return loaded?.id === cardId ? loaded.view : { status: 'loading' }
}
