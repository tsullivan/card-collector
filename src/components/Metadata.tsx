/** How a card's facts, faces and badges read, in the side panels and in an entry's details. */
import type { ReactNode } from 'react'
import type { Printing } from '../lib/data/types.ts'

/** Labels and their values, in two columns. */
export function DetailList({
  rows,
  label,
  className = 'gap-y-0.5',
  valueClassName = '',
}: {
  rows: [string, ReactNode][]
  /** The list's accessible name. */
  label?: string
  /** Margins and row spacing. */
  className?: string
  valueClassName?: string
}) {
  return (
    <dl aria-label={label} className={`grid grid-cols-[auto_1fr] gap-x-3 text-sm ${className}`}>
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted">{name}</dt>
          <dd className={`break-words whitespace-pre-line ${valueClassName}`}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Each face's type, stats and text, as a token has. Faces are named when there's more than one. */
export function CardFaces({ faces, className = '' }: { faces: Printing['faces']; className?: string }) {
  if (!faces?.length) return null
  return (
    <div className={`flex flex-col gap-2 text-sm ${className}`}>
      {faces.map((face, i) => (
        <div key={i}>
          {faces.length > 1 && <h3 className="font-semibold">{face.name}</h3>}
          {face.typeLine && <p>{face.typeLine}</p>}
          <p className="font-medium">{[face.stats, face.colors].filter(Boolean).join(' · ')}</p>
          {face.text && <p className="whitespace-pre-line">{face.text}</p>}
        </div>
      ))}
    </div>
  )
}

/** A kind that stands out, such as Token, then what sets this printing apart, such as Borderless. */
export function Badges({ kind, badges }: { kind?: string; badges: string[] }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {kind && <span className="rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-950">{kind}</span>}
      {badges.map((badge) => (
        <span key={badge} className="rounded bg-slate-200 px-1.5 text-xs dark:bg-slate-700">
          {badge}
        </span>
      ))}
    </div>
  )
}
