import { useId, useRef, useState } from 'react'
import { game } from '../games/current.ts'
import type { Connection } from '../hooks/useConnection.ts'
import { Logo } from './Logo.tsx'
import { Modal } from './Modal.tsx'
import { CONTROL_CLASS } from './controlClass.ts'
import { words } from '../lib/words.ts'

const PRIMARY =
  'cursor-pointer rounded-md bg-indigo-600 px-5 py-3 text-lg font-semibold text-white disabled:opacity-60'
const SECONDARY =
  'cursor-pointer rounded-md border border-slate-400 px-5 py-3 text-lg disabled:opacity-60 dark:border-slate-500'

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto mt-16 max-w-xl px-4">
      <Logo />
      {children}
    </main>
  )
}

function Problem({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p role="alert" className="mt-3 rounded-md bg-red-100 px-3 py-2 text-red-900 dark:bg-red-950 dark:text-red-100">
      {text}
    </p>
  )
}

/** Google isn't configured, so nothing can be saved. */
export function SetupNeeded() {
  return (
    <Shell>
      <p role="alert" className="mt-4 rounded-md bg-red-100 px-3 py-2 text-red-900 dark:bg-red-950 dark:text-red-100">
        Google isn’t set up. Add <code>VITE_GOOGLE_CLIENT_ID</code>, <code>VITE_GOOGLE_API_KEY</code>{' '}
        and <code>VITE_GOOGLE_APP_ID</code> to <code>.env.local</code>, then restart{' '}
        <code>npm run dev</code>. The README has the steps.
      </p>
    </Shell>
  )
}

export function SignInScreen({ connection, waiting }: { connection: Connection; waiting: number }) {
  const { auth } = connection
  return (
    <Shell>
      <p className="mt-2 text-muted">
        Sign in with Google to save {words().cards} to your collection sheet. The app can only open
        sheets you choose here, or make itself.
      </p>
      {waiting > 0 && (
        <p role="status" className="mt-3 font-semibold">
          {waiting} {waiting === 1 ? 'entry is' : 'entries are'} waiting to be saved. Signing in
          will send {waiting === 1 ? 'it' : 'them'}.
        </p>
      )}
      <Problem text={auth.error} />
      <button
        type="button"
        className={`${PRIMARY} mt-5`}
        disabled={auth.status === 'signing_in'}
        onClick={connection.signIn}
      >
        {auth.status === 'signing_in' ? 'Waiting for Google…' : 'Sign in with Google'}
      </button>
    </Shell>
  )
}

export function ChooseSheetScreen({ connection }: { connection: Connection }) {
  const { auth, recent, busy, error } = connection
  const [creating, setCreating] = useState(false)
  return (
    <Shell>
      <p className="mt-2 text-muted">
        Signed in{auth.email ? <> as <span className="font-semibold">{auth.email}</span></> : ''}.
        Choose the spreadsheet your {words().cards} go to.
      </p>
      <Problem text={error} />
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => void connection.pickFromDrive()}>
          Choose from Google Drive…
        </button>
        <button type="button" className={SECONDARY} disabled={busy} onClick={() => setCreating(true)}>
          Create a new sheet…
        </button>
      </div>
      {recent.length > 0 && (
        <section aria-label="Recent sheets" className="mt-6">
          <h2 className="font-semibold">Used before</h2>
          <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
            {recent.map((sheet) => (
              <li key={sheet.id} className="py-1.5">
                <button
                  type="button"
                  className="cursor-pointer text-left text-lg text-indigo-700 underline-offset-2 hover:underline dark:text-indigo-300"
                  onClick={() => connection.choose(sheet)}
                >
                  {sheet.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="mt-6">
        <button type="button" className="cursor-pointer underline" onClick={connection.switchAccount}>
          Use a different Google account
        </button>
      </p>
      {creating && (
        <NewSheetDialog
          onCreate={(name) => void connection.createSheet(name)}
          onClose={() => setCreating(false)}
        />
      )}
    </Shell>
  )
}

/** Names a new spreadsheet. It's made with the Collection and Log tabs the app uses. */
export function NewSheetDialog({
  onCreate,
  onClose,
}: {
  onCreate: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(game.defaultSheetName)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const inputId = useId()
  const trimmed = name.trim()
  return (
    <Modal
      labelledBy={titleId}
      dialogRef={dialogRef}
      initialFocus={inputRef}
      className="w-[min(28rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <form
        className="p-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!trimmed) return
          onCreate(trimmed)
          dialogRef.current?.close()
        }}
      >
        <h2 id={titleId} className="text-lg font-bold">
          New collection sheet
        </h2>
        <p className="mt-1 text-sm text-muted">
          A new spreadsheet is made in your Google Drive, with a Collection tab and a Log tab.
        </p>
        <label htmlFor={inputId} className="mt-3 block text-sm">
          Name
        </label>
        <input
          id={inputId}
          ref={inputRef}
          className={CONTROL_CLASS}
          value={name}
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          onChange={(e) => setName(e.target.value)}
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-slate-400 px-4 py-2 dark:border-slate-500"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!trimmed}
            className="cursor-pointer rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            Create
          </button>
        </div>
      </form>
    </Modal>
  )
}
