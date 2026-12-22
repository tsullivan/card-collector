import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { buildDetails, creditNames, DETAIL_COLUMNS, MAX_SYNOPSIS, readDetails, rolesOf, splitList, withListed } from './details.ts'
import type { StoryRow } from './details.ts'

describe('splitList', () => {
  it('splits on semicolons outside brackets', () => {
    expect(splitList('Avengers [Thor; Iron Man]; Hulk (as Bruce; Banner) ; ')).toEqual(['Avengers [Thor; Iron Man]', 'Hulk (as Bruce; Banner)'])
    expect(splitList('')).toEqual([])
  })
})

describe('creditNames', () => {
  it('drops unknown credits and the brackets of a name not printed on the comic', () => {
    expect(creditNames('Stan Lee; [Jack Kirby]; ?; typeset; none')).toEqual(['Stan Lee', 'Jack Kirby'])
    expect(creditNames('?')).toEqual([])
  })
})

describe('rolesOf', () => {
  it('reads what a credit type says someone did', () => {
    expect(rolesOf('script')).toEqual(['writer'])
    expect(rolesOf('script, pencils, and inks')).toEqual(['writer', 'penciller', 'inker'])
    expect(rolesOf('pencils, inks and colors')).toEqual(['penciller', 'inker', 'colorist'])
    expect(rolesOf('painting')).toEqual(['penciller'])
    expect(rolesOf('editing')).toEqual(['editor'])
    expect(rolesOf('reprint notes')).toEqual([])
  })
})

describe('withListed', () => {
  it('adds what the text names that the list lacks, not twice', () => {
    expect(withListed(['Hulk', 'Thor'], ['hulk (dies)', 'Jack Sr. (introduction)'])).toEqual(['Hulk', 'Thor', 'Jack Sr. (introduction)'])
  })
})

const story = (over: Partial<StoryRow>): StoryRow => ({ type: 'comic story', title: '', genre: '', synopsis: '', credits: [], characters: [], ...over })

describe('buildDetails', () => {
  it('has every column, empty when GCD has nothing', () => {
    const details = buildDetails([], [])
    expect(Object.keys(details)).toEqual([...DETAIL_COLUMNS])
    expect(Object.values(details).every((v) => v === '')).toBe(true)
  })

  it('gathers credits from the comic stories, and the cover artist from the cover', () => {
    const details = buildDetails(['Tom DeFalco'], [
      story({ type: 'cover', credits: [{ role: 'penciller', name: 'Todd McFarlane' }, { role: 'inker', name: 'Todd McFarlane' }, { role: 'colorist', name: 'Someone' }] }),
      story({
        title: 'Venom',
        genre: 'superhero; horror',
        synopsis: 'Spider-Man fights.',
        credits: [{ role: 'writer', name: 'David Michelinie' }, { role: 'editor', name: 'tom defalco' }, { role: 'editor', name: 'Jim Salicrup' }],
        characters: ['Venom', 'Spider-Man'],
      }),
      story({ type: 'advertisement', title: 'Buy now', credits: [{ role: 'writer', name: 'An Ad Writer' }] }),
      story({ title: 'Back-up', synopsis: 'More.', credits: [{ role: 'writer', name: 'David Michelinie' }], characters: ['Venom'] }),
    ])
    expect(details).toMatchObject({
      'Story titles': 'Venom; Back-up',
      Writers: 'David Michelinie',
      Editors: 'Tom DeFalco; Jim Salicrup',
      'Cover artists': 'Todd McFarlane',
      Colorists: '',
      Characters: 'Venom; Spider-Man',
      Genre: 'superhero; horror',
      Synopsis: 'Spider-Man fights.\n\nMore.',
    })
  })

  it('cuts a very long synopsis', () => {
    const details = buildDetails([], [story({ synopsis: 'x'.repeat(MAX_SYNOPSIS + 500) })])
    expect(details.Synopsis).toHaveLength(MAX_SYNOPSIS + 1)
    expect(details.Synopsis.endsWith('…')).toBe(true)
  })
})

function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    create table gcd_issue (id integer primary key, editing text, deleted integer default 0);
    create table gcd_story_type (id integer primary key, name text);
    create table gcd_story (id integer primary key, issue_id integer, type_id integer, sequence_number integer, title text, genre text,
      synopsis text, script text, pencils text, inks text, colors text, letters text, editing text, characters text, deleted integer default 0);
    create table gcd_credit_type (id integer primary key, name text);
    create table gcd_creator (id integer primary key, gcd_official_name text);
    create table gcd_creator_name_detail (id integer primary key, name text, creator_id integer);
    create table gcd_story_credit (id integer primary key, story_id integer, credit_type_id integer, creator_id integer, credit_name text, deleted integer default 0);
    create table gcd_issue_credit (id integer primary key, issue_id integer, credit_type_id integer, creator_id integer, credit_name text, deleted integer default 0);
    create table gcd_character (id integer primary key, name text);
    create table gcd_character_name_detail (id integer primary key, name text, character_id integer);
    create table gcd_story_character (id integer primary key, story_id integer, character_id integer, deleted integer default 0);
    create table gcd_group_name_detail (id integer primary key, name text);
    create table gcd_group_character (id integer primary key, story_id integer, group_name_id integer);
    insert into gcd_story_type values (1, 'comic story'), (2, 'cover');
    insert into gcd_credit_type values (1, 'script'), (2, 'pencils and inks'), (3, 'editing');
    -- Credits and characters give a name's id, 11 and up here, which in GCD is also someone else's id.
    insert into gcd_creator values (1, 'David Michelinie'), (2, 'Todd McFarlane'), (3, 'Tom DeFalco'),
      (11, 'Wrong Writer'), (12, 'Wrong Artist'), (13, 'Wrong Editor');
    insert into gcd_creator_name_detail values (11, 'Dave Michelinie', 1), (12, 'Todd McFarlane', 2), (13, 'Tom DeFalco', 3);
    insert into gcd_issue values (5, 'Old Editor', 0), (6, '', 1);
    insert into gcd_story values (50, 5, 2, 0, '', '', '', '', '', '', '', '', '', '', 0);
    insert into gcd_story values (51, 5, 1, 1, 'Venom', 'superhero', 'A story.', '', '', '', '', '', '', 'Jack Sr. (dies)', 0);
    insert into gcd_story values (52, 5, 1, 2, 'Deleted', '', '', 'Nobody', '', '', '', '', '', '', 1);
    insert into gcd_story_credit values (1, 51, 1, 11, '', 0), (2, 50, 2, 12, '', 0), (3, 51, 2, 12, '', 0), (4, 51, 1, null, 'A Name', 0), (5, 51, 1, 13, '', 1);
    insert into gcd_issue_credit values (1, 5, 3, 13, '', 0);
    insert into gcd_character values (1, 'Venom'), (2, 'Spider-Man'), (11, 'Wrong Villain'), (12, 'Wrong Hero');
    insert into gcd_character_name_detail values (11, 'Venom', 1), (12, 'Spider-Man', 2);
    insert into gcd_story_character values (1, 51, 11, 0), (2, 51, 12, 0), (3, 51, 12, 1);
    insert into gcd_group_name_detail values (1, 'Avengers');
    insert into gcd_group_character values (1, 51, 1);
  `)
  return db
}

describe('readDetails', () => {
  it('reads credits and characters from GCD’s tables, and the older text', () => {
    expect(readDetails(database(), 5)).toEqual({
      'Story titles': 'Venom',
      Writers: 'David Michelinie; A Name',
      Pencillers: 'Todd McFarlane',
      Inkers: 'Todd McFarlane',
      Colorists: '',
      Letterers: '',
      Editors: 'Tom DeFalco; Old Editor',
      'Cover artists': 'Todd McFarlane',
      Characters: 'Venom; Spider-Man; Avengers; Jack Sr. (dies)',
      Genre: 'superhero',
      Synopsis: 'A story.',
    })
  })

  it('is null for an issue GCD lacks or has deleted', () => {
    expect(readDetails(database(), 6)).toBeNull()
    expect(readDetails(database(), 99)).toBeNull()
  })
})
