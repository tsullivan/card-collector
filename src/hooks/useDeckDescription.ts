import { useCallback, useRef, useState } from 'react'
import { REQUEST_TIMEOUT_MS } from '../lib/sheets/queue.ts'
import type { DeckDescriptions, DescriptionReply } from '../lib/sheets/transport.ts'

export const MAX_DESCRIPTION = 1000

export type DescriptionState =
  /** Not read yet. */
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; text: string }
  | { status: 'error'; message: string }

export interface DeckDescription {
  state: DescriptionState
  /** The text being edited, or null when not editing. */
  draft: string | null
  setDraft: (draft: string | null) => void
  saving: boolean
  /** Why the last save failed, or ''. */
  saveError: string
  /** Reads the description from the sheet, unless a read is already out. */
  load: () => Promise<void>
  /** Reads it only if there's nothing to show yet, such as for a quick look. */
  ensure: () => void
  /** Drops what was read, so it's read again when next wanted. */
  forget: () => void
  /** Writes the draft, and stops editing if that works. */
  save: () => Promise<void>
}

const SIGNED_OUT = 'Your Google sign-in ended. Close this, choose Reconnect, then try again.'

function why(reply: Exclude<DescriptionReply, { type: 'ok' }>, signal: AbortSignal): string {
  if (reply.type === 'bad_token') return SIGNED_OUT
  return signal.aborted ? 'It took too long.' : reply.message
}

/** One deck's description and any unsaved edit of it. Null without somewhere to keep them. */
export function useDeckDescription(
  store: DeckDescriptions | undefined,
  sheetId: string,
  deck: string,
): DeckDescription | null {
  const [state, setState] = useState<DescriptionState>({ status: 'idle' })
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  // An answer is dropped if a later read or save has made it out of date.
  const latest = useRef(0)
  // The read that's out, or 0.
  const reading = useRef(0)

  const load = useCallback(async () => {
    if (!store || (reading.current && reading.current === latest.current)) return
    const request = ++latest.current
    reading.current = request
    setState({ status: 'loading' })
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    const reply = await store.read(sheetId, deck, signal)
    if (reading.current === request) reading.current = 0
    if (request !== latest.current) return
    setState(
      reply.type === 'ok'
        ? { status: 'ok', text: reply.description }
        : { status: 'error', message: why(reply, signal) },
    )
  }, [store, sheetId, deck])

  if (!store) return null

  const save = async () => {
    if (draft === null || saving) return
    const text = draft.trim()
    setSaveError('')
    if (state.status === 'ok' && text === state.text) {
      setDraft(null)
      return
    }
    setSaving(true)
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    const reply = await store.write(sheetId, deck, text, signal)
    setSaving(false)
    if (reply.type !== 'ok') {
      setSaveError(why(reply, signal))
      return
    }
    latest.current++
    setState({ status: 'ok', text: reply.description })
    setDraft(null)
  }

  return {
    state,
    draft,
    setDraft: (next) => {
      if (next === null) setSaveError('')
      setDraft(next)
    },
    saving,
    saveError,
    load,
    ensure: () => {
      if (state.status === 'idle' || state.status === 'error') void load()
    },
    forget: () => {
      latest.current++
      setState({ status: 'idle' })
    },
    save,
  }
}
