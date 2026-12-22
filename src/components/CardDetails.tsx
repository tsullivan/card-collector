import { useCardDetails } from '../hooks/useCardDetails.ts'

interface Props {
  cardId: string
  /** What the sheet row already holds, such as a comic's credits. */
  saved?: Record<string, string>
}

/** Facts the card data lacks and the game's helper knows, such as a comic's writers and characters. */
export function CardDetails({ cardId, saved }: Props) {
  const view = useCardDetails(cardId, saved)
  if (view.status === 'none') return null
  if (view.status === 'loading') {
    return (
      <p role="status" className="mt-3 text-sm text-muted">
        Reading details…
      </p>
    )
  }
  if (view.status === 'failed') {
    return <p className="mt-3 text-sm text-muted">Details unavailable: {view.message}</p>
  }
  if (!view.rows.length) return <p className="mt-3 text-sm text-muted">No details recorded.</p>
  return (
    <dl aria-label="Details" className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {view.rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="break-words whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
