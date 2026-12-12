/**
 * AudioService — TTS playback with IndexedDB cache.
 *
 * Priority:
 *   1. IndexedDB cache hit → play immediately
 *   2. Kokoro (local API) or VOICEVOX, by the chosen voice → fetch WAV, cache, play
 *   3. Web Speech API fallback (no cache)
 */

import { getCache, putCache, makeCacheKey, evictCache } from './AudioCacheService'
import { defaultEndpoint, isLocalEndpoint, normalizeEndpoint, voicevoxHeaders, voicevoxUsable } from '@/lib/voicevox'
import { reportMissingVoicevoxKey } from '@/lib/voicevoxNotice'
import { pickEnVoice } from '@/lib/enVoice'
import { wavEnvelope, type Envelope } from '@/lib/wavEnvelope'
import { getZundamonSpeech, isZundamonAvatarEnabled, setZundamonSpeech } from '@/lib/zundamonSpeech'
import { fetchLocalVoice, isLocalVoiceAvailable, isLocalVoiceChoice, KOKORO_VOICES, LocalVoiceError } from './LocalVoiceService'

const CACHE_MAX_BYTES = 50 * 1024 * 1024 // 50 MB
const VOICE_LOAD_TIMEOUT_MS = 3000
// Generous on purpose: reaching the limit cuts the speech off, and natural
// speech runs well under this even for Japanese.
const UTTERANCE_BASE_TIMEOUT_MS = 10_000
const UTTERANCE_TIMEOUT_PER_CHAR_MS = 300

/** English male and Japanese female play the local voice when it is available (see LocalVoiceService). */
export type VoiceType = 'default' | 'female' | 'male' | 'zundamon'

export interface PlayOptions {
  voice: VoiceType
  speakerId?: string
  /** The VOICEVOX engine to use; the build-time endpoint when omitted. Pages pass resolveVoicevox(settings). */
  endpoint?: string
  apiKey?: string
  lang?: 'en' | 'ja'
  onColdStart?: () => void
  onColdStartEnd?: () => void
}

export type PlaySource = 'cache' | 'kokoro' | 'voicevox' | 'webspeech' | 'cancelled'

// The cache key's "endpoint" for Kokoro clips: they come from whichever local
// API served the page, and never collide with a VOICEVOX engine's clips.
const KOKORO_CACHE_ENDPOINT = 'local-kokoro'

// ---- Web Speech API helpers ----

let _voiceLoadTimedOut = false

function loadVoices(signal: AbortSignal): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis
    const voices = synth.getVoices()
    // After one timeout, waiting again would cost every later clip the same delay.
    if (voices.length > 0 || _voiceLoadTimedOut) { resolve(voices); return }
    // Some browsers never fire voiceschanged, so a timeout or a stop also ends
    // the wait. An empty list is fine: the utterance uses the default voice.
    const waiting = new AbortController()
    const finish = () => {
      waiting.abort()
      clearTimeout(timer)
      resolve(synth.getVoices())
    }
    const timer = setTimeout(() => {
      _voiceLoadTimedOut = true
      finish()
    }, VOICE_LOAD_TIMEOUT_MS)
    synth.addEventListener('voiceschanged', finish, { signal: waiting.signal })
    signal.addEventListener('abort', finish, { signal: waiting.signal })
  })
}

async function speakWebSpeech(
  text: string,
  lang: 'en' | 'ja',
  voice: VoiceType,
  signal: AbortSignal,
  /** Called once the engine actually starts speaking. */
  onStart?: () => void,
): Promise<void> {
  // Absent in some embedded browsers. SettingsPage shows this message; the other
  // pages only log it.
  if (!window.speechSynthesis) throw new Error('このブラウザは音声合成に対応していません')
  const voices = lang === 'en' ? await loadVoices(signal) : []
  if (signal.aborted) return
  return new Promise((resolve, reject) => {
    // An engine can fire neither end nor error, so the utterance cannot be
    // trusted to settle this. Without the limit, pages that ignore play buttons
    // while something is playing would stay stuck.
    const watchdog = setTimeout(() => {
      window.speechSynthesis.cancel()
      reject(new Error('音声の再生がタイムアウトしました'))
    }, UTTERANCE_BASE_TIMEOUT_MS + text.length * UTTERANCE_TIMEOUT_PER_CHAR_MS)
    const settle = (finish: () => void) => {
      clearTimeout(watchdog)
      finish()
    }
    // stopTTS aborts before cancel(), so a stop settles first and a later
    // utterance error is ignored.
    signal.addEventListener('abort', () => settle(resolve), { once: true })
    window.speechSynthesis.cancel()
    const utt = new SpeechSynthesisUtterance(text)
    utt.lang = lang === 'en' ? 'en-US' : 'ja-JP'
    if (lang === 'en') {
      const v = pickEnVoice(voices, voice)
      // The utterance's lang must match the voice's own (Daniel is en-GB), or the
      // engine may switch to a voice of another language.
      if (v) { utt.voice = v; utt.lang = v.lang }
    }
    utt.onstart = () => { if (!signal.aborted) onStart?.() }
    utt.onend = () => settle(resolve)
    utt.onerror = (e) => settle(() => reject(new Error(e.error)))
    window.speechSynthesis.speak(utt)
  })
}

// ---- VOICEVOX helpers ----

async function fetchVoicevoxWav(
  base: string,
  text: string,
  speakerId: string,
  apiKey: string | undefined,
  signal: AbortSignal,
  onColdStart?: () => void,
  onColdStartEnd?: () => void,
): Promise<Blob> {
  // These POSTs are preflighted either way, since application/json is not a
  // CORS-safelisted type. x-api-key is sent only when there is a key, which a
  // local engine does not need.
  const headers = voicevoxHeaders(apiKey)
  let coldStartTriggered = false
  const coldStartTimer = onColdStart
    ? setTimeout(() => { coldStartTriggered = true; onColdStart() }, 3000)
    : null
  try {
    const qRes = await fetch(
      `${base}/audio_query?text=${encodeURIComponent(text)}&speaker=${speakerId}`,
      { method: 'POST', headers, signal },
    )
    if (!qRes.ok) throw new Error(`audio_query failed: ${qRes.status}`)

    const sRes = await fetch(`${base}/synthesis?speaker=${speakerId}`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify(await qRes.json()),
    })
    if (!sRes.ok) throw new Error(`synthesis failed: ${sRes.status}`)

    return await sRes.blob()
  } finally {
    if (coldStartTimer) clearTimeout(coldStartTimer)
    if (coldStartTriggered) onColdStartEnd?.()
  }
}

/**
 * Best effort and never rejects, so callers start it without awaiting: a clip
 * that was fetched must play even if it cannot be stored or storing is slow.
 */
async function storeInCache(cacheKey: string, text: string, speakerId: string, blob: Blob): Promise<void> {
  try {
    await putCache(cacheKey, text, speakerId, blob)
    await evictCache(CACHE_MAX_BYTES)
  } catch (err) {
    console.warn('[AudioService] cache write failed:', err)
  }
}

/**
 * Play the cached clip for cacheKey. Resolves 'cache' or 'cancelled' when it
 * handled the call, null on a miss or an unreadable cache.
 */
async function playFromCache(cacheKey: string, isStopped: () => boolean, avatar?: AvatarClip): Promise<PlaySource | null> {
  try {
    const cached = await getCache(cacheKey)
    if (isStopped()) return 'cancelled'
    if (!cached) return null
    console.debug('[AudioService] cache hit:', cacheKey)
    await playBlob(cached.audio_data, avatar)
    return isStopped() ? 'cancelled' : 'cache'
  } catch (err) {
    console.warn('[AudioService] cache read failed:', err)
    return null
  }
}

let _currentPlayback: { stop: () => void } | null = null
let _stopController = new AbortController()

/** A clip the avatar speaks. The key is its cache key; null when caching is unavailable. */
interface AvatarClip { key: string | null }

// A clip's loudness never changes, and practice replays the same sentences, so
// each is analysed once. A few numbers per second of audio: the cap only keeps
// a very long session from growing without bound.
const ENVELOPE_CACHE_MAX = 500
const _envelopes = new Map<string, Envelope | null>()

function rememberEnvelope(key: string, envelope: Envelope | null): void {
  if (_envelopes.size >= ENVELOPE_CACHE_MAX) _envelopes.delete(_envelopes.keys().next().value!)
  _envelopes.set(key, envelope)
}

/** Shows the avatar for this clip, and moves its mouth once the clip is analysed. */
function showZundamon(audio: HTMLAudioElement, blob: Blob, { key }: AvatarClip): void {
  if (key !== null && _envelopes.has(key)) {
    setZundamonSpeech({ audio, envelope: _envelopes.get(key) ?? null })
    return
  }
  setZundamonSpeech({ audio, envelope: null })
  if (typeof blob.arrayBuffer !== 'function') return
  blob.arrayBuffer().then((buffer) => {
    const envelope = wavEnvelope(buffer)
    if (key !== null) rememberEnvelope(key, envelope)
    if (envelope && getZundamonSpeech()?.audio === audio) setZundamonSpeech({ audio, envelope })
  }).catch(() => {})
}

/** With avatar, zundamon is shown speaking this clip (when the avatar is turned on). */
function playBlob(blob: Blob, avatar?: AvatarClip): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    let settled = false
    const settle = (finish: () => void) => {
      if (settled) return
      settled = true
      audio.onended = null
      audio.onerror = null
      if (_currentPlayback === playback) _currentPlayback = null
      if (getZundamonSpeech()?.audio === audio) setZundamonSpeech(null)
      URL.revokeObjectURL(url)
      finish()
    }
    // Pausing rejects a pending play() and clearing src fires `error`. Settling
    // first keeps both from being mistaken for a playback failure, which
    // playTTS would answer by falling back to the next engine.
    const playback = {
      stop: () => settle(() => {
        audio.pause()
        audio.src = ''
        resolve()
      }),
    }
    _currentPlayback = playback
    audio.onended = () => settle(resolve)
    audio.onerror = () => settle(() => reject(new Error('Audio playback failed')))
    // Only once playback has really started: a rejected play() (autoplay
    // policy, a clip that cannot be decoded) must not show a silent avatar.
    audio.play().then(
      () => { if (!settled && avatar && isZundamonAvatarEnabled()) showZundamon(audio, blob, avatar) },
      (err) => settle(() => reject(err)),
    )
  })
}

/**
 * Stop TTS immediately. Any playTTS call already in progress resolves with
 * 'cancelled' and produces no more sound. A VOICEVOX request still in flight is
 * aborted, so that clip is not cached.
 */
export function stopTTS(): void {
  _stopController.abort()
  _stopController = new AbortController()
  // Absent in some embedded browsers. Pages call this on unmount, where a throw
  // would take down the whole React tree.
  window.speechSynthesis?.cancel()
  _currentPlayback?.stop()
}

// ---- Public API ----

/**
 * Whether this voice reads lang from an audio file (VOICEVOX or the local
 * voice) rather than the browser's speech engine: only a file can be joined
 * for play-all with the screen locked (#347).
 */
export function producesClips(options: PlayOptions): boolean {
  const lang = options.lang ?? 'en'
  if (isLocalVoiceChoice(options.voice, lang)) return isLocalVoiceAvailable()
  const endpoint = options.endpoint === undefined ? defaultEndpoint() : normalizeEndpoint(options.endpoint)
  return options.voice === 'zundamon' && voicevoxUsable({ endpoint, apiKey: options.apiKey ?? '' })
}

/**
 * The clip playTTS would play, as a WAV blob, without playing it: from the
 * cache, or else from the engine, then cached. It does not fall back to the
 * browser voice, which has no file; a voice that does not producesClips, or an
 * engine that fails, rejects.
 */
export async function fetchClip(text: string, options: PlayOptions, signal?: AbortSignal): Promise<Blob> {
  const { voice, speakerId = '3', apiKey, lang = 'en' } = options
  const base = options.endpoint === undefined ? defaultEndpoint() : normalizeEndpoint(options.endpoint)
  let speaker: string
  let cacheEndpoint: string
  let fetchFromEngine: () => Promise<Blob>
  if (isLocalVoiceChoice(voice, lang)) {
    speaker = `kokoro:${KOKORO_VOICES[lang]}`
    cacheEndpoint = KOKORO_CACHE_ENDPOINT
    fetchFromEngine = () => fetchLocalVoice(text, lang, signal)
  } else if (voice === 'zundamon' && voicevoxUsable({ endpoint: base, apiKey: apiKey ?? '' })) {
    speaker = speakerId
    cacheEndpoint = base
    fetchFromEngine = () => fetchVoicevoxWav(base, text, speakerId, apiKey, signal ?? new AbortController().signal)
  } else {
    throw new Error(`fetchClip: the ${voice} voice has no audio file for ${lang}`)
  }
  const cacheKey = await makeCacheKey(text, speaker, cacheEndpoint).catch(() => null)
  if (cacheKey) {
    const hit = await getCache(cacheKey).catch(() => null)
    if (hit) return hit.audio_data
  }
  const blob = await fetchFromEngine()
  if (cacheKey) void storeInCache(cacheKey, text, speaker, blob)
  return blob
}

/**
 * Play TTS audio. Tries cache → Kokoro or VOICEVOX → Web Speech API in order.
 * Starting a call supersedes any call still in progress, so only one clip can
 * be playing and stopTTS can always reach it.
 * Returns which source was used, or 'cancelled' if stopped or superseded first.
 */
export async function playTTS(
  text: string,
  options: PlayOptions,
): Promise<PlaySource> {
  const { voice, speakerId = '3', apiKey, lang = 'en', onColdStart, onColdStartEnd } = options
  const base = options.endpoint === undefined ? defaultEndpoint() : normalizeEndpoint(options.endpoint)

  // A local engine needs no key. The AWS endpoint does: a request without one
  // gets 401 and counts toward the API's 4xx alarm, so it is never sent.
  const useVoicevox = voice === 'zundamon' && !!base && (!!apiKey || isLocalEndpoint(base))

  stopTTS()
  const { signal } = _stopController
  const isStopped = () => signal.aborted

  if (isLocalVoiceChoice(voice, lang)) {
    const speaker = `kokoro:${KOKORO_VOICES[lang]}`
    const cacheKey = await makeCacheKey(text, speaker, KOKORO_CACHE_ENDPOINT).catch((err) => {
      console.warn('[AudioService] cache unavailable:', err)
      return null
    })
    // 1. Cache hit: plays even when the local API is gone (static hosting, offline).
    if (cacheKey) {
      const hit = await playFromCache(cacheKey, isStopped)
      if (hit) return hit
    }
    if (isStopped()) return 'cancelled'

    // 2. Local API
    if (isLocalVoiceAvailable()) {
      try {
        const blob = await fetchLocalVoice(text, lang, signal)
        if (isStopped()) return 'cancelled'
        if (cacheKey) void storeInCache(cacheKey, text, speaker, blob)
        await playBlob(blob)
        return isStopped() ? 'cancelled' : 'kokoro'
      } catch (err) {
        if (isStopped()) return 'cancelled'
        // Starting, no launcher, or a word the voice cannot read: the browser
        // voice reads this one. Only an unexpected failure is worth an error.
        if (err instanceof LocalVoiceError) console.info(`[AudioService] local voice ${err.code}, using the browser voice`)
        else console.error('[AudioService] local voice failed, falling back to Web Speech:', err)
      }
    }
  } else if (useVoicevox) {
    // crypto.subtle is undefined on non-secure origins such as a LAN dev URL.
    // Keyed by endpoint too, so switching engines does not replay another engine's clip.
    const cacheKey = await makeCacheKey(text, speakerId, base).catch((err) => {
      console.warn('[AudioService] cache unavailable:', err)
      return null
    })

    // 1. Cache hit
    if (cacheKey) {
      const hit = await playFromCache(cacheKey, isStopped, { key: cacheKey })
      if (hit) return hit
    }
    if (isStopped()) return 'cancelled'

    // 2. VOICEVOX fetch
    try {
      console.debug('[AudioService] fetching from VOICEVOX, speaker:', speakerId)
      const blob = await fetchVoicevoxWav(base, text, speakerId, apiKey, signal, onColdStart, onColdStartEnd)
      if (isStopped()) return 'cancelled'
      if (cacheKey) void storeInCache(cacheKey, text, speakerId, blob)
      console.debug('[AudioService] playing fetched clip, size:', blob.size)
      await playBlob(blob, { key: cacheKey })
      return isStopped() ? 'cancelled' : 'voicevox'
    } catch (err) {
      if (isStopped()) return 'cancelled'
      console.error('[AudioService] VOICEVOX failed, falling back to Web Speech:', err)
    }
  } else if (voice === 'zundamon') {
    console.warn('[AudioService] zundamon selected but there is no VOICEVOX endpoint, or no API key for a remote one — falling back')
    // No endpoint means the browser voice is the choice; an endpoint without its key is worth telling.
    if (base) reportMissingVoicevoxKey()
  }

  // 3. Web Speech API fallback
  if (isStopped()) return 'cancelled'
  // Zundamon has no browser voice of its own. Leaving the choice to the browser
  // can land on a harsh legacy voice, so it reads with the default (female) one.
  // The avatar still appears once the voice starts, with a steady mouth since
  // there is no clip to analyse. Not before: the engine can be missing or fail.
  const speech = voice === 'zundamon' && isZundamonAvatarEnabled() ? { audio: null, envelope: null } : null
  try {
    await speakWebSpeech(text, lang, voice === 'zundamon' ? 'default' : voice, signal, speech ? () => setZundamonSpeech(speech) : undefined)
  } finally {
    if (speech && getZundamonSpeech() === speech) setZundamonSpeech(null)
  }
  return isStopped() ? 'cancelled' : 'webspeech'
}
