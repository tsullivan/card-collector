import { game } from '@game'
import { useEffect, useState } from 'react'

const STALE_AFTER_MS = 48 * 60 * 60 * 1000

interface Props {
  sourceUpdatedAt: string | null
  checkedAt: string | null
}

export function DataStatus({ sourceUpdatedAt, checkedAt }: Props) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])
  const stale = !!checkedAt && now - Date.parse(checkedAt) > STALE_AFTER_MS
  const date = sourceUpdatedAt ? new Date(sourceUpdatedAt).toLocaleDateString() : null
  return (
    <div className="text-sm text-muted">
      {date ? `Card data from ${date}` : 'Card data not loaded'}
      {stale && (
        <span className="ml-2 rounded bg-amber-200 px-1.5 font-medium text-amber-950">
          Not checked in over 48 hours. Run <code>{game.text.dataCommand}</code> and reload.
        </span>
      )}
    </div>
  )
}
