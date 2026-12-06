import { useEffect, useState } from 'react'
import type { Connection } from '../hooks/useConnection.ts'
import type { SheetRef } from '../hooks/useSheets.ts'
import { CONTROL_CLASS } from './controlClass.ts'

/** Option values that can't be sheet ids. */
const PICK = '\u0000pick'
const CREATE = '\u0000create'
const SWITCH = '\u0000switch'
const SIGN_OUT = '\u0000signout'

/** The spreadsheet new cards go to, and choosing another. */
export function SheetPicker({
  connection,
  sheet,
  onCreate,
  onDone,
}: {
  connection: Connection
  sheet: SheetRef
  onCreate: () => void
  /** Sends typing back where it belongs, so letters don't choose from this menu. */
  onDone: () => void
}) {
  const sheets = [sheet, ...connection.recent.filter((s) => s.id !== sheet.id)]
  return (
    <label className="flex items-center gap-1.5 text-sm">
      <span>Sheet</span>
      <select
        className={`${CONTROL_CLASS} w-auto max-w-64`}
        // The actions never become the value, so the current sheet stays shown.
        value={sheet.id}
        disabled={connection.busy}
        onChange={(e) => {
          const value = e.target.value
          // The new-sheet dialog takes focus itself, and gives it back when it closes.
          if (value === CREATE) return onCreate()
          onDone()
          if (value === PICK) void connection.pickFromDrive().finally(onDone)
          else if (value === SWITCH) connection.switchAccount()
          else if (value === SIGN_OUT) connection.signOut()
          else {
            const chosen = sheets.find((s) => s.id === value)
            if (chosen) connection.choose(chosen)
          }
        }}
      >
        <optgroup label="Sheets">
          {sheets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="Actions">
          <option value={PICK}>Choose from Google Drive…</option>
          <option value={CREATE}>Create a new sheet…</option>
          <option value={SWITCH}>Switch Google account…</option>
          <option value={SIGN_OUT}>Sign out</option>
        </optgroup>
      </select>
    </label>
  )
}

const WARN_MS = 5 * 60_000

/** Who is signed in, and a Reconnect button when the sign-in is about to end or has ended. */
export function AccountStatus({ connection }: { connection: Connection }) {
  const { auth } = connection
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  const left = auth.expiresAt === null ? null : auth.expiresAt - now
  const ended = auth.status !== 'signed_in' || (left !== null && left <= 0)
  const soon = !ended && left !== null && left < WARN_MS
  return (
    <span className="flex items-center gap-2 text-sm">
      <span className="max-w-56 truncate text-muted" title={auth.email ?? undefined}>
        {auth.email ?? 'Google account'}
      </span>
      {(ended || soon) && (
        <>
          <span className="font-semibold text-red-600 dark:text-red-400">
            {ended ? 'Signed out' : `Sign-in ends in ${Math.max(1, Math.ceil(left! / 60_000))} min`}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded border border-slate-400 px-2 py-0.5 dark:border-slate-500"
            onClick={connection.signIn}
          >
            Reconnect
          </button>
        </>
      )}
    </span>
  )
}
