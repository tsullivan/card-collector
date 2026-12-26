/** One game's page: its header, the chosen deck and the credits. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DeckPicker } from '../components/DeckPicker.tsx'
import { HelpPopover } from '../components/HelpPopover.tsx'
import { Inks } from '../components/Inks.tsx'
import { Logo } from '../components/Logo.tsx'
import { game } from '../games/current.ts'
import { cardDataFrom } from '../lib/data/load.ts'
import { sameDeck } from '../lib/decks.ts'
import { VIEW_SHORTCUTS } from '../lib/shortcuts.ts'
import { isSnapshot } from '../lib/snapshot.ts'
import type { Snapshot } from '../lib/snapshot.ts'
import { NO_TERMS, readView, termsOf, ViewHistory } from '../lib/viewHistory.ts'
import type { Terms } from '../lib/viewHistory.ts'
import { capital, words } from '../lib/words.ts'
import { DeckView } from './DeckView.tsx'

export function SnapshotPage({ url, home }: { url: string; home: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((value: unknown) => {
        if (!live) return
        if (isSnapshot(value, game.id)) setSnapshot(value)
        else setFailed(true)
      })
    return () => {
      live = false
    }
  }, [url])

  if (snapshot) return <SnapshotDecks snapshot={snapshot} home={home} />
  return (
    <main className="mx-auto mt-24 max-w-md px-4 text-center">
      <Logo />
      {failed ? (
        <p role="alert" className="mt-4">
          The {words().cards} couldn’t be loaded. Reload the page to try again.
        </p>
      ) : (
        <p role="status" className="mt-4 text-muted">
          Loading…
        </p>
      )}
    </main>
  )
}

export function SnapshotDecks({ snapshot, home }: { snapshot: Snapshot; home: string }) {
  const data = useMemo(
    () => cardDataFrom(snapshot.printings, snapshot.sets, snapshot.sourceUpdatedAt),
    [snapshot],
  )
  const names = snapshot.decks.map((d) => d.name)
  const deckNamed = (name: string | null) => snapshot.decks.find((d) => name !== null && sameDeck(d.name, name))

  const [linked] = useState(() => readView(window.location.search))
  // Otherwise the first deck with anything in it, as a sheet's Collection may be empty.
  const [deck, setDeck] = useState(
    () => deckNamed(linked.deck) ?? snapshot.decks.find((d) => d.rows.length) ?? snapshot.decks[0]!,
  )
  const [startTerms, setStartTerms] = useState(() => termsOf(linked))
  const [history] = useState(() => new ViewHistory('pages'))
  const [helpOpen, setHelpOpen] = useState(false)
  const restoreRef = useRef<(terms: Terms) => void>(() => {})
  const focusFilterRef = useRef<() => void>(() => {})

  const showTerms = useCallback(
    (terms: Terms) => history.show({ ...termsOf(terms), mode: 'trade', deck: deck.name }),
    [history, deck],
  )

  const onPop = () => {
    history.popped()
    const view = readView(window.location.search)
    const next = deckNamed(view.deck) ?? deck
    setStartTerms(termsOf(view))
    // A deck that stays open shows the filter itself; one that appears starts with it.
    if (next === deck) restoreRef.current(termsOf(view))
    else setDeck(next)
  }
  const onPopRef = useRef(onPop)
  useLayoutEffect(() => {
    onPopRef.current = onPop
  })
  useEffect(() => {
    const listener = () => onPopRef.current()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

  return (
    // The same frame as the app's workspace: one window tall, with the areas inside scrolling.
    <div className="relative mx-auto flex h-dvh max-w-[146rem] flex-col overflow-clip px-4 pt-5 pb-2">
      <Inks />
      <header className="mb-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <a href={home} title="All collections">
          <Logo />
        </a>
        <p className="text-sm text-muted">As of {new Date(snapshot.exportedAt).toLocaleDateString()}</p>
        <div className="ml-auto flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <DeckPicker
            decks={names}
            deck={deck.name}
            onSelect={(name) => {
              setStartTerms(NO_TERMS)
              setDeck(deckNamed(name)!)
              // Otherwise the next keystrokes would pick a deck by name.
              focusFilterRef.current()
            }}
          />
          <div className="self-center">
            <HelpPopover
              open={helpOpen}
              onToggle={() => setHelpOpen((o) => !o)}
              onClose={() => setHelpOpen(false)}
              shortcuts={VIEW_SHORTCUTS}
            />
          </div>
        </div>
      </header>
      <DeckView
        // A deck of its own: the filter and the picked card start over.
        key={deck.name}
        deck={deck}
        data={data}
        startTerms={startTerms}
        restoreRef={restoreRef}
        focusFilterRef={focusFilterRef}
        onTerms={showTerms}
        onToggleHelp={() => setHelpOpen((o) => !o)}
      />
      <footer className="pt-2 text-xs text-muted">
        {capital(words().data)}
        {game.localPictures ? '' : ' and images'} from{' '}
        <a className="underline" href={game.source.url} target="_blank" rel="noreferrer">
          {game.source.name}
        </a>
        . {game.disclaimer}
      </footer>
    </div>
  )
}
