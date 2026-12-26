import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { problemsIn } from './check.ts'
import { askForSheets, readChoice } from './signIn.ts'

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'pages-'))
})
afterEach(() => rm(folder, { recursive: true }))

describe('the sign-in page', () => {
  const sheet = { game: 'mtg', id: 'sheet-1', name: 'My cards', decks: ['Burn'] }

  test('takes only a token with sheets for known games', () => {
    const two = { token: 't', sheets: [sheet, { ...sheet, id: 'sheet-2' }] }
    expect(readChoice(JSON.stringify(two))).toEqual(two)
    for (const bad of [
      { sheets: [sheet] },
      { token: 't', sheets: [] },
      { token: 't', sheets: [{ ...sheet, game: '../x' }] },
      { token: 't', sheets: [{ ...sheet, id: '' }] },
      { token: 't', sheets: [sheet, sheet] },
      { token: 't', sheets: [{ ...sheet, decks: [] }] },
      { token: 't', sheets: [{ ...sheet, decks: [1] }] },
      null,
    ]) expect(readChoice(JSON.stringify(bad))).toBeNull()
    expect(readChoice('nonsense')).toBeNull()
  })

  test('is served at a secret path, and answers only its own page', async () => {
    let address = ''
    const port = 45173
    const shown = new Promise<void>((done) => {
      const listDecks = async (_token: string, sheets: { id: string }[]) => {
        if (sheets[0]!.id === 'gone') throw new Error('No access')
        return sheets.map(() => ['Burn', 'Trash'])
      }
      void askForSheets({ listDecks, clientId: 'client-1', publishing: true, port, show: (a) => { address = a; done() } }).then((c) => (choice = c))
    })
    let choice: unknown = null
    await shown
    const origin = `http://localhost:${port}`
    const body = JSON.stringify({ token: 't', sheets: [sheet] })
    expect(await (await fetch(address)).text()).toContain('client-1')
    expect((await fetch(origin)).status).toBe(404)
    expect((await fetch(address, { method: 'POST', body })).status).toBe(403)
    expect((await fetch(address, { method: 'POST', body, headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    expect((await fetch(address, { method: 'POST', body: '{}', headers: { Origin: origin } })).status).toBe(400)
    // Sheets alone ask what's in them, and don't finish.
    const ask = (id: string) =>
      fetch(address, { method: 'POST', body: JSON.stringify({ token: 't', sheets: [{ game: 'mtg', id, name: 'My cards' }] }), headers: { Origin: origin } })
    expect(await (await ask('sheet-1')).json()).toEqual({ decks: [['Burn', 'Trash']] })
    const refused = await ask('gone')
    expect([refused.status, await refused.json()]).toEqual([502, { error: 'No access' }])
    expect(choice).toBeNull()
    expect((await fetch(address, { method: 'POST', body, headers: { Origin: origin } })).status).toBe(200)
    await expect.poll(() => choice).toEqual({ token: 't', sheets: [sheet] })
    // The server is gone once it's answered.
    await expect(fetch(address)).rejects.toThrow()
  })
})

describe('problemsIn', () => {
  const site = async (row: object, page = '<p>Hi</p>') => {
    await mkdir(join(folder, 'data'), { recursive: true })
    await writeFile(join(folder, 'index.html'), page)
    await writeFile(join(folder, 'data/mtg.json'), JSON.stringify({ decks: [{ name: 'A', description: '', rows: [row] }] }))
    return problemsIn(folder, [{ label: 'the sheet ID', value: 'sheet-id-1' }], new Set(['skull.svg']))
  }

  test('passes a clean site', async () => {
    expect(await site({ name: 'Shock', quantity: 1, extras: { Writers: 'X' } })).toEqual([])
  })

  test('finds what mustn’t be published, without repeating it', async () => {
    expect(await site({ name: 'Shock', firstAdded: 5 })).toEqual(['data/mtg.json has private fields: firstAdded'])
    expect(await site({ name: 'Shock', extras: { Notes: 'x' } })).toEqual(['data/mtg.json has private fields: Notes'])
    expect(await site({}, 'sheet-id-1')).toEqual(['index.html has the sheet ID'])
    expect(await site({}, '/dice-art/skull.svg')).toHaveLength(1)
    expect(await site({}, '/comics-api/cover/22')).toHaveLength(1)
    expect(await site({}, 'someone@gmail.com')).toHaveLength(1)
    await writeFile(join(folder, 'skull.svg'), '<svg/>')
    expect(await site({})).toEqual(['skull.svg is a Dragon Dice icon'])
  })
})
