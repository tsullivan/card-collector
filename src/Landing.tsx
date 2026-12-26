/** The front page: a big link to each game. Needs no game to be set. */
import { meta as mtg } from './games/mtg/meta.ts'
import mtgLogo from './games/mtg/logo.svg'
import { meta as pokemon } from './games/pokemon/meta.ts'
import pokemonLogo from './games/pokemon/logo.svg'
import { meta as comics } from './games/comics/meta.ts'
import comicsLogo from './games/comics/logo.svg'
import { meta as dragondice } from './games/dragondice/meta.ts'
import dragondiceLogo from './games/dragondice/logo.svg'

const CHOICES = [
  { ...mtg, logo: mtgLogo, width: 746 },
  { ...pokemon, logo: pokemonLogo, width: 920 },
  { ...comics, logo: comicsLogo, width: 780 },
  { ...dragondice, logo: dragondiceLogo, width: 920 },
]

interface Props {
  search?: string
  /** The games to link to, if not all of them. */
  games?: readonly string[]
  /** Each game's address. */
  hrefOf?: (id: string) => string
}

export function Landing({ search = '', games, hrefOf = (id) => `/${id}` }: Props) {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-4">
      <h1 className="sr-only">Card Collector</h1>
      {CHOICES.filter(({ id }) => !games || games.includes(id)).map(({ id, name, logo, width }) => (
        <a
          key={id}
          // Keeps fake mode's `?fake=` flags.
          href={`${hrefOf(id)}${search}`}
          className="flex justify-center rounded-xl border-2 border-slate-400 bg-white px-6 py-12 outline-indigo-500 hover:border-indigo-600 focus-visible:outline-4 dark:border-slate-500 dark:bg-slate-900 dark:hover:border-indigo-400"
        >
          <img src={logo} alt={name} width={width} height={62} className="h-12 w-auto max-w-full object-contain" />
        </a>
      ))}
    </main>
  )
}
