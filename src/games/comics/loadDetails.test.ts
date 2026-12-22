import { expect, it, vi } from 'vitest'
import { createDetailsLoader } from './loadDetails.ts'

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

it('asks once for each issue, and keeps the answer', async () => {
  const doFetch = vi.fn(async () => reply({ Writers: 'Stan Lee' }))
  const load = createDetailsLoader(doFetch as unknown as typeof fetch)
  const [a, b] = await Promise.all([load('44451'), load('44451')])
  expect(a).toEqual({ Writers: 'Stan Lee' })
  expect(b).toBe(a)
  await load('44451')
  await load('7')
  expect(doFetch.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['/comics-api/details/44451', '/comics-api/details/7'])
})

it('says why it failed, and asks again next time', async () => {
  const answers = [reply({ error: 'No Grand Comics Database file.' }, 503), reply({ Writers: 'x' })]
  const load = createDetailsLoader((async () => answers.shift()!) as unknown as typeof fetch)
  await expect(load('1')).rejects.toThrow('No Grand Comics Database file.')
  await expect(load('1')).resolves.toEqual({ Writers: 'x' })
})
