import { useEffect, useState, useSyncExternalStore } from 'react'
import type { AuthState } from '../lib/google/auth.ts'
import type { GoogleSession } from '../lib/google/session.ts'
import type { SheetQueue } from '../lib/sheets/queue.ts'
import { useSheets } from './useSheets.ts'
import type { SheetRef } from './useSheets.ts'

/** Sign-in and the chosen spreadsheet, for the screens and the header. */
export interface Connection {
  auth: AuthState
  current: SheetRef | null
  recent: SheetRef[]
  /** Picking or creating a sheet is under way. */
  busy: boolean
  error: string | null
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Loaded ahead of the click, because a sign-in window opened later can be blocked.
  useEffect(() => {
    void google.preload().catch(() => {})
    void picker.preload().catch(() => {})
  }, [google, picker])

  const currentId = sheets.current?.id ?? null
  useEffect(() => queue.setSheet(currentId), [queue, currentId])

  const signedIn = auth.status === 'signed_in'
  useEffect(() => {
    if (!signedIn) return
    queue.resume()
    if (currentId) void queue.syncDecks()
  }, [queue, signedIn, currentId])

  const reconnectFirst = 'Your Google sign-in ended. Choose Reconnect, then try again.'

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
      if (sheet) sheets.choose(sheet)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return {
    auth,
    current: sheets.current,
    recent: sheets.recent,
    busy,
    error,
    signIn: () => google.signIn(),
    switchAccount: () => google.signIn({ switchAccount: true }),
    signOut: () => {
      google.signOut()
      sheets.clearCurrent()
    },
    choose: sheets.choose,
    pickFromDrive: () => attempt((token) => picker.pick(token)),
    createSheet: (name) => attempt(() => api.createSpreadsheet(name)),
  }
}
