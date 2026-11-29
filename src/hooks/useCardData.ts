import { useEffect, useState } from 'react'
import { loadCardData, loadStatus } from '../lib/data/load.ts'
import type { CardData } from '../lib/data/load.ts'

export interface CardDataState {
  data: CardData | null
  error: string | null
  checkedAt: string | null
}

// Fetched once per page load and kept in memory.
let dataPromise: Promise<CardData> | null = null

export function useCardData(): CardDataState {
  const [state, setState] = useState<CardDataState>({ data: null, error: null, checkedAt: null })
  useEffect(() => {
    let live = true
    dataPromise ??= loadCardData()
    dataPromise.then(
      (data) => live && setState((s) => ({ ...s, data })),
      (error: Error) => live && setState((s) => ({ ...s, error: error.message })),
    )
    void loadStatus().then(
      (status) => live && setState((s) => ({ ...s, checkedAt: status?.checkedAt ?? null })),
    )
    return () => {
      live = false
    }
  }, [])
  return state
}
