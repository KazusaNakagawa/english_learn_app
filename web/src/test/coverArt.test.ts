import { describe, it, expect } from 'vitest'
import { coverColors } from '@/lib/coverArt'

describe('coverColors', () => {
  it('gives a word the same pair every time', () => {
    expect(coverColors('ability')).toEqual(coverColors('ability'))
  })

  it('picks the pair as the iOS app does, from a DJB2 hash of the word', () => {
    // DJB2("a") = 5381 * 33 + 97 = 177670, and 177670 % 6 = 4: the pink pair.
    expect(coverColors('a')).toEqual(coverColors('g')) // 177676 % 6 = 4 too
    expect(coverColors('a')[0]).toBe('hsl(306 57% 54%)')
  })

  it('spreads words over more than one pair', () => {
    const pairs = new Set(['ability', 'abstract', 'accept', 'access', 'achieve', 'adapt'].map((w) => coverColors(w)[0]))
    expect(pairs.size).toBeGreaterThan(1)
  })

  it('handles an empty word', () => {
    expect(coverColors('')).toHaveLength(2)
  })
})
