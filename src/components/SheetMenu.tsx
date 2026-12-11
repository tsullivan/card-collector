import { useEffect, useState } from 'react'
import type { Connection } from '../hooks/useConnection.ts'
import type { SheetRef } from '../hooks/useSheets.ts'
import { MENU_ITEM } from './controlClass.ts'
import { Popover } from './Popover.tsx'
import { usePopoverClose } from './popoverClose.ts'

/** A small spreadsheet icon. */
function SheetIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M3 15h18M9 4v16" />
    </svg>
  )
}

/** The menu's content: the current sheet and account, then everything you can change. */
function SheetMenuPanel({
  connection,
  sheet,
  onCreate,
  onDone,
}: {
  connection: Connection
  sheet: SheetRef
  onCreate: () => void
  onDone: () => void
}) {
  const close = usePopoverClose()
  const others = connection.recent.filter((s) => s.id !== sheet.id)
  /** Closes the menu, then does the thing. Typing goes to the search box, not back here. */
  const choose = (action: () => unknown) => () => {
    close({ restoreFocus: false })
    onDone()
    action()
  }
  return (
    <>
      <p className="text-muted">Saving to</p>
      <p className="mb-1 break-words text-base font-semibold">{sheet.name}</p>
      <p className="mb-2 truncate text-muted" title={connection.auth.email ?? undefined}>
        {connection.auth.email ?? 'Google account'}
      </p>
      {others.length > 0 && (
        <div role="group" aria-label="Switch to" className="mb-2 border-t border-slate-200 pt-2 dark:border-slate-700">
          <p className="px-2 text-muted">Switch to</p>
          {others.map((s) => (
            <button key={s.id} type="button" className={`${MENU_ITEM} break-words`} onClick={choose(() => connection.choose(s))}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="border-t border-slate-200 pt-2 dark:border-slate-700">
        <button type="button" className={MENU_ITEM} onClick={choose(() => connection.pickFromDrive().finally(onDone))}>
          Choose from Google Drive…
        </button>
        <button
          type="button"
          className={MENU_ITEM}
          onClick={() => {
            // The new-sheet dialog takes focus itself, and gives it back when it closes.
            close({ restoreFocus: false })
            onCreate()
          }}
        >
          Create a new sheet…
        </button>
        <button type="button" className={MENU_ITEM} onClick={choose(connection.switchAccount)}>
          Switch Google account…
        </button>
        <button type="button" className={MENU_ITEM} onClick={choose(connection.signOut)}>
          Sign out
        </button>
      </div>
    </>
  )
}

/**
 * One icon button for everything about the sheet and the account: which sheet cards go to,
 * another sheet, another account, signing out. Used rarely, so it stays out of the way.
 */
export function SheetMenu({
  connection,
  sheet,
  onCreate,
  onDone,
}: {
  connection: Connection
  sheet: SheetRef
  onCreate: () => void
  /** Sends typing back where it belongs, so letters don't land on this menu. */
  onDone: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      buttonLabel={`Sheet and account. Saving to ${sheet.name}`}
      title={sheet.name}
      disabled={connection.busy}
      button={<SheetIcon />}
      panelLabel="Sheet and account"
      panelClassName="w-80"
      closeOnBlur
    >
      <SheetMenuPanel connection={connection} sheet={sheet} onCreate={onCreate} onDone={onDone} />
    </Popover>
  )
}

const WARN_MS = 5 * 60_000

/** Shown only when the sign-in is about to end or has ended: a warning and Reconnect. */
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
  if (!ended && !soon) return null
  return (
    <span className="flex items-center gap-2 text-sm">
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
    </span>
  )
}
