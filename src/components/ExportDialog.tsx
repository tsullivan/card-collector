import { useEffect, useId, useRef, useState } from 'react'
import type { SheetRef } from '../hooks/useSheets.ts'
import type { CardData } from '../lib/data/load.ts'
import { collectSnapshot, saveSnapshot } from '../lib/exportSnapshot.ts'
import { REQUEST_TIMEOUT_MS } from '../lib/sheets/queue.ts'
import type { DeckDescriptions, DeckLister, DeckReader } from '../lib/sheets/transport.ts'
import { cardsText, words } from '../lib/words.ts'
import { Modal } from './Modal.tsx'

interface Props {
  sheet: SheetRef
  data: CardData
  listDecks: DeckLister
  readDeck: DeckReader
  descriptions: DeckDescriptions
  onClose: () => void
}

type State =
  | { step: 'listing' | 'working'; message: string }
  | { step: 'ready' }
  | { step: 'done'; message: string }
  | { step: 'failed'; message: string }

/** Saves a sheet's decks for the public, read-only site. Nothing goes online from here. */
export function ExportDialog({ sheet, data, listDecks, readDeck, descriptions, onClose }: Props) {
  const [decks, setDecks] = useState<string[]>([])
  const [state, setState] = useState<State>({ step: 'listing', message: `Reading the list of ${words().decks}…` })
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    let live = true
    void listDecks(sheet.id, AbortSignal.timeout(REQUEST_TIMEOUT_MS)).then((reply) => {
      if (!live) return
      if (reply.type === 'ok') {
        setDecks(reply.decks)
        setState({ step: 'ready' })
      } else {
        setState({
          step: 'failed',
          message: reply.type === 'bad_token' ? 'Your Google sign-in ended. Close this and choose Reconnect.' : reply.message,
        })
      }
    })
    return () => {
      live = false
    }
  }, [listDecks, sheet.id])

  const run = async () => {
    const onProgress = (message: string) => setState({ step: 'working', message })
    onProgress('Starting…')
    try {
      const snapshot = await collectSnapshot({ sheetId: sheet.id, decks, data, readDeck, descriptions, onProgress })
      const file = await saveSnapshot(snapshot)
      const cards = snapshot.decks.reduce((n, d) => n + d.rows.reduce((m, r) => m + r.quantity, 0), 0)
      setState({ step: 'done', message: `Saved ${cardsText(cards)} to ${file}. To put it online, run npm run pages:publish.` })
    } catch (error) {
      setState({ step: 'failed', message: (error as Error).message })
    }
  }

  const working = state.step === 'working'
  return (
    <Modal labelledBy={titleId} dialogRef={dialogRef} className="w-[min(32rem,calc(100vw-2rem))]" locked={working} onClose={onClose}>
      <div className="p-4">
        <h2 id={titleId} className="text-lg font-bold">
          Export for Pages
        </h2>
        <p className="mt-2">
          Saves a copy of every {words().deck} in <strong>{sheet.name}</strong> on this computer, for the public site. Notes
          and dates added are left out. Descriptions are included.
        </p>
        {decks.length > 0 && (
          <ul className="mt-3 max-h-[40dvh] list-disc overflow-y-auto pl-6">
            {decks.map((deck) => (
              <li key={deck}>{deck}</li>
            ))}
          </ul>
        )}
        <p role={state.step === 'failed' ? 'alert' : 'status'} className="mt-3 min-h-lh font-medium">
          {state.step === 'failed' ? `Not exported. ${state.message}` : 'message' in state ? state.message : ''}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-slate-400 px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-500"
            disabled={working}
            onClick={() => dialogRef.current?.close()}
          >
            {state.step === 'done' ? 'Close' : 'Cancel'}
          </button>
          {state.step !== 'done' && (
            <button
              type="button"
              className="cursor-pointer rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              disabled={working || !decks.length}
              onClick={() => void run()}
            >
              Export
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
