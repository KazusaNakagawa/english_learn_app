import { useEffect, useRef, useState } from 'react'
import { useWakeLock } from '@/hooks/useWakeLock'
import { stopTTS } from '@/services/AudioService'
import {
  backgroundPlaybackUsable, backgroundPosition, holdWithSilence, playJoined, preparationKey,
  SentencePreparer, setBackgroundInterruptHandler, stopBackgroundAudio,
} from '@/services/backgroundPlayback'
import { loadSettings, type AppSettings } from '@/services/SettingsService'
import { pauseBetweenSentences, playSentence, sentencesInListOrder } from '@/services/sentencePlayback'
import type { Sentence, Word } from '@/types/word'

/** Sentences in a row the background path may skip for failing to prepare, before it ends the session. */
const MAX_FAILED_IN_A_ROW = 3

/** One sentence of the play-all queue. */
export interface QueueItem {
  word: Word
  sentence: Sentence
  /** 1-based position of the sentence among the word's, in the order they are read. */
  position: number
}

export interface PlayAllSession {
  queue: QueueItem[]
  /** The item being read, or the one resume reads from when paused. */
  index: number
  paused: boolean
}

/**
 * The word list's play-all (#326, #335), as a queue with a current position,
 * the web counterpart of the iOS GlobalPlaybackManager.
 *
 * Every move (next, previous, a queue row, resume) ends the run in progress
 * and starts a new one at the new position. Each run checks its own id, since
 * a stopped clip can settle after the next run starts. Resume reads the
 * current sentence again from its start, as iOS does: a speech clip cannot
 * resume where it stopped.
 *
 * isListed says whether a word is still on the list; a word that has left it
 * (removed, or hidden by the search or letter filter) is skipped, mid-sentence
 * if it is being read.
 *
 * With 画面ロック中も再生 on and voices that produce audio files, a run plays
 * through backgroundPlayback instead, so it goes on with the screen locked, and
 * the lock screen shows the sentence and its controls (Media Session, #347).
 */
export function usePlayAll(isListed: (wordId: string) => boolean) {
  const [session, setSession] = useState<PlayAllSession | null>(null)
  const sessionRef = useRef<PlayAllSession | null>(null)
  const runRef = useRef(0)
  // The sentence a run is waiting the interval for, before it becomes the session's index.
  // A pause in that wait resumes there, not on the sentence already read.
  const waitingRef = useRef<{ runId: number; index: number } | null>(null)
  // Words removed during the session, known before the list re-renders without them.
  const removedRef = useRef<Set<string>>(new Set())
  const isListedRef = useRef(isListed)
  isListedRef.current = isListed
  // The background path's state: the session's prepared sentences, and the one playing.
  const preparerRef = useRef<{ queue: QueueItem[]; preparer: SentencePreparer } | null>(null)
  const playingRef = useRef<{ runId: number; index: number; speechEndSec: number } | null>(null)
  const [background, setBackground] = useState(false)
  // The item whose background audio was cut for leaving the list, so it is cut once.
  const cutRef = useRef<QueueItem | null>(null)

  // End a run when the page goes, so it starts no next clip. The page stops TTS itself;
  // the background element is this hook's.
  useEffect(() => () => {
    runRef.current += 1
    stopBackgroundAudio()
    disposePreparer()
  }, [])

  // Hands-free listening: the screen must not auto-lock mid-session (#346). A pause lets it lock.
  useWakeLock(session !== null && !session.paused)

  function update(next: PlayAllSession | null) {
    sessionRef.current = next
    setSession(next)
  }

  const isGone = (item: QueueItem) => removedRef.current.has(item.word.id) || !isListedRef.current(item.word.id)

  /** The first item still listed from `from`, moving by `step`; -1 if there is none. */
  function findListed(queue: QueueItem[], from: number, step: 1 | -1) {
    for (let i = from; i >= 0 && i < queue.length; i += step) if (!isGone(queue[i])) return i
    return -1
  }

  function disposePreparer() {
    preparerRef.current?.preparer.dispose()
    preparerRef.current = null
  }

  /** The session's preparer, made again when the queue or the settings it read changed. */
  function preparerFor(queue: QueueItem[], settings: AppSettings, start: number) {
    const current = preparerRef.current
    if (current?.queue === queue && current.preparer.key === preparationKey(settings)) return current.preparer
    disposePreparer()
    const preparer = new SentencePreparer(queue.map((item) => item.sentence), settings)
    preparerRef.current = { queue, preparer }
    void preparer.warm(start)
    return preparer
  }

  async function run(queue: QueueItem[], start: number) {
    const runId = ++runRef.current
    stopTTS()
    const settings = loadSettings()
    if (backgroundPlaybackUsable(settings)) { await runBackground(queue, start, runId, settings); return }
    endBackground()
    await runForeground(queue, start, runId, settings)
  }

  /** Ends the background path's state: its element, its preparer and the clips it is still fetching. */
  function endBackground() {
    stopBackgroundAudio()
    disposePreparer()
    setBackground(false)
  }

  /** The run for the foreground path: a clip per reading, the interval waited on a timer. */
  async function runForeground(queue: QueueItem[], start: number, runId: number, settings: AppSettings) {
    const isCancelled = () => runRef.current !== runId
    let first = true
    for (let i = start; i < queue.length; i++) {
      if (isCancelled()) return
      const item = queue[i]
      if (isGone(item)) continue
      const stopItem = () => isCancelled() || isGone(item)
      // Every sentence after the first waits the interval. A pause cut short by a
      // removal ends at once, so the next word still waits one interval, not two.
      if (!first) {
        waitingRef.current = { runId, index: i }
        await pauseBetweenSentences(settings, stopItem)
        if (isCancelled()) return
        waitingRef.current = null
        if (isGone(item)) continue
      }
      first = false
      update({ queue, index: i, paused: false })
      try {
        await playSentence(item.sentence, settings, stopItem)
      } catch (err) {
        if (isCancelled()) return
        if (isGone(item)) continue
        console.error('[usePlayAll] play-all failed:', err)
        update(null)
        return
      }
    }
    if (!isCancelled()) update(null)
  }

  /**
   * The run for the background path. The interval is part of each sentence's
   * audio, so the loop never waits on a timer. It must reach holdWithSilence
   * before its first await: called within a tap, that is what lets the element
   * play on later without one.
   */
  async function runBackground(queue: QueueItem[], start: number, runId: number, settings: AppSettings) {
    const isCancelled = () => runRef.current !== runId
    const preparer = preparerFor(queue, settings, start)
    setBackground(true)
    let first = true
    let failedInARow = 0
    // Whether this run has played a sentence: until then, failures may mean the voice is not reachable at all.
    let played = false
    const fail = (err: unknown) => {
      console.error('[usePlayAll] background play-all failed:', err)
      endBackground()
      update(null)
    }
    for (let i = start; i < queue.length; i++) {
      if (isCancelled()) return
      const item = queue[i]
      if (isGone(item)) continue
      update({ queue, index: i, paused: false })
      if (first || !preparer.isReady(i)) holdWithSilence()
      first = false
      let joined
      try {
        joined = await preparer.prepare(i)
        failedInARow = 0
      } catch (err) {
        if (isCancelled()) return
        if (isGone(item)) continue
        // A sentence that cannot be fetched is skipped, so one bad clip does not end the session
        // (the foreground path reads it with the browser voice, which cannot play here).
        // Several in a row mean the voice itself is failing.
        if (++failedInARow < MAX_FAILED_IN_A_ROW) {
          console.warn(`[usePlayAll] skipping sentence ${i + 1}, which could not be prepared:`, err)
          continue
        }
        // Nothing has played: the voice looked usable but is not (a local voice not running or still
        // starting, a 127.0.0.1 engine seen from a phone). Read the session the foreground way
        // instead, which falls back to the browser voice, rather than end it having read nothing.
        if (!played) {
          console.warn('[usePlayAll] the voice produced no audio file; playing in the foreground instead:', err)
          endBackground()
          await runForeground(queue, start, runId, settings)
          return
        }
        fail(err)
        return
      }
      if (isCancelled()) return
      if (isGone(item)) continue
      played = true
      preparer.forgetBefore(i)
      playingRef.current = { runId, index: i, speechEndSec: joined.speechEndSec }
      // Ready before this one ends, so `ended` can switch to it at once.
      const ahead = findListed(queue, i + 1, 1)
      if (ahead >= 0) preparer.prepare(ahead).catch(() => {})
      try {
        await playJoined(joined.wav)
      } catch (err) {
        if (isCancelled()) return
        if (isGone(item)) continue
        fail(err)
        return
      }
    }
    if (!isCancelled()) {
      endBackground()
      update(null)
    }
  }

  // A word hidden by the search or letter filter while it is read: cut its audio, as
  // removeWord does for a deletion, so the run moves on rather than reading it to the end.
  // The foreground path checks isGone between clips itself. The latest session is read,
  // as the run may have moved past the word before this render.
  useEffect(() => {
    const s = sessionRef.current
    if (!background || !s || s.paused) return
    const item = s.queue[s.index]
    if (cutRef.current === item || !isGone(item)) return
    cutRef.current = item
    stopBackgroundAudio()
  })

  /** Reads every sentence of the given words, in order. The words are taken as they are now. */
  function start(words: Word[]) {
    const queue = words.flatMap((word) =>
      sentencesInListOrder(word.sentences).map((sentence, i) => ({ word, sentence, position: i + 1 })),
    )
    if (queue.length === 0) return
    removedRef.current = new Set()
    void run(queue, 0)
  }

  function stop() {
    runRef.current += 1
    stopTTS()
    endBackground()
    update(null)
  }

  function pause() {
    const s = sessionRef.current
    if (!s || s.paused) return
    // Paused between two sentences: resume reads the next one, as the one shown has been read.
    let waiting = waitingRef.current?.runId === runRef.current ? findListed(s.queue, waitingRef.current.index, 1) : -1
    // On the background path the interval is the end of the sentence's audio.
    const playing = playingRef.current
    if (playing?.runId === runRef.current && playing.index === s.index && backgroundPosition() >= playing.speechEndSec) {
      waiting = findListed(s.queue, s.index + 1, 1)
    }
    runRef.current += 1
    stopTTS()
    stopBackgroundAudio()
    update({ ...s, index: waiting >= 0 ? waiting : s.index, paused: true })
  }

  function resume() {
    const s = sessionRef.current
    if (s?.paused) void run(s.queue, s.index)
  }

  function moveTo(index: number) {
    const s = sessionRef.current
    if (!s || index < 0 || index >= s.queue.length || isGone(s.queue[index])) return
    void run(s.queue, index)
  }

  /** Marks a word as leaving the list, so the session moves past it. */
  function removeWord(wordId: string) {
    removedRef.current.add(wordId)
    const s = sessionRef.current
    if (!s || s.queue[s.index].word.id !== wordId) return
    if (!s.paused) { cutRef.current = s.queue[s.index]; stopTTS(); stopBackgroundAudio(); return }
    // Paused on the word: point at the next listed sentence, so the bar does not show a word that is gone.
    const next = findListed(s.queue, s.index + 1, 1)
    update(next < 0 ? null : { ...s, index: next })
  }

  const nextIndex = session ? findListed(session.queue, session.index + 1, 1) : -1
  const previousIndex = session ? findListed(session.queue, session.index - 1, -1) : -1

  // The lock screen's controls and the interruption handler call the latest of these.
  const controlsRef = useRef({ pause, resume, stop, next: () => moveTo(nextIndex), previous: () => moveTo(previousIndex) })
  controlsRef.current = { pause, resume, stop, next: () => moveTo(nextIndex), previous: () => moveTo(previousIndex) }

  const active = background && session !== null
  useEffect(() => {
    if (!active) return
    setBackgroundInterruptHandler(() => controlsRef.current.pause())
    const ms = 'mediaSession' in navigator ? navigator.mediaSession : null
    const actions: [MediaSessionAction, () => void][] = [
      ['play', () => controlsRef.current.resume()],
      ['pause', () => controlsRef.current.pause()],
      ['stop', () => controlsRef.current.stop()],
      ['nexttrack', () => controlsRef.current.next()],
      ['previoustrack', () => controlsRef.current.previous()],
    ]
    for (const [action, handler] of actions) {
      try { ms?.setActionHandler(action, handler) } catch { /* an action this browser does not know */ }
    }
    return () => {
      setBackgroundInterruptHandler(null)
      if (!ms) return
      for (const [action] of actions) {
        try { ms.setActionHandler(action, null) } catch { /* as above */ }
      }
      ms.metadata = null
      ms.playbackState = 'none'
    }
  }, [active])

  const shown = active ? session.queue[session.index] : null
  const paused = session?.paused ?? false
  useEffect(() => {
    const ms = 'mediaSession' in navigator ? navigator.mediaSession : null
    if (!shown || !ms) return
    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: shown.sentence.english,
        artist: shown.sentence.japanese,
        album: shown.word.word,
        artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
      })
    }
    ms.playbackState = paused ? 'paused' : 'playing'
  }, [shown, paused])

  return {
    session,
    current: session ? session.queue[session.index] : null,
    start,
    stop,
    pause,
    resume,
    moveTo,
    next: () => moveTo(nextIndex),
    previous: () => moveTo(previousIndex),
    hasNext: nextIndex >= 0,
    hasPrevious: previousIndex >= 0,
    isGone,
    removeWord,
  }
}
