import { useCallback, useState } from 'react'
import { readPref, writePref } from '../lib/prefs.ts'

export interface SheetRef {
  id: string
  name: string
  /** The Google account that chose it. Missing for sheets chosen before this was kept. */
  account?: string
}

const RECENT_LIMIT = 8

function savedRecent(): SheetRef[] {
  try {
    const list: unknown = JSON.parse(readPref('sheets') ?? '[]')
    if (!Array.isArray(list)) return []
    return list.filter(
      (s): s is SheetRef =>
        !!s &&
        typeof s.id === 'string' &&
        s.id !== '' &&
        typeof s.name === 'string' &&
        (s.account === undefined || typeof s.account === 'string'),
    )
  } catch {
    return []
  }
}

const saveRecent = (list: SheetRef[]) => {
  writePref('sheets', JSON.stringify(list))
  return list
}

/** The sheet new cards go to, and the sheets used lately. Both are remembered between visits. */
export function useSheets() {
  const [recent, setRecent] = useState(savedRecent)
  const [currentId, setCurrentId] = useState(() => readPref('sheet'))
  const current = recent.find((s) => s.id === currentId) ?? null

  const choose = useCallback((sheet: SheetRef) => {
    setRecent((list) =>
      saveRecent([sheet, ...list.filter((s) => s.id !== sheet.id)].slice(0, RECENT_LIMIT)),
    )
    setCurrentId(sheet.id)
    writePref('sheet', sheet.id)
  }, [])

  /** Records which account a sheet belongs to. */
  const setAccount = useCallback((id: string, account: string) => {
    setRecent((list) => saveRecent(list.map((s) => (s.id === id ? { ...s, account } : s))))
  }, [])

  /** Back to the start screen, e.g. after signing out of the account that picked it. */
  const clearCurrent = useCallback(() => {
    setCurrentId(null)
    writePref('sheet', null)
  }, [])

  return { current, recent, choose, setAccount, clearCurrent }
}
