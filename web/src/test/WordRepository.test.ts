import { IDBFactory } from 'fake-indexeddb'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { loadSampleWords } from '@/data/sampleWords'
import { SAMPLE_WORDS } from '@/test/fixtures/sampleWords'
import { openDB } from '@/services/db'
import {
  addWord,
  archiveWord,
  getArchivedWords,
  unarchiveWord,
  getIdsBySpelling,
  daysUntilPurge,
  deleteWordPermanently,
  getTrashedWords,
  getWord,
  getWords,
  getWordsForExport,
  mergeWords,
  replaceWords,
  restoreWord,
  returnToList,
  SEEDED_MARKER_ID,
  trashWord,
  updateWord,
} from '@/services/WordRepository'
import { parseWordFile, serializeWords } from '@/services/WordTransfer'
import type { Word } from '@/types/word'

const makeWord = (id: string, word: string, extra: Partial<Word> = {}): Word => ({
  id,
  word,
  meaning: `${word} の意味`,
  phonetic: '',
  sentences: [{ id: `${id}-s`, english: `${word} sentence.`, japanese: '例文', category: '一般' }],
  ...extra,
})

async function store(...words: Word[]) {
  const db = await openDB()
  const tx = db.transaction('words', 'readwrite')
  words.forEach((w) => tx.objectStore('words').put(w))
  await new Promise((resolve) => { tx.oncomplete = resolve })
  db.close()
}

// Trashed one day ago: a fixed date would age past TRASH_RETENTION_DAYS and be purged.
const TRASHED_AT = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

describe('WordRepository', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.mocked(loadSampleWords).mockClear()
  })

  describe('getWords', () => {
    it('seeds the sample words into an empty store', async () => {
      const words = await getWords()
      expect(words).toHaveLength(SAMPLE_WORDS.length)
      expect(words.map((w) => w.id).sort()).toEqual(SAMPLE_WORDS.map((w) => w.id).sort())
    })

    it('returns stored words instead of the samples once any exist', async () => {
      await store(makeWord('a', 'apple'))
      await expect(getWords()).resolves.toEqual([makeWord('a', 'apple')])
    })

    it('does not load the samples for a store that already holds words', async () => {
      await store(makeWord('a', 'apple'))
      await getWords()
      expect(loadSampleWords).not.toHaveBeenCalled()
    })

    it('loads the samples once, not on every read', async () => {
      await getWords()
      await getWords()
      expect(loadSampleWords).toHaveBeenCalledTimes(1)
    })

    it('does not bring the samples back on a later read', async () => {
      await store(makeWord('a', 'apple'))
      await getWords()
      await expect(getWords()).resolves.toHaveLength(1)
    })

    it('sorts alphabetically regardless of case', async () => {
      await store(makeWord('1', 'cherry'), makeWord('2', 'Banana'), makeWord('3', 'apple'))
      const words = await getWords()
      expect(words.map((w) => w.word)).toEqual(['apple', 'Banana', 'cherry'])
    })

    it('leaves out deleted and archived words', async () => {
      await store(
        makeWord('a', 'active'),
        makeWord('d', 'deleted', { deletedAt: '2026-11-01T00:00:00.000Z' }),
        makeWord('r', 'archived', { archivedAt: '2026-11-01T00:00:00.000Z' }),
      )
      const words = await getWords()
      expect(words.map((w) => w.word)).toEqual(['active'])
    })

    it('returns an empty list when every stored word is hidden', async () => {
      await store(makeWord('d', 'deleted', { deletedAt: '2026-11-01T00:00:00.000Z' }))
      await expect(getWords()).resolves.toEqual([])
    })

    it('does not duplicate the samples when reads race on first load', async () => {
      await Promise.all([getWords(), getWords(), getWord(SAMPLE_WORDS[0].id)])
      await expect(getWords()).resolves.toHaveLength(SAMPLE_WORDS.length)
    })

    it('ignores records written by the PoC screen, which have no sentences', async () => {
      const poc = { id: 'purge-test-1', word: 'poc', meaning: 'x', status: 'active', deleted_at: null }
      await store(makeWord('a', 'apple'), poc as unknown as Word)
      const words = await getWords()
      expect(words.map((w) => w.word)).toEqual(['apple'])
      await expect(getWord('purge-test-1')).resolves.toBeNull()
    })

    it('seeds the samples when the store holds only PoC records', async () => {
      await store({ id: 'purge-test-1', word: 'poc', meaning: 'x' } as unknown as Word)
      await expect(getWords()).resolves.toHaveLength(SAMPLE_WORDS.length)
    })

    it('does not seed again once the list has been emptied', async () => {
      await getWords()
      const db = await openDB()
      const tx = db.transaction('words', 'readwrite')
      SAMPLE_WORDS.forEach((w) => tx.objectStore('words').delete(w.id))
      await new Promise((resolve) => { tx.oncomplete = resolve })
      db.close()
      await expect(getWords()).resolves.toEqual([])
    })

    it('marks a store that already held words as seeded without adding samples', async () => {
      await store(makeWord('a', 'apple'))
      await getWords()
      const db = await openDB()
      const marker = await new Promise((resolve) => {
        const req = db.transaction('words').objectStore('words').get(SEEDED_MARKER_ID)
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      expect(marker).toBeDefined()
      await expect(getWords()).resolves.toHaveLength(1)
    })

    it('ignores a word whose sentences are malformed', async () => {
      await store(makeWord('a', 'apple'), makeWord('b', 'broken', { sentences: [{ id: 'x' }] as unknown as Word['sentences'] }))
      const words = await getWords()
      expect(words.map((w) => w.word)).toEqual(['apple'])
    })

    it('rejects when the database cannot be opened', async () => {
      vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
      await expect(getWords()).rejects.toThrow('blocked')
    })
  })

  describe('getWord', () => {
    it('finds a sample word on a first load straight to its page', async () => {
      const word = await getWord(SAMPLE_WORDS[0].id)
      expect(word?.word).toBe(SAMPLE_WORDS[0].word)
      expect(word?.sentences).toHaveLength(SAMPLE_WORDS[0].sentences.length)
    })

    it('resolves null for an unknown id', async () => {
      await expect(getWord('missing')).resolves.toBeNull()
    })
  })

  describe('getWordsForExport', () => {
    it('includes archived words and leaves out trashed ones', async () => {
      await store(
        makeWord('a', 'active'),
        makeWord('r', 'archived', { archivedAt: TRASHED_AT }),
        makeWord('d', 'trashed', { deletedAt: TRASHED_AT }),
      )
      const words = await getWordsForExport()
      expect(words.map((w) => w.word)).toEqual(['active', 'archived'])
    })
  })

  describe('mergeWords', () => {
    it('adds new words and keeps existing ones', async () => {
      await store(makeWord('a', 'apple'))
      await expect(mergeWords([makeWord('b', 'banana')])).resolves.toEqual({ added: 1, skipped: 0, duplicates: 0, hidden: 0 })
      const words = await getWords()
      expect(words.map((w) => w.word)).toEqual(['apple', 'banana'])
    })

    it('skips an id that already exists without overwriting it', async () => {
      await store(makeWord('a', 'apple'))
      await expect(mergeWords([makeWord('a', 'changed')])).resolves.toEqual({ added: 0, skipped: 1, duplicates: 0, hidden: 0 })
      expect((await getWord('a'))?.word).toBe('apple')
    })

    it('also skips an id that is in the trash', async () => {
      await store(makeWord('a', 'apple'), makeWord('d', 'trashed', { deletedAt: TRASHED_AT }))
      await expect(mergeWords([makeWord('d', 'back')])).resolves.toEqual({ added: 0, skipped: 1, duplicates: 0, hidden: 0 })
    })

    it('counts a repeated id in the file once', async () => {
      await store(makeWord('a', 'apple'))
      const result = await mergeWords([makeWord('b', 'one'), makeWord('b', 'two')])
      expect(result).toEqual({ added: 1, skipped: 0, duplicates: 1, hidden: 0 })
    })

    it('treats ids that differ only in case as the same word', async () => {
      await store(makeWord('abcdef01-0000-4000-8000-000000000001', 'apple'))
      const result = await mergeWords([makeWord('ABCDEF01-0000-4000-8000-000000000001', 'again')])
      expect(result).toEqual({ added: 0, skipped: 1, duplicates: 0, hidden: 0 })
    })

    it('counts added words the list will not show', async () => {
      await store(makeWord('a', 'apple'))
      const result = await mergeWords([
        makeWord('b', 'banana'),
        makeWord('r', 'archived', { archivedAt: TRASHED_AT }),
        makeWord('d', 'trashed', { deletedAt: TRASHED_AT }),
      ])
      expect(result).toEqual({ added: 3, skipped: 0, duplicates: 0, hidden: 2 })
    })

    it('does not add the samples when importing into a fresh store', async () => {
      await mergeWords([makeWord('a', 'apple')])
      await expect(getWords()).resolves.toHaveLength(1)
    })
  })

  describe('replaceWords', () => {
    it('removes active and archived words', async () => {
      await store(makeWord('a', 'apple'), makeWord('r', 'archived', { archivedAt: TRASHED_AT }))
      await replaceWords([makeWord('b', 'banana')])
      await expect(getWordsForExport()).resolves.toEqual([makeWord('b', 'banana')])
      await expect(getWord('r')).resolves.toBeNull()
    })

    it('keeps trashed words', async () => {
      await store(makeWord('d', 'trashed', { deletedAt: TRASHED_AT }))
      await replaceWords([makeWord('b', 'banana')])
      expect((await getWord('d'))?.word).toBe('trashed')
    })

    it('drops a trashed word whose id is in the file', async () => {
      await store(makeWord('d', 'trashed', { deletedAt: TRASHED_AT }))
      await replaceWords([makeWord('d', 'restored')])
      const word = await getWord('d')
      expect(word?.word).toBe('restored')
      expect(word?.deletedAt).toBeUndefined()
    })

    it('reports the number of words stored, counting a repeated id once', async () => {
      const result = await replaceWords([
        makeWord('b', 'one'),
        makeWord('b', 'two'),
        makeWord('r', 'archived', { archivedAt: TRASHED_AT }),
      ])
      expect(result).toEqual({ stored: 2, hidden: 1 })
      expect((await getWord('b'))?.word).toBe('two')
    })

    it('drops a trashed word whose id differs only in case', async () => {
      await store(makeWord('abcdef01-0000-4000-8000-000000000001', 'trashed', { deletedAt: TRASHED_AT }))
      await replaceWords([makeWord('ABCDEF01-0000-4000-8000-000000000001', 'restored')])
      await expect(getWord('abcdef01-0000-4000-8000-000000000001')).resolves.toBeNull()
    })

    it('does not bring the samples back after replacing', async () => {
      await getWords()
      await replaceWords([makeWord('b', 'banana')])
      await expect(getWords()).resolves.toEqual([makeWord('b', 'banana')])
    })

    it('removes records written by the PoC screen', async () => {
      const poc = { id: 'purge-test-1', word: 'poc', meaning: 'x', status: 'deleted', deleted_at: TRASHED_AT }
      await store(poc as unknown as Word)
      await replaceWords([makeWord('b', 'banana')])
      const db = await openDB()
      const left = await new Promise((resolve) => {
        const req = db.transaction('words').objectStore('words').get('purge-test-1')
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      expect(left).toBeUndefined()
    })

    it('changes nothing when the write fails', async () => {
      await store(makeWord('a', 'apple'))
      const bad = { ...makeWord('b', 'banana'), id: undefined } as unknown as Word
      await expect(replaceWords([makeWord('c', 'cherry'), bad])).rejects.toBeDefined()
      const words = await getWords()
      expect(words.map((w) => w.word)).toEqual(['apple'])
    })
  })

  describe('archive', () => {
    const NOW = Date.parse('2026-11-10T12:00:00.000Z')

    it('archives a word, hiding it from the list but keeping it in the export', async () => {
      await store(makeWord('a', 'apple'), makeWord('b', 'banana'))
      await archiveWord('a', new Date(NOW))
      expect((await getWords()).map((w) => w.word)).toEqual(['banana'])
      expect((await getWordsForExport()).map((w) => w.word)).toEqual(['apple', 'banana'])
      expect((await getWord('a'))?.archivedAt).toBe('2026-11-10T12:00:00.000Z')
    })

    it('unarchives a word back to the list', async () => {
      await store(makeWord('a', 'apple', { archivedAt: TRASHED_AT }))
      await unarchiveWord('a')
      expect((await getWords()).map((w) => w.word)).toEqual(['apple'])
      expect(await getWord('a')).not.toHaveProperty('archivedAt')
    })

    it('ignores an unknown id', async () => {
      await store(makeWord('a', 'apple'))
      await expect(archiveWord('missing')).resolves.toBeUndefined()
      await expect(unarchiveWord('missing')).resolves.toBeUndefined()
      expect((await getWords()).map((w) => w.word)).toEqual(['apple'])
    })

    it('lists archived words newest first, leaving out active and trashed ones', async () => {
      await store(
        makeWord('a', 'active'),
        makeWord('o', 'older', { archivedAt: '2026-11-01T00:00:00.000Z' }),
        makeWord('n', 'newer', { archivedAt: '2026-11-05T00:00:00.000Z' }),
        makeWord('t', 'trashed', { archivedAt: '2026-11-06T00:00:00.000Z', deletedAt: TRASHED_AT }),
      )
      expect((await getArchivedWords()).map((w) => w.word)).toEqual(['newer', 'older'])
    })

    it('puts a word that is both archived and trashed back on the list', async () => {
      await store(makeWord('a', 'apple', { archivedAt: TRASHED_AT, deletedAt: TRASHED_AT }))
      await returnToList('a')
      expect((await getWords()).map((w) => w.word)).toEqual(['apple'])
      expect(await getWord('a')).not.toHaveProperty('archivedAt')
      expect(await getWord('a')).not.toHaveProperty('deletedAt')
    })

    it('returns an archived word to the archive when it is restored from the trash', async () => {
      await store(makeWord('a', 'apple', { archivedAt: TRASHED_AT }))
      await trashWord('a', new Date(NOW))
      expect(await getArchivedWords()).toEqual([])
      await restoreWord('a')
      expect((await getArchivedWords()).map((w) => w.word)).toEqual(['apple'])
      expect(await getWords()).toEqual([])
    })
  })

  describe('trash', () => {
    const DAY = 24 * 60 * 60 * 1000
    const NOW = Date.parse('2026-11-10T12:00:00.000Z')

    it('moves a word to the trash, hiding it from the list and the export', async () => {
      await store(makeWord('a', 'apple'), makeWord('b', 'banana'))
      await trashWord('a', new Date(NOW))
      expect((await getWords()).map((w) => w.word)).toEqual(['banana'])
      expect((await getWordsForExport()).map((w) => w.word)).toEqual(['banana'])
      expect((await getWord('a'))?.deletedAt).toBe('2026-11-10T12:00:00.000Z')
    })

    it('restores a word to the list', async () => {
      await store(makeWord('a', 'apple', { deletedAt: TRASHED_AT }))
      await restoreWord('a')
      expect((await getWords()).map((w) => w.word)).toEqual(['apple'])
      expect(await getWord('a')).not.toHaveProperty('deletedAt')
    })

    it('deletes a word permanently', async () => {
      await store(makeWord('a', 'apple', { deletedAt: TRASHED_AT }), makeWord('b', 'banana'))
      await deleteWordPermanently('a')
      await expect(getWord('a')).resolves.toBeNull()
      expect((await getWords()).map((w) => w.word)).toEqual(['banana'])
    })

    it('ignores an unknown id', async () => {
      await store(makeWord('a', 'apple'))
      await expect(trashWord('missing')).resolves.toBeUndefined()
      await expect(restoreWord('missing')).resolves.toBeUndefined()
      await expect(deleteWordPermanently('missing')).resolves.toBeUndefined()
      expect((await getWords()).map((w) => w.word)).toEqual(['apple'])
    })

    it('lists trashed words newest first, without active ones', async () => {
      await store(
        makeWord('a', 'active'),
        makeWord('o', 'older', { deletedAt: new Date(NOW - 2 * DAY).toISOString() }),
        makeWord('n', 'newer', { deletedAt: new Date(NOW - DAY).toISOString() }),
      )
      const trashed = await getTrashedWords(NOW)
      expect(trashed.map((w) => w.word)).toEqual(['newer', 'older'])
    })

    it('purges a word once it has been in the trash for 10 days, keeping one just under', async () => {
      await store(
        makeWord('e', 'expired', { deletedAt: new Date(NOW - 10 * DAY).toISOString() }),
        makeWord('k', 'kept', { deletedAt: new Date(NOW - 10 * DAY + 1).toISOString() }),
      )
      const trashed = await getTrashedWords(NOW)
      expect(trashed.map((w) => w.word)).toEqual(['kept'])
      await expect(getWord('e')).resolves.toBeNull()
    })

    it('orders by time, not by how the date string is written', async () => {
      await store(
        makeWord('o', 'older', { deletedAt: '2026-11-09T01:00:00+09:00' }),
        makeWord('n', 'newer', { deletedAt: '2026-11-08T20:00:00.000Z' }),
      )
      const trashed = await getTrashedWords(NOW)
      expect(trashed.map((w) => w.word)).toEqual(['newer', 'older'])
    })

    it('lets a merge bring back an id whose trash entry has expired', async () => {
      await store(makeWord('e', 'expired', { deletedAt: new Date(NOW - 11 * DAY).toISOString() }))
      const result = await mergeWords([makeWord('e', 'imported')], NOW)
      expect(result).toEqual({ added: 1, skipped: 0, duplicates: 0, hidden: 0 })
      const word = await getWord('e')
      expect(word?.word).toBe('imported')
      expect(word?.deletedAt).toBeUndefined()
    })

    it('still skips an id that is in the trash and not yet expired', async () => {
      await store(makeWord('t', 'trashed', { deletedAt: new Date(NOW - DAY).toISOString() }))
      await expect(mergeWords([makeWord('t', 'imported')], NOW)).resolves.toMatchObject({ added: 0, skipped: 1 })
    })

    it('drops expired trash when replacing', async () => {
      await store(
        makeWord('e', 'expired', { deletedAt: new Date(NOW - 11 * DAY).toISOString() }),
        makeWord('t', 'trashed', { deletedAt: new Date(NOW - DAY).toISOString() }),
      )
      await replaceWords([makeWord('b', 'banana')], NOW)
      await expect(getWord('e')).resolves.toBeNull()
      expect((await getWord('t'))?.word).toBe('trashed')
    })

    it('returns an empty trash when nothing is deleted', async () => {
      await store(makeWord('a', 'apple'))
      await expect(getTrashedWords(NOW)).resolves.toEqual([])
    })

    it.each([
      ['just trashed', 0, 10],
      ['one hour in', 1 / 24, 10],
      ['nine and a half days in', 9.5, 1],
      ['exactly ten days in', 10, 0],
    ])('counts days left until purge when %s', (_, daysAgo, left) => {
      const deletedAt = new Date(NOW - daysAgo * DAY).toISOString()
      expect(daysUntilPurge(deletedAt, NOW)).toBe(left)
    })
  })

  describe('addWord', () => {
    const input = {
      word: 'apple',
      meaning: 'りんご',
      phonetic: '',
      sentences: [
        { english: 'I ate an apple.', japanese: 'りんごを食べた。', category: '' },
        { english: 'Apples are red.', japanese: 'りんごは赤い。', category: '色' },
      ],
    }

    it('stores a new word that the list then shows', async () => {
      await store(makeWord('b', 'banana'))
      const word = await addWord(input, new Date('2026-11-10T12:00:00.000Z'))
      expect(word).toMatchObject({ ...input, sentences: input.sentences.map((s) => expect.objectContaining(s)) })
      expect(word.createdAt).toBe('2026-11-10T12:00:00.000Z')
      expect(word.isFavorite).toBe(false)
      expect((await getWords()).map((w) => w.word)).toEqual(['apple', 'banana'])
      await expect(getWord(word.id)).resolves.toEqual(word)
    })

    it('gives the word and each sentence its own uppercase UUID', async () => {
      const word = await addWord(input)
      const ids = [word.id, ...word.sentences.map((s) => s.id)]
      expect(ids.every((id) => /^[0-9A-F-]{36}$/.test(id))).toBe(true)
      expect(new Set(ids).size).toBe(3)
    })

    it('accepts a word with no sentences', async () => {
      const word = await addWord({ ...input, sentences: [] })
      expect((await getWord(word.id))?.sentences).toEqual([])
    })

    it('leaves the samples out when the first thing done is adding a word', async () => {
      await addWord(input)
      expect((await getWords()).map((w) => w.word)).toEqual(['apple'])
    })

    it('maps spellings of active and archived words to their ids, leaving out trashed ones', async () => {
      await store(
        makeWord('a', 'Apple'),
        makeWord('r', 'archived', { archivedAt: TRASHED_AT }),
        makeWord('d', 'trashed', { deletedAt: TRASHED_AT }),
      )
      await store(makeWord('a2', 'APPLE'))
      await expect(getIdsBySpelling()).resolves.toEqual(new Map([['apple', ['a', 'a2']], ['archived', ['r']]]))
    })

    it('survives an export and re-import with nothing added', async () => {
      await addWord(input)
      const exported = parseWordFile(serializeWords(await getWordsForExport()))
      await expect(mergeWords(exported)).resolves.toMatchObject({ added: 0 })
    })
  })

  describe('updateWord', () => {
    const stored = makeWord('A', 'aple', {
      createdAt: '2026-11-01T00:00:00.000Z',
      archivedAt: TRASHED_AT,
      isFavorite: true,
      sentences: [
        { id: 'S1', english: 'An aple.', japanese: 'りんご。', category: '' },
        { id: 'S2', english: 'Removed.', japanese: '消す。', category: '' },
      ],
    })

    it('changes the text and keeps the id, dates, favorite, and kept sentence ids', async () => {
      await store(stored)
      await updateWord('A', {
        word: 'apple',
        meaning: 'りんご',
        phonetic: 'ˈæp.əl',
        sentences: [
          { id: 'S1', english: 'An apple.', japanese: 'りんご。', category: '果物' },
          { english: 'Added.', japanese: '追加。', category: '' },
        ],
      })
      const word = await getWord('A')
      expect(word).toMatchObject({
        id: 'A',
        word: 'apple',
        meaning: 'りんご',
        phonetic: 'ˈæp.əl',
        createdAt: '2026-11-01T00:00:00.000Z',
        archivedAt: TRASHED_AT,
        isFavorite: true,
      })
      expect(word?.sentences.map((s) => s.english)).toEqual(['An apple.', 'Added.'])
      expect(word?.sentences[0]).toEqual({ id: 'S1', english: 'An apple.', japanese: 'りんご。', category: '果物' })
      expect(word?.sentences[1].id).toMatch(/^[0-9A-F-]{36}$/)
    })

    it('rejects an id that is not stored, changing nothing', async () => {
      await store(stored)
      await expect(updateWord('missing', { word: 'x', meaning: 'y', phonetic: '', sentences: [] })).rejects.toThrow()
      expect((await getWord('A'))?.word).toBe('aple')
    })
  })

  describe('export and re-import', () => {
    const ids = (words: Word[]) => words.map((w) => w.id.toUpperCase()).sort()

    beforeEach(async () => {
      await store(
        makeWord('abcdef01-0000-4000-8000-000000000001', 'lowercase id', { sentences: [] }),
        makeWord('ABCDEF02-0000-4000-8000-000000000002', 'archived', { archivedAt: TRASHED_AT, sentences: [] }),
        makeWord('ABCDEF03-0000-4000-8000-000000000003', 'trashed', { deletedAt: TRASHED_AT, sentences: [] }),
      )
    })

    it('adds nothing when merging an export back in', async () => {
      const exported = parseWordFile(serializeWords(await getWordsForExport()))
      await expect(mergeWords(exported)).resolves.toMatchObject({ added: 0, skipped: 2 })
      expect(ids(await getWordsForExport())).toEqual(ids(exported))
    })

    it('keeps the same words when replacing with an export', async () => {
      const before = await getWordsForExport()
      const exported = parseWordFile(serializeWords(before))
      await expect(replaceWords(exported)).resolves.toEqual({ stored: 2, hidden: 1 })
      expect(ids(await getWordsForExport())).toEqual(ids(before))
      expect((await getWord('ABCDEF03-0000-4000-8000-000000000003'))?.word).toBe('trashed')
    })

    it('exports nothing from a store with only the trash and PoC records', async () => {
      const db = await openDB()
      const tx = db.transaction('words', 'readwrite')
      tx.objectStore('words').clear()
      tx.objectStore('words').put(makeWord('ABCDEF03-0000-4000-8000-000000000003', 'trashed', { deletedAt: TRASHED_AT }))
      tx.objectStore('words').put({ id: 'purge-test-1', word: 'poc', meaning: 'x' })
      await new Promise((resolve) => { tx.oncomplete = resolve })
      db.close()
      await expect(getWordsForExport()).resolves.toEqual([])
    })
  })
})
