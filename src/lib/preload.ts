/** Preloads a few images at a time and cancels those no longer wanted. */
export const MAX_PRELOADS = 4

interface Loader {
  src: string
}

export class ImagePreloader {
  private active = new Map<string, Loader>()
  private create: () => Loader

  constructor(create: () => Loader = () => new Image()) {
    this.create = create
  }

  /** `urls` are in priority order. */
  want(urls: string[]): void {
    const wanted = new Set(urls.slice(0, MAX_PRELOADS))
    for (const [url, loader] of this.active) {
      if (!wanted.has(url)) {
        loader.src = ''
        this.active.delete(url)
      }
    }
    for (const url of wanted) {
      if (this.active.has(url)) continue
      const loader = this.create()
      loader.src = url
      this.active.set(url, loader)
    }
  }
}
