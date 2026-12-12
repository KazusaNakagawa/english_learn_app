/**
 * Play-all that keeps going with the screen locked or the app in the
 * background on an iPhone home-screen install (#347, a PoC).
 *
 * Foreground play-all creates an Audio element per clip and waits the interval
 * with setTimeout. Neither survives the background on iOS: timers stop while
 * the page is suspended, and starting new media there without a gesture is
 * refused. So here:
 *
 * - One <audio> element plays the whole session. It is started inside the tap
 *   that starts play-all, which lets it start again later without one.
 * - Each sentence is one WAV: its clips joined with the interval as silence,
 *   and the interval before the next sentence at its end. No timer runs
 *   between clips; the element's `ended` switches to the next sentence.
 * - Clips come from the IndexedDB cache or the engine ahead of time, since the
 *   network may not answer in the background. While a sentence is not ready,
 *   the element loops silence, so the audio session is not given up.
 *
 * Only voices that produce audio files can play this way (VOICEVOX, the local
 * voice). The browser voice cannot be recorded, and stays foreground-only.
 */
import { fetchClip, producesClips, type PlayOptions, type VoiceType } from '@/services/AudioService'
import { resolveVoicevox } from '@/lib/voicevox'
import { decodeWav, joinClips, silentWav, type Joined } from '@/lib/wavJoin'
import type { AppSettings } from '@/services/SettingsService'
import type { Sentence } from '@/types/word'

type Lang = 'en' | 'ja'

function clipOptions(settings: AppSettings, lang: Lang): PlayOptions {
  return {
    voice: (lang === 'en' ? settings.enVoice : settings.jaVoice) as VoiceType,
    speakerId: settings.voicevoxStyle,
    ...resolveVoicevox(settings),
    lang,
  }
}

/** The languages one sentence is read in, in order: the 連続再生設定 pattern. */
function readingOrder(settings: AppSettings): Lang[] {
  return settings.playPattern === 'bilingual' ? ['en', 'ja', 'en'] : ['en', 'en']
}

/** Whether play-all should use this path: turned on, and every language it reads has a voice that produces files. */
export function backgroundPlaybackUsable(settings: AppSettings): boolean {
  if (!settings.backgroundPlayback) return false
  return [...new Set(readingOrder(settings))].every((lang) => producesClips(clipOptions(settings, lang)))
}

/** The settings a prepared sentence depends on; a change means preparing again. */
export function preparationKey(settings: AppSettings): string {
  // The key too: a resume after fixing a wrong key must fetch with the new one.
  const { endpoint, apiKey } = resolveVoicevox(settings)
  return JSON.stringify([settings.enVoice, settings.jaVoice, settings.voicevoxStyle, endpoint, apiKey, settings.playPattern, settings.intervalSec])
}

/**
 * Turns the queue's sentences into joined WAVs, and fetches the clips of the
 * whole queue ahead of playback so they are in the cache.
 */
export class SentencePreparer {
  private readonly joined = new Map<number, Promise<Joined>>()
  private readonly ready = new Set<number>()
  private readonly inFlight = new Map<string, Promise<Blob>>()
  private readonly controller = new AbortController()
  readonly key: string

  constructor(private readonly sentences: Sentence[], private readonly settings: AppSettings) {
    this.key = preparationKey(settings)
  }

  private clip(sentence: Sentence, lang: Lang): Promise<Blob> {
    const text = lang === 'en' ? sentence.english : sentence.japanese
    const key = `${lang}\n${text}`
    let pending = this.inFlight.get(key)
    if (!pending) {
      pending = fetchClip(text, clipOptions(this.settings, lang), this.controller.signal)
      this.inFlight.set(key, pending)
      // Only while in flight: the cache holds it afterwards.
      pending.then(() => this.inFlight.delete(key), () => this.inFlight.delete(key))
    }
    return pending
  }

  /** Whether sentence i is joined and can play at once. */
  isReady(i: number): boolean {
    return this.ready.has(i)
  }

  /** Sentence i as one WAV. A failure is not remembered, so the next call tries again. */
  prepare(i: number): Promise<Joined> {
    let pending = this.joined.get(i)
    if (pending) return pending
    const sentence = this.sentences[i]
    const isLast = i === this.sentences.length - 1
    pending = (async () => {
      // English is read twice but fetched once: the second fetch could miss a cache write still in progress.
      const byLang = new Map<Lang, Promise<Blob>>()
      const clipFor = (lang: Lang) => {
        if (!byLang.has(lang)) byLang.set(lang, this.clip(sentence, lang))
        return byLang.get(lang)!
      }
      const blobs = await Promise.all(readingOrder(this.settings).map(clipFor))
      const pcm = await Promise.all(blobs.map(async (b) => decodeWav(await b.arrayBuffer())))
      if (pcm.some((p) => p === null)) throw new Error('SentencePreparer: a clip is not 16-bit PCM WAV')
      const interval = this.settings.intervalSec
      return joinClips(pcm as NonNullable<(typeof pcm)[number]>[], interval, isLast ? 0 : interval)
    })()
    this.joined.set(i, pending)
    pending.then(
      () => this.ready.add(i),
      () => { if (this.joined.get(i) === pending) this.joined.delete(i) },
    )
    return pending
  }

  /** Lets go of the joined WAVs before sentence i, which only a move back would need again. */
  forgetBefore(i: number): void {
    for (const index of this.joined.keys()) {
      if (index < i) { this.joined.delete(index); this.ready.delete(index) }
    }
  }

  /** Fetches the clips of every sentence from `from` on, in order, into the cache. Failures are left for playback to report. */
  async warm(from: number): Promise<void> {
    for (let i = from; i < this.sentences.length; i++) {
      if (this.controller.signal.aborted) return
      const sentence = this.sentences[i]
      await Promise.all([...new Set(readingOrder(this.settings))].map((lang) => this.clip(sentence, lang))).catch((err) => {
        if (!this.controller.signal.aborted) console.warn(`[backgroundPlayback] could not fetch sentence ${i + 1} ahead:`, err)
      })
    }
  }

  dispose(): void {
    this.controller.abort()
    this.joined.clear()
    this.ready.clear()
  }
}

// ---- The one audio element ----

let element: HTMLAudioElement | null = null
let silenceUrl: string | null = null
let clipUrl: string | null = null
/** Settles the clip playing now, as if it ended. */
let settleCurrent: (() => void) | null = null
/**
 * Set while this module pauses the element itself, so that pause is not taken
 * for an interruption. It is cleared by the next play, which can come before
 * the `pause` event of the stop: the event is dispatched as a task.
 */
let pausingOnPurpose = false
let onInterrupted: (() => void) | null = null

function audio(): HTMLAudioElement {
  if (element) return element
  const el = new Audio()
  el.preload = 'auto'
  // A phone call, Siri or headphones coming out pause the element without us.
  // The event arrives as a task, after anything this module did in between:
  // an element playing again by then (a play after a stop, or a play after a
  // src change, which WebKit reports as a pause) was not interrupted.
  el.addEventListener('pause', () => {
    if (!pausingOnPurpose && el.paused && !el.ended) onInterrupted?.()
  })
  element = el
  return el
}

/** Called when the system pauses the session's audio (a call, headphones unplugged). */
export function setBackgroundInterruptHandler(handler: (() => void) | null): void {
  onInterrupted = handler
}

/**
 * Loops silence on the session's element. Called within the tap that starts
 * play-all, this is what lets the element play later without a gesture, and
 * while a sentence is being prepared it keeps iOS from ending the audio session.
 */
export function holdWithSilence(): void {
  const el = audio()
  settleCurrent?.()
  silenceUrl ??= URL.createObjectURL(silentWav(1))
  pausingOnPurpose = false
  el.loop = true
  if (el.src !== silenceUrl) el.src = silenceUrl
  el.play().catch((err) => console.debug('[backgroundPlayback] silence did not start:', err))
}

/** Plays a joined sentence on the session's element. Resolves when it ends or is stopped; rejects if it cannot play. */
export function playJoined(wav: Blob): Promise<void> {
  const el = audio()
  settleCurrent?.()
  const previous = clipUrl
  clipUrl = URL.createObjectURL(wav)
  pausingOnPurpose = false
  el.loop = false
  el.src = clipUrl
  if (previous) URL.revokeObjectURL(previous)
  return new Promise<void>((resolve, reject) => {
    let settled = false
    const settle = (finish: () => void) => {
      if (settled) return
      settled = true
      el.removeEventListener('ended', onEnded)
      el.removeEventListener('error', onError)
      if (settleCurrent === stopped) settleCurrent = null
      finish()
    }
    const onEnded = () => settle(resolve)
    const onError = () => settle(() => reject(new Error('Audio playback failed')))
    const stopped = () => settle(resolve)
    settleCurrent = stopped
    el.addEventListener('ended', onEnded)
    el.addEventListener('error', onError)
    el.play().catch((err) => settle(() => reject(err)))
  })
}

/** Where the session's element is in the current sentence. */
export function backgroundPosition(): number {
  return element?.currentTime ?? 0
}

/** Stops the session's audio. A playJoined in progress resolves. */
export function stopBackgroundAudio(): void {
  settleCurrent?.()
  if (!element) return
  pausingOnPurpose = true
  element.pause()
}
