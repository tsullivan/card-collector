import { codeAndNumber } from '../lib/codes.ts'
import type { ImageStatus } from '../hooks/usePanelImage.ts'
import { imagesFor } from '../lib/cards.ts'
import type { Printing } from '../lib/data/types.ts'

interface Props {
  printing: Printing
  setName: string | undefined
  /** From `usePanelImage`. */
  status: ImageStatus
  onLoad: (url: string) => void
  onError: () => void
}

/** Every face of a printing, or its details if the images can't be shown. */
export function PrintingImage({ printing, setName, status, onLoad, onError }: Props) {
  const images = imagesFor(printing)
  return (
    <div className="relative flex justify-center gap-2">
      {images.map((image, i) => (
        // Hidden until every face has loaded, or kept hidden behind the details.
        <img
          key={image.large}
          src={image.large}
          alt={`${printing.name}${images.length > 1 ? `, face ${i + 1}` : ''}`}
          className={`aspect-[5/7] min-w-0 rounded-xl ${images.length > 1 ? 'w-1/2' : 'w-4/5 max-w-64'} ${
            status === 'placeholder' ? 'hidden' : 'bg-slate-200 dark:bg-slate-800'
          }`}
          onLoad={() => onLoad(image.large)}
          onError={onError}
        />
      ))}
      {status === 'placeholder' && (
        <div
          data-testid="image-placeholder"
          className="flex aspect-[5/7] w-4/5 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-400 p-3 text-center"
        >
          <p className="text-sm text-muted">Image unavailable</p>
          <p className="mt-2 text-lg font-bold">{printing.name}</p>
          <p>
            {codeAndNumber(printing.set, printing.num)}
          </p>
          <p className="text-sm">{setName}</p>
        </div>
      )}
    </div>
  )
}
