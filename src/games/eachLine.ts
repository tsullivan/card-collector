/** Reading a source's cached card file. Node only. */
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { StringDecoder } from 'node:string_decoder'
import { createGunzip } from 'node:zlib'

/** Streams a gzipped JSON Lines file, one parsed line at a time. */
export async function eachLine(path: string, onLine: (value: unknown) => void): Promise<void> {
  await pipeline(createReadStream(path), createGunzip(), async (source) => {
    const decoder = new StringDecoder('utf8')
    let rest = ''
    let n = 0
    const read = (line: string) => {
      n++
      if (!line.trim()) return
      let value: unknown
      try {
        value = JSON.parse(line)
      } catch {
        throw new Error(`Line ${n} of the card file isn't valid JSON`)
      }
      onLine(value)
    }
    for await (const chunk of source) {
      const lines = (rest + decoder.write(chunk as Buffer)).split('\n')
      rest = lines.pop()!
      lines.forEach(read)
    }
    read(rest + decoder.end())
  })
}
