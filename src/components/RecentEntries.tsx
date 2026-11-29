import { recentEntries } from '../lib/sheets/queue.ts'
import type { Entry, QueueItem } from '../lib/sheets/queue.ts'

function statusText({ item, undo }: Entry): string {
  if (undo === 'undone') return 'undone'
  if (undo === 'undoing') return 'undoing…'
  if (undo === 'undo_unconfirmed') return 'undo not confirmed'
  if (undo === 'undo_failed') return 'undo failed — fix the sheet by hand'
  if (item.status === 'saved') return item.result?.action === 'merged' ? 'merged' : 'added'
  if (item.status === 'failed') return `failed: ${item.error ?? 'rejected'}`
  if (item.status === 'unknown') {
    if (item.dismissed) return 'unconfirmed (dismissed)'
    if (item.needsCheck) return 'check this row in the sheet'
    return 'may not be saved — check the sheet'
  }
  return 'saving…'
}

interface Props {
  items: QueueItem[]
  onUndo: (id: string) => void
  onRetry: (id: string) => void
  onDismiss: (id: string) => void
}

const button = 'rounded border border-slate-300 px-2 py-0.5 text-xs dark:border-slate-600'

export function RecentEntries({ items, onUndo, onRetry, onDismiss }: Props) {
  const entries = recentEntries(items)
  return (
    <section aria-label="Recent entries" className="mt-4">
      <h2 className="font-semibold">Recent entries</h2>
      {!entries.length && <p className="text-sm text-slate-500">Nothing added yet.</p>}
      <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
        {entries.map((entry) => {
          const { payload, id } = entry.item
          const problem =
            entry.retryId || entry.dismissId || entry.undo === 'undo_failed' ||
            entry.item.status === 'failed'
          return (
            <li key={id} className="py-1.5">
              <p className={`text-sm ${entry.undo === 'undone' ? 'line-through opacity-50' : ''}`}>
                <span className="font-semibold">{payload.quantity}×</span> {payload.name}
                <span className="ml-1 text-slate-500">
                  {payload.set.toUpperCase()} #{payload.collectorNumber} · {payload.finish} ·{' '}
                  {payload.condition} · {payload.language}
                </span>
              </p>
              <div className="flex items-center gap-2">
                <span
                  className={`mr-auto text-xs ${
                    problem ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-500'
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
