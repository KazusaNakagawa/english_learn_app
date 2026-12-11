import { describe, it, expect, vi } from 'vitest'
import { parseWordFile, serializeWords } from '@/services/WordTransfer'
import type { Word } from '@/types/word'

// setup.ts swaps the loader for a fixture; these tests are about the real data.
async function realSampleWords(): Promise<Word[]> {
  const actual = await vi.importActual<typeof import('@/data/sampleWords')>('@/data/sampleWords')
  return actual.loadSampleWords()
}

describe('sample words', () => {
  it('holds 800 words, each with sentences', async () => {
    const words = await realSampleWords()
    expect(words).toHaveLength(800)
    expect(words.every((w) => w.word && w.meaning && w.sentences.length > 0)).toBe(true)
  })

  it('spells every word once', async () => {
    const spellings = (await realSampleWords()).map((w) => w.word.toLowerCase())
    expect(new Set(spellings).size).toBe(spellings.length)
  })

  it('uses ids the iOS app can decode as UUIDs, none repeated', async () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const ids = (await realSampleWords()).flatMap((w) => [w.id, ...w.sentences.map((s) => s.id)])
    expect(ids.every((id) => uuid.test(id))).toBe(true)
    expect(new Set(ids.map((id) => id.toUpperCase())).size).toBe(ids.length)
  })

  it('survives an export and re-import unchanged', async () => {
    const words = await realSampleWords()
    // Reading a file fills in isFavorite, which the samples leave unset.
    expect(parseWordFile(serializeWords(words))).toEqual(
      words.map((w) => ({ ...w, id: w.id.toUpperCase(), isFavorite: false })),
    )
  })
})
