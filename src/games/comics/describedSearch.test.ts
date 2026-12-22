import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prepareCardData } from '../../lib/data/load.ts'
import { suggest } from '../../lib/suggestions.ts'
import { indexFile, printing } from '../../test/fixtures.ts'
import { game, setGame } from '../current.ts'
import { game as comics } from './index.ts'

const before = game
beforeAll(() => setGame(comics))
afterAll(() => setGame(before))

const issue = (num: string, published: string) =>
  printing('s1', num, `The Uncanny X-Men #${num}`, { published })

describe('a search as a comic is described', () => {
  const data = () => {
    const file = indexFile([issue('-1', '1997-07'), issue('336', '1997-09'), issue('200', '1985-12')])
    file.sets = [{ ...file.sets[0]!, code: 's1', name: 'The Uncanny X-Men (1981)' }]
    return prepareCardData(file)
  }

  it('reads a comic as it is described', () => {
    const [first] = suggest(data(), 'The Uncanny X-Men Vol. 1, No. 336, September, 1997').items
    expect(first).toMatchObject({ type: 'name', filter: 'September 1997' })
  })
})
