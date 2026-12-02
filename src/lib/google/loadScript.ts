/** Loads a script once. Later calls share the first load, and a failure can be retried. */
const loads = new Map<string, Promise<void>>()

export function loadScript(src: string): Promise<void> {
  const existing = loads.get(src)
  if (existing) return existing
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      loads.delete(src)
      reject(new Error(`Couldn’t load ${new URL(src).hostname}. Check your connection.`))
    }
    document.head.append(script)
  })
  loads.set(src, promise)
  return promise
}
