import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeWav } from '@/lib/wavJoin'
import type { Word } from '@/types/word'

vi.mock('@/services/AudioService', () => ({
  playTTS: vi.fn().mockResolvedValue('webspeech'),
  stopTTS: vi.fn(),
  producesClips: vi.fn(() => true),
  fetchClip: vi.fn(),
}))
vi.mock('@/hooks/useWakeLock', () => ({ useWakeLock: vi.fn() }))
vi.mock('@/services/SettingsService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/SettingsService')>()),
  loadSettings: vi.fn(),
}))

import * as AudioService from '@/services/AudioService'
import * as SettingsService from '@/services/SettingsService'
import { usePlayAll } from '@/hooks/usePlayAll'

/** The one element the background path plays on. */
class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = []
  src = ''
  loop = false
  preload = ''
  currentTime = 0
  ended = false
  paused = true
  constructor() {
    super()
    FakeAudio.instances.push(this)
  }
  play = vi.fn(() => {
    this.paused = false
    this.ended = false
    return Promise.resolve()
  })
  pause = vi.fn(() => {
    if (this.paused) return
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  })
  /** The clip reaching its end, as the element reports it. */
  finish() {
    this.ended = true
    this.paused = true
    this.dispatchEvent(new Event('pause'))
    this.dispatchEvent(new Event('ended'))
  }
}

// 1 kHz clips of 0.1 s; with a 1 s interval a bilingual sentence's speech ends at 2.3 s.
const clip = () => {
  const blob = encodeWav({ sampleRate: 1000, samples: new Int16Array(100).fill(1000) })
  // Blob.arrayBuffer is missing from jsdom's Blob.
  const arrayBuffer = () => new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(blob)
  })
  return Object.assign(blob, { arrayBuffer })
}

const words: Word[] = [
  { id: 'w1', word: 'apple', meaning: 'りんご', phonetic: '', sentences: [
    { id: 's1', english: 'I eat an apple.', japanese: 'りんごを食べる。', category: 'a' },
    { id: 's2', english: 'Apples are red.', japanese: 'りんごは赤い。', category: 'a' },
  ] },
  { id: 'w2', word: 'book', meaning: '本', phonetic: '', sentences: [
    { id: 's3', english: 'I read a book.', japanese: '本を読む。', category: 'a' },
  ] },
] as Word[]

const handlers = new Map<string, (() => void) | null>()
const mediaSession = {
  metadata: null as unknown,
  playbackState: 'none',
  setActionHandler: (action: string, handler: (() => void) | null) => { handlers.set(action, handler) },
}

const el = () => FakeAudio.instances[0]

beforeEach(async () => {
  let n = 0
  URL.createObjectURL = () => `blob:${++n}`
  URL.revokeObjectURL = () => {}
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('MediaMetadata', class { constructor(init: object) { Object.assign(this, init) } })
  Object.defineProperty(navigator, 'mediaSession', { value: mediaSession, configurable: true })
  handlers.clear()
  vi.mocked(AudioService.fetchClip).mockReset().mockImplementation(async () => clip())
  const actual = await vi.importActual<typeof import('@/services/SettingsService')>('@/services/SettingsService')
  vi.mocked(SettingsService.loadSettings).mockReturnValue({
    ...actual.loadSettings(),
    enVoice: 'zundamon', jaVoice: 'zundamon', voicevoxStyle: '3',
    voicevoxEndpoint: 'http://127.0.0.1:50021', voicevoxApiKey: '', voicevoxApiKeyOrigin: '',
    playPattern: 'bilingual', intervalSec: 1, backgroundPlayback: true,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** The element's current clip, once it is a sentence rather than the silence it holds with. */
const playingSentence = () => waitFor(() => expect(el().loop).toBe(false))

describe('play-all with the screen locked (#347)', () => {
  it('starts the element within the start call, then reads every sentence on that one element', async () => {
    const { result } = renderHook(() => usePlayAll(() => true))
    act(() => result.current.start(words))
    // Synchronously, within the tap: what lets iOS play it later without one.
    expect(el().play).toHaveBeenCalled()
    expect(el().loop).toBe(true)

    for (const expected of ['s1', 's2', 's3']) {
      await playingSentence()
      expect(result.current.current?.sentence.id).toBe(expected)
      act(() => el().finish())
      el().loop = true // tells the next sentence's switch apart from this one
    }
    await waitFor(() => expect(result.current.session).toBeNull())
    expect(FakeAudio.instances).toHaveLength(1)
    // English is fetched once per sentence, not once per reading.
    expect(vi.mocked(AudioService.fetchClip).mock.calls.filter(([t]) => t === 'I eat an apple.')).toHaveLength(1)
  })

  it('shows the sentence on the lock screen and follows its controls', async () => {
    const { result } = renderHook(() => usePlayAll(() => true))
    act(() => result.current.start(words))
    await playingSentence()
    await waitFor(() => expect(mediaSession.metadata).toMatchObject({ title: 'I eat an apple.', artist: 'りんごを食べる。', album: 'apple' }))
    expect(mediaSession.playbackState).toBe('playing')

    act(() => handlers.get('nexttrack')!())
    await waitFor(() => expect(result.current.current?.sentence.id).toBe('s2'))

    act(() => handlers.get('pause')!())
    expect(result.current.session?.paused).toBe(true)
    await waitFor(() => expect(mediaSession.playbackState).toBe('paused'))

    act(() => handlers.get('play')!())
    expect(result.current.session?.paused).toBe(false)

    act(() => result.current.stop())
    expect(handlers.get('play')).toBeNull()
    expect(mediaSession.metadata).toBeNull()
  })

  it('resumes at the next sentence when paused in the interval after one', async () => {
    const { result } = renderHook(() => usePlayAll(() => true))
    act(() => result.current.start(words))
    await playingSentence()
    el().currentTime = 2.5 // past the speech, in the trailing interval
    act(() => result.current.pause())
    expect(result.current.current?.sentence.id).toBe('s2')
    act(() => result.current.stop())
  })

  it('pauses the session when the system pauses the audio', async () => {
    const { result } = renderHook(() => usePlayAll(() => true))
    act(() => result.current.start(words))
    await playingSentence()
    el().currentTime = 0.5
    act(() => el().pause()) // a phone call
    expect(result.current.session?.paused).toBe(true)
    expect(result.current.current?.sentence.id).toBe('s1')
    act(() => result.current.stop())
  })

  it('plays the foreground way when the setting is off', async () => {
    vi.mocked(SettingsService.loadSettings).mockReturnValue({
      ...vi.mocked(SettingsService.loadSettings)(), backgroundPlayback: false,
    })
    const { result } = renderHook(() => usePlayAll(() => true))
    act(() => result.current.start(words))
    await waitFor(() => expect(AudioService.playTTS).toHaveBeenCalled())
    expect(AudioService.fetchClip).not.toHaveBeenCalled()
    act(() => result.current.stop())
  })
})
