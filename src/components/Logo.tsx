import logoUrl from '../assets/card-collector-logo.svg'

/**
 * The app's name as lettering, traced from the header artwork. The SVG picks its own colour for
 * light and dark mode, and as an image it stays visible in Windows' high-contrast mode.
 */
export function Logo() {
  return (
    <h1>
      <img
        src={logoUrl}
        alt="Card Collector MTG"
        width={746}
        height={62}
        // Shrinks, keeping its shape, only on a screen narrower than the logo.
        className="h-8 w-auto max-w-full object-contain object-left"
      />
    </h1>
  )
}
