import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import type { ImageStatus } from '../hooks/usePanelImage.ts'
import {
  CONDITIONS,
  FINISH_LABELS,
  finishesOf,
  imagesFor,
  languageChoices,
  priceFor,
  tokenDetails,
  variantBadges,
} from '../lib/cards.ts'
import type { Condition } from '../lib/cards.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Finish, Printing } from '../lib/data/types.ts'

export interface EntrySettings {
  qty: number
  finish: Finish
  condition: Condition
  language: string
}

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

const control =
  'w-full rounded-md border border-slate-300 bg-white px-2 py-1 outline-indigo-500 dark:border-slate-700 dark:bg-slate-900'

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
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

/** Restarts a CSS animation whenever `count` goes up. */
function useReplay(ref: RefObject<HTMLElement | null>, count: number, className: string) {
  useEffect(() => {
    const element = ref.current
    if (!count || !element) return
    element.classList.remove(className)
    void element.offsetWidth
    element.classList.add(className)
  }, [ref, count, className])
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
  const images = printing ? imagesFor(printing) : []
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
          <div className="relative flex justify-center gap-2">
            {images.map((image, i) => (
              // Hidden until every face has loaded, or kept hidden behind the details.
              <img
                key={image.large}
                src={image.large}
                alt={`${printing.name}${images.length > 1 ? `, face ${i + 1}` : ''}`}
                className={`aspect-[5/7] min-w-0 rounded-xl ${images.length > 1 ? 'w-1/2' : 'w-4/5'} ${
                  imageStatus === 'placeholder' ? 'hidden' : 'bg-slate-200 dark:bg-slate-800'
                }`}
                onLoad={() => props.onImageLoad(image.large)}
                onError={props.onImageError}
              />
            ))}
            {imageStatus === 'placeholder' && (
              <div
                data-testid="image-placeholder"
                className="flex aspect-[5/7] w-4/5 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-400 p-3 text-center"
              >
                <p className="text-sm text-slate-500">Image unavailable</p>
                <p className="mt-2 text-lg font-bold">{printing.name}</p>
                <p>
                  {printing.set.toUpperCase()} #{printing.num}
                </p>
                <p className="text-sm">{set?.name}</p>
              </div>
            )}
          </div>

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
                className={control}
                value={settings.qty}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  props.onQuantity(Number(e.target.value.replace(/\D/g, '').slice(-2)) || null)
                }
              />
            </Field>
            <Field label="Finish" hint="⌥F">
              <select
                className={control}
                value={settings.finish}
                onChange={(e) => props.onFinish(e.target.value as Finish)}
              >
                {finishesOf(printing).map((f) => (
                  <option key={f} value={f}>
                    {FINISH_LABELS[f]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Condition">
              <select
                className={control}
                value={settings.condition}
                onChange={(e) => props.onCondition(e.target.value as Condition)}
              >
                {CONDITIONS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Language">
              <select
                className={control}
                value={settings.language}
                onChange={(e) => props.onLanguage(e.target.value)}
              >
                {languageChoices(printing).map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </Field>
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
