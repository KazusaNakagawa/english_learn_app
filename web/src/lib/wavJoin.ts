/**
 * Joins speech clips into one 16-bit mono PCM WAV with silence between them,
 * for play-all with the screen locked (#347): iOS suspends the page's timers
 * there, so the interval between clips has to be part of the audio itself.
 */

/** Mono samples at a sample rate. */
export interface Pcm {
  sampleRate: number
  samples: Int16Array
}

function chunkId(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3),
  )
}

/**
 * The samples of a 16-bit PCM WAV, mixed down to mono. Null for any other
 * format. VOICEVOX and the local Kokoro voice both return 16-bit PCM.
 */
export function decodeWav(buffer: ArrayBuffer): Pcm | null {
  const view = new DataView(buffer)
  if (view.byteLength < 12 || chunkId(view, 0) !== 'RIFF' || chunkId(view, 8) !== 'WAVE') return null
  let sampleRate = 0
  let channels = 0
  let bits = 0
  for (let offset = 12; offset + 8 <= view.byteLength;) {
    const id = chunkId(view, offset)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (id === 'fmt ' && body + 16 <= view.byteLength) {
      if (view.getUint16(body, true) !== 1) return null // not PCM
      channels = view.getUint16(body + 2, true)
      sampleRate = view.getUint32(body + 4, true)
      bits = view.getUint16(body + 14, true)
    } else if (id === 'data') {
      if (bits !== 16 || channels < 1 || sampleRate <= 0) return null
      const frames = Math.floor(Math.min(size, view.byteLength - body) / (2 * channels))
      const samples = new Int16Array(frames)
      for (let f = 0; f < frames; f++) {
        let sum = 0
        for (let c = 0; c < channels; c++) sum += view.getInt16(body + (f * channels + c) * 2, true)
        samples[f] = Math.round(sum / channels)
      }
      return { sampleRate, samples }
    }
    offset = body + size + (size % 2) // chunks are word-aligned
  }
  return null
}

/** Linear resampling: good enough for speech, and clips only differ in rate when two engines mix. */
function resample(pcm: Pcm, sampleRate: number): Int16Array {
  if (pcm.sampleRate === sampleRate) return pcm.samples
  const { samples } = pcm
  const out = new Int16Array(Math.round((samples.length * sampleRate) / pcm.sampleRate))
  const step = pcm.sampleRate / sampleRate
  for (let i = 0; i < out.length; i++) {
    const pos = i * step
    const j = Math.floor(pos)
    const a = samples[Math.min(j, samples.length - 1)]
    const b = samples[Math.min(j + 1, samples.length - 1)]
    out[i] = Math.round(a + (b - a) * (pos - j))
  }
  return out
}

/** A 16-bit mono PCM WAV of the samples. */
export function encodeWav({ sampleRate, samples }: Pcm): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buffer)
  const id = (o: number, s: string) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  id(0, 'RIFF'); v.setUint32(4, buffer.byteLength - 8, true); id(8, 'WAVE')
  id(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  id(36, 'data'); v.setUint32(40, samples.length * 2, true)
  new Int16Array(buffer, 44).set(samples)
  return new Blob([buffer], { type: 'audio/wav' })
}

/** A WAV of silence, the rate VOICEVOX and Kokoro speak at unless told otherwise. */
export function silentWav(sec: number, sampleRate = 24_000): Blob {
  return encodeWav({ sampleRate, samples: new Int16Array(Math.round(sec * sampleRate)) })
}

export interface Joined {
  wav: Blob
  /** Where the last clip ends, before the trailing silence. */
  speechEndSec: number
}

/**
 * The clips one after another, gapSec of silence between two, and trailingSec
 * after the last. Everything is put at the first clip's sample rate.
 */
export function joinClips(clips: Pcm[], gapSec: number, trailingSec: number): Joined {
  if (clips.length === 0) throw new Error('joinClips: no clips')
  const rate = clips[0].sampleRate
  const parts = clips.map((c) => resample(c, rate))
  const gap = Math.round(gapSec * rate)
  const trailing = Math.round(trailingSec * rate)
  const speech = parts.reduce((n, p) => n + p.length, 0) + gap * (parts.length - 1)
  const samples = new Int16Array(speech + trailing) // zero-filled: the silences need no writing
  let at = 0
  parts.forEach((p, i) => {
    samples.set(p, at)
    at += p.length + (i < parts.length - 1 ? gap : 0)
  })
  return { wav: encodeWav({ sampleRate: rate, samples }), speechEndSec: speech / rate }
}
