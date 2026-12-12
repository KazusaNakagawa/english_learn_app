import { describe, expect, it } from 'vitest'
import { decodeWav, encodeWav, joinClips, silentWav } from '@/lib/wavJoin'

/** A 16-bit PCM WAV, samples interleaved by channel. */
function wav(samples: number[], { sampleRate = 1000, channels = 1, bits = 16 } = {}): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buffer)
  const id = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  id(0, 'RIFF'); v.setUint32(4, buffer.byteLength - 8, true); id(8, 'WAVE')
  id(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2 * channels, true); v.setUint16(32, 2 * channels, true); v.setUint16(34, bits, true)
  id(36, 'data'); v.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true))
  return buffer
}

/** Blob.arrayBuffer is missing from jsdom's Blob. */
const bytes = (blob: Blob) => new Promise<ArrayBuffer>((resolve) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as ArrayBuffer)
  reader.readAsArrayBuffer(blob)
})

describe('decodeWav', () => {
  it('reads mono samples and the rate', () => {
    expect(decodeWav(wav([1, -2, 3], { sampleRate: 24_000 }))).toEqual({ sampleRate: 24_000, samples: new Int16Array([1, -2, 3]) })
  })

  it('mixes stereo down to mono', () => {
    expect(decodeWav(wav([100, 300, -10, -30], { channels: 2 }))!.samples).toEqual(new Int16Array([200, -20]))
  })

  it('returns null for anything but 16-bit PCM WAV', () => {
    expect(decodeWav(wav([1, 2], { bits: 8 }))).toBeNull()
    expect(decodeWav(new TextEncoder().encode('not a wav at all').buffer as ArrayBuffer)).toBeNull()
  })
})

describe('joinClips', () => {
  it('puts the gap between clips and the trailing silence after the last', async () => {
    const a = { sampleRate: 1000, samples: new Int16Array([1, 1]) }
    const b = { sampleRate: 1000, samples: new Int16Array([2, 2, 2]) }
    const { wav: joined, speechEndSec } = joinClips([a, b, a], 0.002, 0.003)
    expect(decodeWav(await bytes(joined))!.samples).toEqual(new Int16Array([1, 1, 0, 0, 2, 2, 2, 0, 0, 1, 1, 0, 0, 0]))
    expect(speechEndSec).toBeCloseTo(0.011)
  })

  it('brings every clip to the first one\'s sample rate', async () => {
    const a = { sampleRate: 1000, samples: new Int16Array([5]) }
    const b = { sampleRate: 2000, samples: new Int16Array([0, 100, 200, 300]) }
    const out = decodeWav(await bytes(joinClips([a, b], 0, 0).wav))!
    expect(out.sampleRate).toBe(1000)
    expect(out.samples).toEqual(new Int16Array([5, 0, 200]))
  })

  it('round-trips through encodeWav', async () => {
    const pcm = { sampleRate: 22_050, samples: new Int16Array([-32768, 0, 32767]) }
    expect(decodeWav(await bytes(encodeWav(pcm)))).toEqual(pcm)
  })

  it('makes silence of the asked length', async () => {
    const out = decodeWav(await bytes(silentWav(0.5, 1000)))!
    expect(out.samples).toHaveLength(500)
    expect(out.samples.every((s) => s === 0)).toBe(true)
  })
})
