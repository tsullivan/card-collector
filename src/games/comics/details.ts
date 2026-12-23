/**
 * What the Grand Comics Database says about one issue besides its dates: who made it, who is in it,
 * and what happens. Read from the GCD file when a comic is added, as the index would be far too big
 * with it. `buildDetails` is pure, and `readDetails` is the SQL.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import type { Db } from './search.ts'

/** The columns of a comic's details, in the order they are saved, as the sheet's headings. */
export const DETAIL_COLUMNS = [
  'Story titles',
  'Writers',
  'Pencillers',
  'Inkers',
  'Colorists',
  'Letterers',
  'Editors',
  'Cover artists',
  'Characters',
  'Genre',
  'Synopsis',
] as const

export type DetailColumn = (typeof DETAIL_COLUMNS)[number]

/** Each column's text, empty when GCD has nothing. */
export type IssueDetails = Record<DetailColumn, string>

/** A sheet cell holds 50,000 characters, and a synopsis past this is longer than a panel should show. */
export const MAX_SYNOPSIS = 3000

/** What GCD writes where a credit is unknown or there is none to give. */
const PLACEHOLDER = /^(\?+|typeset|none|n\/a|unknown|uncredited|-+)$/i

/** Splits on semicolons that aren't inside brackets, as "Avengers [Thor; Iron Man]; Hulk" is two. */
export function splitList(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '[' || c === '(') depth++
    else if ((c === ']' || c === ')') && depth > 0) depth--
    else if (c === ';' && depth === 0) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out.map((part) => part.trim()).filter(Boolean)
}

/** A credit's names: GCD's square brackets, for a name that isn't printed on the comic, are dropped. */
export function creditNames(text: string): string[] {
  return splitList(text)
    .map((name) => name.replace(/^\[(.*)\]$/s, '$1').trim())
    .filter((name) => name && !PLACEHOLDER.test(name))
}

/** Each once, in the order first seen, ignoring case. */
export function unique(items: string[]): string[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = item.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export type Role = 'writer' | 'penciller' | 'inker' | 'colorist' | 'letterer' | 'editor'

/** What a GCD credit type, such as "script, pencils, and inks", says someone did. */
export function rolesOf(creditType: string): Role[] {
  const t = creditType.toLowerCase()
  const roles: [RegExp, Role][] = [
    [/script/, 'writer'],
    [/pencils|painting/, 'penciller'],
    [/inks/, 'inker'],
    [/colors/, 'colorist'],
    [/letters/, 'letterer'],
    [/editing/, 'editor'],
  ]
  return roles.filter(([pattern]) => pattern.test(t)).map(([, role]) => role)
}

export interface Credit {
  role: Role
  name: string
}

export interface StoryRow {
  /** GCD's name for the kind of story, such as "comic story" or "cover". */
  type: string
  title: string
  genre: string
  synopsis: string
  credits: Credit[]
  /** Characters and groups, as GCD lists them. */
  characters: string[]
}

const baseName = (character: string) => character.replace(/\s*[[(].*$/, '').trim().toLowerCase()

/** The characters GCD lists with the story, then any its older text adds, such as "Jack Sr. (dies)". */
export function withListed(listed: string[], fromText: string[]): string[] {
  const known = new Set(listed.map(baseName))
  return [...listed, ...fromText.filter((c) => !known.has(baseName(c)))]
}

const joined = (items: string[]) => unique(items).join('; ')

/** `issueEditors` are the names GCD gives for the whole issue. */
export function buildDetails(issueEditors: string[], stories: StoryRow[]): IssueDetails {
  const comics = stories.filter((s) => s.type === 'comic story')
  const covers = stories.filter((s) => s.type === 'cover')
  const by = (role: Role, from: StoryRow[]) => from.flatMap((s) => s.credits.filter((c) => c.role === role).map((c) => c.name))
  const synopsis = comics
    .map((s) => s.synopsis.trim())
    .filter(Boolean)
    .join('\n\n')
  return {
    'Story titles': joined(comics.map((s) => s.title.trim()).filter(Boolean)),
    Writers: joined(by('writer', comics)),
    Pencillers: joined(by('penciller', comics)),
    Inkers: joined(by('inker', comics)),
    Colorists: joined(by('colorist', comics)),
    Letterers: joined(by('letterer', comics)),
    Editors: joined([...issueEditors, ...by('editor', comics)]),
    'Cover artists': joined([...by('penciller', covers), ...by('inker', covers)]),
    Characters: joined(comics.flatMap((s) => s.characters)),
    Genre: joined(comics.flatMap((s) => splitList(s.genre))),
    Synopsis: synopsis.length > MAX_SYNOPSIS ? `${synopsis.slice(0, MAX_SYNOPSIS).trimEnd()}…` : synopsis,
  }
}

type Rows = Record<string, string | number | null>[]

/**
 * The issue's details, or null if GCD has no such issue. GCD keeps credits and characters in tables
 * of their own, and older entries only in the story's text, so both are read.
 *
 * A credit's `creator_id` and a story's `character_id` are ids of a name, in the `_name_detail`
 * tables, and not of the creator or character: joined to those, they give someone else.
 */
export function readDetails(db: Db, id: number): IssueDetails | null {
  const text = (value: unknown) => (value === null || value === undefined ? '' : String(value))
  const ask = (sql: string) => db.prepare(sql).all(id) as Rows
  const issue = ask('select editing from gcd_issue where id = ? and deleted = 0')
  if (!issue.length) return null

  const stories = ask(
    `select s.id, t.name as type, s.title, s.genre, s.synopsis, s.script, s.pencils, s.inks, s.colors, s.letters,
            s.editing, s.characters
       from gcd_story s join gcd_story_type t on t.id = s.type_id
      where s.issue_id = ? and s.deleted = 0 order by s.sequence_number`,
  )
  const credits = ask(
    `select c.story_id, t.name as type, coalesce(nullif(gc.gcd_official_name, ''), c.credit_name) as name
       from gcd_story_credit c
       join gcd_credit_type t on t.id = c.credit_type_id
       left join gcd_creator_name_detail nd on nd.id = c.creator_id
       left join gcd_creator gc on gc.id = nd.creator_id
      where c.deleted = 0 and c.story_id in (select id from gcd_story where issue_id = ? and deleted = 0)`,
  )
  const characters = ask(
    `select sc.story_id, ch.name
       from gcd_story_character sc join gcd_character_name_detail ch on ch.id = sc.character_id
      where sc.deleted = 0 and sc.story_id in (select id from gcd_story where issue_id = ? and deleted = 0)
      order by sc.id`,
  )
  const groups = ask(
    `select g.story_id, n.name
       from gcd_group_character g join gcd_group_name_detail n on n.id = g.group_name_id
      where g.story_id in (select id from gcd_story where issue_id = ? and deleted = 0)
      order by g.id`,
  )
  const issueCredits = ask(
    `select c.credit_type_id, t.name as type, coalesce(nullif(gc.gcd_official_name, ''), c.credit_name) as name
       from gcd_issue_credit c
       join gcd_credit_type t on t.id = c.credit_type_id
       left join gcd_creator_name_detail nd on nd.id = c.creator_id
       left join gcd_creator gc on gc.id = nd.creator_id
      where c.deleted = 0 and c.issue_id = ?`,
  )

  const rows: StoryRow[] = stories.map((s) => {
    const own = credits
      .filter((c) => c.story_id === s.id)
      .flatMap((c) => rolesOf(text(c.type)).map((role) => ({ role, name: text(c.name).trim() })))
    const legacy: Credit[] = [
      ...creditNames(text(s.script)).map((name) => ({ role: 'writer' as const, name })),
      ...creditNames(text(s.pencils)).map((name) => ({ role: 'penciller' as const, name })),
      ...creditNames(text(s.inks)).map((name) => ({ role: 'inker' as const, name })),
      ...creditNames(text(s.colors)).map((name) => ({ role: 'colorist' as const, name })),
      ...creditNames(text(s.letters)).map((name) => ({ role: 'letterer' as const, name })),
      ...creditNames(text(s.editing)).map((name) => ({ role: 'editor' as const, name })),
    ]
    const names = [...characters, ...groups].filter((c) => c.story_id === s.id).map((c) => text(c.name).trim())
    return {
      type: text(s.type),
      title: text(s.title),
      genre: text(s.genre),
      synopsis: text(s.synopsis),
      credits: [...own.filter((c) => c.name), ...legacy],
      characters: withListed(names.filter(Boolean), splitList(text(s.characters)).filter((c) => !PLACEHOLDER.test(c))),
    }
  })
  const editors = [
    ...issueCredits.filter((c) => rolesOf(text(c.type)).includes('editor')).map((c) => text(c.name).trim()),
    ...creditNames(text(issue[0]!.editing)),
  ].filter(Boolean)
  return buildDetails(editors, rows)
}
