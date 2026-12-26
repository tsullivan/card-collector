import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { problemsIn } from './check.ts'
import { exportFolder, saveExport } from './exportPlugin.ts'

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'pages-'))
})
afterEach(() => rm(folder, { recursive: true }))

describe('saveExport', () => {
  const ask = { method: 'POST', path: '/mtg', origin: 'http://localhost:5173', host: 'localhost:5173', type: 'application/json' }
  const body = async () => '{"game":"mtg"}'

  test('saves an export from the app', async () => {
    expect(await saveExport(ask, body, folder)).toMatchObject({ status: 200 })
    expect(await readFile(join(folder, 'mtg.json'), 'utf8')).toBe('{"game":"mtg"}')
  })

  test('refuses other sites, other games and other content', async () => {
    expect((await saveExport({ ...ask, origin: 'https://evil.example' }, body, folder)).status).toBe(403)
    expect((await saveExport({ ...ask, origin: undefined }, body, folder)).status).toBe(403)
    expect((await saveExport({ ...ask, type: 'text/plain' }, body, folder)).status).toBe(403)
    expect((await saveExport({ ...ask, method: 'GET' }, body, folder)).status).toBe(405)
    expect((await saveExport({ ...ask, path: '/../x' }, body, folder)).status).toBe(404)
    expect((await saveExport({ ...ask, path: '/comics' }, body, folder)).status).toBe(400)
  })

  test('pretend cards are kept apart', () => {
    expect(exportFolder('/r', 'fake')).not.toBe(exportFolder('/r', 'development'))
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
