import { useState } from 'react'
import { readPref, writePref } from '../lib/prefs.ts'

export interface SheetRef {
  id: string
  name: string
}

const RECENT_LIMIT = 8

function savedRecent(): SheetRef[] {
  try {
    const list: unknown = JSON.parse(readPref('sheets') ?? '[]')
    if (!Array.isArray(list)) return []
    return list.filter(
      (s): s is SheetRef =>
        !!s && typeof s.id === 'string' && s.id !== '' && typeof s.name === 'string',
    )
  } catch {
    return []
  }
}

/** The sheet new cards go to, and the sheets used lately. Both are remembered between visits. */
export function useSheets() {
  const [recent, setRecent] = useState(savedRecent)
  const [currentId, setCurrentId] = useState(() => readPref('sheet'))
  const current = recent.find((s) => s.id === currentId) ?? null

  const choose = (sheet: SheetRef) => {
    const next = [sheet, ...recent.filter((s) => s.id !== sheet.id)].slice(0, RECENT_LIMIT)
    setRecent(next)
    setCurrentId(sheet.id)
    writePref('sheets', JSON.stringify(next))
    writePref('sheet', sheet.id)
  }

  /** Back to the start screen, e.g. after signing out of the account that picked it. */
  const clearCurrent = () => {
    setCurrentId(null)
    writePref('sheet', null)
  }

  return { current, recent, choose, clearCurrent }
}
