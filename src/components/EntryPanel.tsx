import { useRef } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import type { ImageStatus } from '../hooks/usePanelImage.ts'
import { useReplay } from '../hooks/useReplay.ts'
import { finishesOf, languageChoices, priceFor, tokenDetails, variantBadges } from '../lib/cards.ts'
import type { Condition } from '../lib/cards.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Finish, Printing } from '../lib/data/types.ts'
import type { EntrySettings } from '../lib/entryPayload.ts'
import { CONTROL_CLASS } from './controlClass.ts'
import { Field } from './Field.tsx'
import { PrintingImage } from './PrintingImage.tsx'
import { VariantFields } from './VariantFields.tsx'

interface Props {
  printing: Printing | null
  sets: SetMap | null
  settings: EntrySettings | null
  imageStatus: ImageStatus
  onImageLoad: (url: string) => void
  onImageError: () => void
  /** Increases on each ignored Enter, while the warning should show. */
  blocked: number
  /** Increases on each add. */
  added: number
  quantityRef: RefObject<HTMLInputElement | null>
  onQuantity: (qty: number | null) => void
  onFinish: (finish: Finish) => void
  onCondition: (condition: Condition) => void
  onLanguage: (language: string) => void
  onAdd: () => void
  onBack: () => void
}

export function EntryPanel(props: Props) {
  const { printing, sets, settings, imageStatus, blocked } = props
  const panelRef = useRef<HTMLElement>(null)
  useReplay(panelRef, blocked, 'animate-shake')
  useReplay(panelRef, props.added, 'animate-flash')
  const warning = blocked && imageStatus === 'loading' ? 'Not added yet — image loading' : ''

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) props.onAdd()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      props.onBack()
    }
  }

  const set = printing ? sets?.get(printing.set) : undefined
  const details = printing ? tokenDetails(printing) : []

  return (
    <section
      ref={panelRef}
      aria-label="Entry panel"
      className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
      onKeyDown={onKeyDown}
    >
      <p
        role="alert"
        className={
          warning
            ? 'mb-2 rounded-md bg-amber-200 px-2 py-1 text-sm font-semibold text-amber-950'
            : 'sr-only'
        }
      >
        {warning}
      </p>
      {!printing || !settings ? (
        <p className="py-16 text-center text-sm text-slate-500">
          Search for a card or token to see what Enter will add.
        </p>
      ) : (
        <>
          <PrintingImage
            printing={printing}
            setName={set?.name}
            status={imageStatus}
            onLoad={props.onImageLoad}
            onError={props.onImageError}
          />

          <h2 className="mt-3 text-lg font-bold">{printing.name}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {set?.name ?? printing.set} · {printing.set.toUpperCase()} #{printing.num}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {printing.kind === 'token' && (
              <span className="rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-950">
                Token
              </span>
            )}
            {variantBadges(printing).map((badge) => (
              <span key={badge} className="rounded bg-slate-200 px-1.5 text-xs dark:bg-slate-700">
                {badge}
              </span>
            ))}
          </div>
          {details.map((face, i) => (
            <div key={i} className="mt-2 text-sm">
              <p className="font-medium">
                {details.length > 1 && `${face.name}: `}
                {[face.pt, face.colors].filter(Boolean).join(' · ')}
              </p>
              {face.text && (
                <p className="whitespace-pre-line text-slate-600 dark:text-slate-400">{face.text}</p>
              )}
            </div>
          ))}
          <p className="mt-2 text-sm">
            Price:{' '}
            <span className="font-semibold">
              {priceFor(printing, settings.finish)
                ? `$${priceFor(printing, settings.finish)}`
                : '—'}
            </span>
          </p>

          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="Quantity" hint="3x …">
              <input
                ref={props.quantityRef}
                inputMode="numeric"
                className={CONTROL_CLASS}
                value={settings.qty}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  props.onQuantity(Number(e.target.value.replace(/\D/g, '').slice(-2)) || null)
                }
              />
            </Field>
            <VariantFields
              finishes={finishesOf(printing)}
              finish={settings.finish}
              finishHint="⌥F"
              condition={settings.condition}
              languages={languageChoices(printing)}
              language={settings.language}
              onFinish={props.onFinish}
              onCondition={props.onCondition}
              onLanguage={props.onLanguage}
            />
          </div>
          <button
            type="button"
            className="mt-3 w-full rounded-md bg-indigo-600 py-2 font-semibold text-white"
            onClick={props.onAdd}
          >
            Add <kbd className="ml-1 text-xs opacity-80">Enter</kbd>
          </button>
          <p className="mt-1 text-center text-xs text-slate-500">
            Shift+Enter in the grid edits these first.{' '}
            <a className="underline" href={printing.url} target="_blank" rel="noreferrer" tabIndex={-1}>
              Scryfall page
            </a>
          </p>
        </>
      )}
    </section>
  )
}
