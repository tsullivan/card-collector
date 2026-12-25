import { codeAndNumber } from '../lib/codes.ts'
import { DEFAULT_DECK } from '../lib/decks.ts'
import { statusText } from '../lib/entryText.ts'
import { recentEntries } from '../lib/sheets/queue.ts'
import type { QueueItem } from '../lib/sheets/queue.ts'
import type { EntryPayload } from '../lib/sheets/transport.ts'
import { capital, words } from '../lib/words.ts'

interface Props {
  items: QueueItem[]
  /** Entries for another spreadsheet are tagged with its name. */
  currentSheetId?: string
  onOpen: (id: string) => void
  onRepeat: (id: string) => void
  onUndo: (id: string) => void
  onRetry: (id: string) => void
  onDismiss: (id: string) => void
}

const button =
  'cursor-pointer rounded border border-slate-400 px-2 py-0.5 text-xs dark:border-slate-500'

function addAnother(p: EntryPayload): string {
  return `Add another ${p.name} (${codeAndNumber(p.set, p.collectorNumber)}, ${p.finish}, ${p.condition}, ${p.language})`
}

export function RecentEntries({ items, currentSheetId, onOpen, onRepeat, onUndo, onRetry, onDismiss }: Props) {
  const entries = recentEntries(items)
  return (
    <section aria-label="Recent entries" className="mt-4">
      <h2 className="font-semibold">Recent entries</h2>
      {!entries.length && <p className="text-sm text-muted">Nothing added yet.</p>}
      <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
        {entries.map((entry) => {
          const { payload, id } = entry.item
          const problem =
            entry.retryId || entry.dismissId || entry.undo === 'undo_failed' ||
            entry.item.status === 'failed'
          return (
            <li key={id} className="py-1.5">
              <p className={`text-sm ${entry.undo === 'undone' ? 'line-through opacity-60' : ''}`}>
                <span className="font-semibold">{payload.quantity}×</span>{' '}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  // A button doesn't inherit the paragraph's line-through.
                  className={`cursor-pointer text-left font-medium text-indigo-700 underline-offset-2 dark:text-indigo-300 ${
                    entry.undo === 'undone' ? 'line-through' : 'hover:underline'
                  }`}
                  // A click leaves focus where it was, ready for the next card.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onOpen(id)}
                >
                  {payload.name}
                </button>
                <span className="ml-1 text-muted">
                  {codeAndNumber(payload.set, payload.collectorNumber)} · {payload.finish} ·{' '}
                  {payload.condition} · {payload.language}
                </span>
                {currentSheetId !== undefined && payload.sheetId !== currentSheetId && (
                  <span
                    title={`In the sheet ${payload.sheetName || 'from before sheets could be chosen'}`}
                    className="ml-1.5 inline-block max-w-40 truncate rounded bg-amber-100 px-1.5 align-bottom text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100"
                  >
                    <span className="sr-only">Sheet: </span>
                    {payload.sheetName || 'Earlier entry'}
                  </span>
                )}
                {payload.deck !== DEFAULT_DECK && (
                  <span
                    title={`In the ${words().deck} ${payload.deck}`}
                    className="ml-1.5 inline-block max-w-40 truncate rounded bg-indigo-100 px-1.5 align-bottom text-xs font-medium text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100"
                  >
                    <span className="sr-only">{capital(words().deck)}: </span>
                    {payload.deck}
                  </span>
                )}
              </p>
              <div className="flex items-center gap-2">
                <span
                  className={`mr-auto text-xs ${
                    problem ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted'
                  }`}
                >
                  {statusText(entry)}
                </span>
                {entry.retryId && (
                  <button type="button" className={button} onClick={() => onRetry(entry.retryId!)}>
                    Retry
                  </button>
                )}
                {entry.dismissId && (
                  <button
                    type="button"
                    className={button}
                    onClick={() => onDismiss(entry.dismissId!)}
                  >
                    Dismiss
                  </button>
                )}
                {entry.canRepeat && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={addAnother(payload)}
                    title={addAnother(payload)}
                    className={button}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onRepeat(id)}
                  >
                    +1
                  </button>
                )}
                {entry.canUndo && (
                  <button type="button" className={button} onClick={() => onUndo(id)}>
                    Undo
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
