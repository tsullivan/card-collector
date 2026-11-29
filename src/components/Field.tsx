import type { ReactNode } from 'react'

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between">
        <span>{label}</span>
        {hint && <kbd className="text-xs text-slate-500">{hint}</kbd>}
      </span>
      {children}
    </label>
  )
}
