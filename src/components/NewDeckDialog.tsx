import { useId, useRef, useState } from 'react'
import { validateDeckName } from '../lib/decks.ts'
import { CONTROL_CLASS } from './controlClass.ts'
import { Modal } from './Modal.tsx'

interface Props {
  decks: string[]
  onCreate: (name: string) => void
  onClose: () => void
}

/** Names a new deck. Its sheet tab is made when its first card is saved. */
export function NewDeckDialog({ decks, onCreate, onClose }: Props) {
  const [name, setName] = useState('')
  const [tried, setTried] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const inputId = useId()
  const errorId = useId()

  const error = validateDeckName(name, decks)
  // An empty name only counts as a mistake once you try to create it.
  const shown = tried || name.trim() ? error : null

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
          setTried(true)
          if (error) return
          onCreate(name)
          dialogRef.current?.close()
        }}
      >
        <h2 id={titleId} className="text-lg font-bold">
          New deck
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Cards go to a sheet tab with this name. The tab is made when the first card is saved.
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
          // Password managers otherwise offer to fill it.
          data-1p-ignore
          data-lpignore="true"
          spellCheck={false}
          aria-invalid={!!shown}
          aria-describedby={shown ? errorId : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        <p
          id={errorId}
          role="alert"
          className={shown ? 'mt-1 text-sm font-medium text-red-600 dark:text-red-400' : 'sr-only'}
        >
          {shown}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-slate-300 px-4 py-2 dark:border-slate-700"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="cursor-pointer rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white"
          >
            Create
          </button>
        </div>
      </form>
    </Modal>
  )
}
