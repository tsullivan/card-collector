import { useEffect, useRef } from 'react'
import { MAX_DESCRIPTION } from '../hooks/useDeckDescription.ts'
import type { DeckDescription } from '../hooks/useDeckDescription.ts'
import { CONTROL_CLASS } from './controlClass.ts'

const BUTTON =
  'cursor-pointer rounded-md border border-slate-400 px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-500'
const ALERT = 'mt-1 rounded-md bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100'

/** Shows a deck's description, and edits it. It's read each time this appears. */
export function DescriptionEditor({ description }: { description: DeckDescription }) {
  const { state, draft, setDraft, saving, saveError, load, save } = description
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  // Where focus goes once it's there. Reopening with unsaved text doesn't move it.
  const focusNext = useRef<'box' | 'button' | null>(null)

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const box = boxRef.current
    if (focusNext.current === 'box' && box) {
      box.focus()
      box.setSelectionRange(box.value.length, box.value.length)
      focusNext.current = null
    } else if (focusNext.current === 'button' && editRef.current) {
      editRef.current.focus()
      focusNext.current = null
    }
  })

  const submit = () => {
    focusNext.current = 'button'
    void save()
  }

  if (draft !== null) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          ref={boxRef}
          aria-label="Description"
          className={`${CONTROL_CLASS} mt-1`}
          rows={4}
          maxLength={MAX_DESCRIPTION}
          readOnly={saving}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
            e.preventDefault()
            submit()
          }}
        />
        {saveError && (
          <p role="alert" className={ALERT}>
            Not saved. {saveError}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={saving}
            onClick={() => {
              focusNext.current = 'button'
              setDraft(null)
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="cursor-pointer rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    )
  }

  if (state.status === 'idle' || state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted">
        Reading description…
      </p>
    )
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className={ALERT}>
        Couldn’t read the description. {state.message}
        <button type="button" className={`${BUTTON} mt-2 block`} onClick={() => void load()}>
          Try again
        </button>
      </div>
    )
  }
  return (
    <div className="flex items-start justify-between gap-3">
      {state.text ? (
        <p className="min-w-0 break-words whitespace-pre-line">{state.text}</p>
      ) : (
        <p className="text-sm text-muted">No description yet.</p>
      )}
      <button
        ref={editRef}
        type="button"
        aria-label={state.text ? 'Edit description' : 'Add description'}
        className={BUTTON}
        onClick={() => {
          focusNext.current = 'box'
          setDraft(state.text)
        }}
      >
        {state.text ? 'Edit' : 'Add'}
      </button>
    </div>
  )
}
