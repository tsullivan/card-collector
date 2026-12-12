import { useEffect, useState } from 'react'
import { FINISH_LABELS } from '../lib/cards.ts'
import type { Finish } from '../lib/data/types.ts'
import { canDismiss, canRetry, canUndo } from '../lib/transferHistory.ts'
import type { Sending, TransferItem, TransferRecord } from '../lib/transferHistory.ts'

interface Props {
  records: TransferRecord[]
  /** Only this spreadsheet's transfers are shown. */
  sheetId: string
  onRetry: (id: string) => void
  onUndo: (id: string, logId: string) => void
  onRetryUndo: (id: string, logId: string) => void
  onDismiss: (id: string, logId?: string) => void
}

const button =
  'cursor-pointer rounded border border-slate-400 px-2 py-0.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-500'

/** Wording for a transfer's progress, or null when there's nothing to add. */
function sendText(s: Sending, verb: { doing: string; done: string; not: string }): string {
  if (s.status === 'sending') return verb.doing
  if (s.status === 'done') return verb.done
  if (s.status === 'refused') return `${verb.not}: ${s.error ?? 'refused'}`
  if (s.dismissed) return 'not confirmed (checked by hand)'
  if (s.needsCheck) return `check the sheet: ${s.error ?? ''}`.trim()
  return `not confirmed: ${s.error ?? 'no answer'}`
}

const isProblem = (s: Sending | null) => !!s && (s.status === 'refused' || canDismiss(s))

/** Retry and Dismiss, for a send whose result is unclear. */
function Unclear({ s, now, onRetry, onDismiss }: { s: Sending; now: number; onRetry: () => void; onDismiss: () => void }) {
  if (!canDismiss(s)) return null
  const waiting = !s.needsCheck && (s.retryAfter ?? 0) > now
  return (
    <>
      {!s.needsCheck && (
        <button
          type="button"
          className={button}
          disabled={!canRetry(s, now)}
          title={waiting ? 'Google may still be saving it. Retry is ready in a minute or two.' : undefined}
          onClick={onRetry}
        >
          {waiting ? 'Retry soon' : 'Retry'}
        </button>
      )}
      <button type="button" className={button} onClick={onDismiss}>
        Dismiss
      </button>
    </>
  )
}

function itemText(item: TransferItem): string {
  return `${item.set.toUpperCase()} #${item.collectorNumber} · ${FINISH_LABELS[item.finish as Finish] ?? item.finish} · ${item.condition} · ${item.language}`
}

/** Moved cards, newest transfer first, each card with its own Undo. */
export function RecentTransfers({ records, sheetId, onRetry, onUndo, onRetryUndo, onDismiss }: Props) {
  const [now, setNow] = useState(() => Date.now())
  const shown = records.filter((r) => r.sheetId === sheetId).reverse()

  // Retry turns on by itself once Google has had time to finish.
  const next = Math.min(
    ...shown.flatMap((r) => [r, ...r.items.map((i) => i.undo)]).map((s) => (s?.retryAfter && s.retryAfter > now ? s.retryAfter : Infinity)),
  )
  useEffect(() => {
    if (next === Infinity) return
    const timer = setTimeout(() => setNow(Date.now()), next - Date.now() + 50)
    return () => clearTimeout(timer)
  }, [next])

  if (!shown.length) return null
  return (
    <section aria-label="Recent transfers" className="mt-4">
      <h2 className="font-semibold">Recent transfers</h2>
      <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
        {shown.map((record) => {
          const cards = record.items.reduce((n, i) => n + i.quantity, 0)
          return (
            <li key={record.id} className="py-1.5">
              <p className="text-sm">
                <span className="font-semibold">
                  {cards} {cards === 1 ? 'card' : 'cards'}
                </span>{' '}
                {record.from} → {record.to}
              </p>
              <div className="flex items-center gap-2">
                <span
                  role={isProblem(record) ? 'alert' : undefined}
                  className={`mr-auto text-xs ${isProblem(record) ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted'}`}
                >
                  {sendText(record, { doing: 'moving…', done: 'moved', not: 'not moved' })}
                </span>
                <Unclear s={record} now={now} onRetry={() => onRetry(record.id)} onDismiss={() => onDismiss(record.id)} />
              </div>
              <ul aria-label={`Cards moved from ${record.from} to ${record.to}`} className="mt-1 ml-3 space-y-1">
                {record.items.map((item) => {
                  const undone = item.undo?.status === 'done'
                  const label = `${item.quantity}× ${item.name}`
                  return (
                    <li key={item.logId}>
                      <p className={`text-sm ${undone ? 'line-through opacity-60' : ''}`}>
                        <span className="font-semibold">{item.quantity}×</span> {item.name}
                        <span className="ml-1 text-muted">{itemText(item)}</span>
                      </p>
                      <div className="flex items-center gap-2">
                        <span
                          className={`mr-auto text-xs ${
                            isProblem(item.undo) ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted'
                          }`}
                        >
                          {item.undo
                            ? sendText(item.undo, { doing: 'moving back…', done: `moved back to ${record.from}`, not: 'not moved back' })
                            : ''}
                        </span>
                        {item.undo && (
                          <Unclear
                            s={item.undo}
                            now={now}
                            onRetry={() => onRetryUndo(record.id, item.logId)}
                            onDismiss={() => onDismiss(record.id, item.logId)}
                          />
                        )}
                        {canUndo(record, item) && (
                          <button
                            type="button"
                            className={button}
                            aria-label={`Undo: move ${label} back to ${record.from}`}
                            title={`Move ${label} back to ${record.from}`}
                            onClick={() => onUndo(record.id, item.logId)}
                          >
                            Undo
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
