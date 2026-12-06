import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AuthState } from '../lib/google/auth.ts'
import type { GoogleSession } from '../lib/google/session.ts'
import type { SheetQueue } from '../lib/sheets/queue.ts'
import { useSheets } from './useSheets.ts'
import type { SheetRef } from './useSheets.ts'

/** Sign-in and the chosen spreadsheet, for the screens and the header. */
export interface Connection {
  auth: AuthState
  current: SheetRef | null
  /** Sheets used lately by the signed-in account. */
  recent: SheetRef[]
  /** Picking or creating a sheet is under way. */
  busy: boolean
  error: string | null
  clearError: () => void
  /** Call from a click. */
  signIn: () => void
  switchAccount: () => void
  signOut: () => void
  choose: (sheet: SheetRef) => void
  pickFromDrive: () => Promise<void>
  createSheet: (name: string) => Promise<void>
}

export function useConnection(queue: SheetQueue, session: GoogleSession): Connection {
  const { auth: google, picker, api } = session
  const auth = useSyncExternalStore(google.subscribe, google.getSnapshot)
  const sheets = useSheets()
  const { current, setAccount, clearCurrent } = sheets
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Loaded ahead of the click, because a sign-in window opened later can be blocked.
  useEffect(() => {
    void google.preload().catch(() => {})
    void picker.preload().catch(() => {})
  }, [google, picker])

  // After "Switch Google account", the sheet is chosen again: it may be someone else's.
  const switches = useRef(auth.switches)
  useEffect(() => {
    if (auth.switches === switches.current) return
    switches.current = auth.switches
    clearCurrent()
  }, [auth.switches, clearCurrent])

  // A sheet chosen by one account isn't kept for another, e.g. after a reload.
  const email = auth.email
  useEffect(() => {
    if (!email || !current) return
    if (!current.account) setAccount(current.id, email)
    else if (current.account !== email) clearCurrent()
  }, [email, current, setAccount, clearCurrent])

  const currentId = current?.id ?? null
  useEffect(() => queue.setSheet(currentId), [queue, currentId])

  const signedIn = auth.status === 'signed_in'
  useEffect(() => {
    if (!signedIn) return
    queue.resume()
    if (currentId) void queue.syncDecks()
  }, [queue, signedIn, currentId])

  const reconnectFirst = 'Your Google sign-in ended. Choose Reconnect, then try again.'

  const choose = (sheet: SheetRef) => {
    setError(null)
    sheets.choose({ ...sheet, account: sheet.account ?? email ?? undefined })
  }

  const attempt = async (work: (token: string) => Promise<SheetRef | null>) => {
    const token = google.getToken()
    if (!token) {
      setError(reconnectFirst)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const sheet = await work(token)
      if (sheet) {
        choose(sheet)
        // Choosing a sheet again can give back access that was missing.
        queue.resume()
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return {
    auth,
    current,
    // Until the email is known, which may be right after a switch, only sheets of no known account.
    recent: sheets.recent.filter((s) => !s.account || s.account === email),
    busy,
    error,
    clearError: () => setError(null),
    signIn: () => google.signIn(),
    switchAccount: () => {
      setError(null)
      google.signIn({ switchAccount: true })
    },
    signOut: () => {
      google.signOut()
      clearCurrent()
      setError(null)
    },
    choose,
    pickFromDrive: () => attempt((token) => picker.pick(token)),
    createSheet: (name) => attempt(() => api.createSpreadsheet(name)),
  }
}
