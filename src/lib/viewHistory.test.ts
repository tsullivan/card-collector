// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { linkedView, NO_TERMS, PAUSE_MS, readView, urlFor, ViewHistory } from './viewHistory.ts'
import type { View } from './viewHistory.ts'

const view = (over: Partial<View> = {}): View => ({ mode: 'search', deck: 'Collection', ...NO_TERMS, ...over })

/** A history whose clock moves only when told. */
function clocked(sheet = 'sheet-1') {
  let now = 0
  return {
    history: new ViewHistory(sheet, () => now),
    wait: (ms: number) => (now += ms),
  }
}

describe('the address', () => {
  test('reads what it holds, and nothing for what it leaves out', () => {
    expect(readView('?mode=trade&deck=Tim+Deck+A&q=bolt&pick=card%7CLightning+Bolt&filter=m10&card=m10-146%7Cfoil%7CLP%7Cen%408')).toEqual({
      mode: 'trade',
      deck: 'Tim Deck A',
      q: 'bolt',
      pick: 'card|Lightning Bolt',
      filter: 'm10',
      card: 'm10-146|foil|LP|en@8',
    })
    expect(readView('')).toEqual({ mode: null, deck: null, ...NO_TERMS })
    expect(readView('?mode=view').mode).toBeNull()
  })

  test('is written with other parameters kept and empty terms left out', () => {
    const url = urlFor(view({ q: 'bolt m10' }), 'http://localhost/mtg?fake=slow&q=old#top')
    expect(url).toBe('/mtg?fake=slow&mode=search&deck=Collection&q=bolt+m10#top')
    expect(readView(new URL(url, 'http://localhost').search)).toEqual(view({ q: 'bolt m10' }))
  })

  test('from another sheet gives only its mode', () => {
    window.history.replaceState({ sheet: 'other' }, '', '/?mode=trade&deck=Burn&q=bolt')
    expect(linkedView('sheet-1')).toEqual({ mode: 'trade', deck: null, ...NO_TERMS })
    expect(linkedView('other').deck).toBe('Burn')
    // Typed or shared: taken as this sheet's.
    window.history.replaceState(null, '', '/?mode=trade&deck=Burn')
    expect(linkedView('sheet-1').deck).toBe('Burn')
  })
})

describe('history entries', () => {
  test('the first view changes the entry the page opened with', () => {
    const { history } = clocked()
    const before = window.history.length
    history.show(view())
    expect(window.history.length).toBe(before)
    expect(window.location.search).toBe('?mode=search&deck=Collection')
    expect(window.history.state).toMatchObject({ sheet: 'sheet-1' })
  })

  test('each step is an entry; showing the same view again adds none', () => {
    const { history } = clocked()
    history.show(view())
    const before = window.history.length
    history.show(view({ mode: 'trade' }))
    history.show(view({ mode: 'trade', deck: 'Burn' }))
    history.show(view({ mode: 'trade', deck: 'Burn' }))
    expect(window.history.length).toBe(before + 2)
  })

  test('typing without a pause makes one entry; a pause starts the next', () => {
    const { history, wait } = clocked()
    history.show(view())
    const before = window.history.length
    for (const q of ['b', 'bo', 'bol', 'bolt']) {
      history.show(view({ q }))
      wait(PAUSE_MS - 1)
    }
    expect(window.history.length).toBe(before + 1)
    wait(1)
    history.show(view({ q: 'bolt m10' }))
    expect(window.history.length).toBe(before + 2)
    expect(readView(window.location.search).q).toBe('bolt m10')
  })

  test('picking a card changes the entry instead of adding one', () => {
    const { history } = clocked()
    history.show(view({ mode: 'trade' }))
    const before = window.history.length
    history.show(view({ mode: 'trade', card: 'm10-146|nonfoil|NM|en' }))
    history.show(view({ mode: 'trade', card: 'm10-50|nonfoil|NM|en' }))
    expect(window.history.length).toBe(before)
    expect(readView(window.location.search).card).toBe('m10-50|nonfoil|NM|en')
    history.show(view({ mode: 'trade', card: 'm10-50|nonfoil|NM|en', filter: 'sh' }))
    expect(window.history.length).toBe(before + 1)
  })

  test('picking a card between keystrokes doesn’t end the typing', () => {
    const { history, wait } = clocked()
    history.show(view({ mode: 'trade' }))
    const before = window.history.length
    history.show(view({ mode: 'trade', q: 'b' }))
    wait(100)
    history.show(view({ mode: 'trade', q: 'b', card: 'x' }))
    wait(100)
    history.show(view({ mode: 'trade', q: 'bo', card: 'x' }))
    expect(window.history.length).toBe(before + 1)
  })

  test('the filter is typed into apart from search', () => {
    const { history } = clocked()
    history.show(view({ q: 'bolt' }))
    const before = window.history.length
    history.show(view({ q: 'bolt', pick: 'card|Lightning Bolt' }))
    history.show(view({ q: 'bolt', pick: 'card|Lightning Bolt', filter: 'm' }))
    history.show(view({ q: 'bolt', pick: 'card|Lightning Bolt', filter: 'm10' }))
    expect(window.history.length).toBe(before + 2)
  })

  test('typing that closes the printings is a step, and the rest of the word goes with it', () => {
    const { history } = clocked()
    history.show(view({ q: 'bolt', pick: 'card|Lightning Bolt', filter: 'm10' }))
    const before = window.history.length
    history.show(view({ q: 'bolts' }))
    history.show(view({ q: 'boltsx' }))
    expect(window.history.length).toBe(before + 1)
  })

  test('choosing a suggestion that empties the search is a step of its own', () => {
    const { history } = clocked()
    history.show(view({ mode: 'trade', q: 'bolt' }))
    const before = window.history.length
    history.show(view({ mode: 'trade', pick: 'card|Lightning Bolt' }))
    history.show(view({ mode: 'trade', pick: 'card|Lightning Bolt', q: 's' }))
    expect(window.history.length).toBe(before + 2)
  })

  test('emptying a box is a step, and typing again goes on from it', () => {
    const { history } = clocked()
    history.show(view())
    const before = window.history.length
    history.show(view({ q: 'bolt' }))
    history.show(view({ q: '' }))
    history.show(view({ q: 's' }))
    history.show(view({ q: 'shock' }))
    expect(window.history.length).toBe(before + 2)
  })

  test('after Back, typing makes a new entry', () => {
    const { history } = clocked()
    history.show(view())
    history.show(view({ q: 'bolt' }))
    const before = window.history.length
    history.popped()
    history.show(view({ q: 'bolts' }))
    expect(window.history.length).toBe(before + 1)
  })

  test('replace changes the entry', () => {
    const { history } = clocked()
    history.show(view())
    const before = window.history.length
    history.show(view({ deck: 'Burn' }), true)
    expect(window.history.length).toBe(before)
    expect(readView(window.location.search).deck).toBe('Burn')
  })

  test('an entry already showing the view is marked as this sheet’s', () => {
    window.history.replaceState({ sheet: 'other' }, '', '/?mode=search&deck=Collection')
    new ViewHistory('sheet-1').show(view())
    expect(window.history.state).toMatchObject({ sheet: 'sheet-1' })
  })
})
