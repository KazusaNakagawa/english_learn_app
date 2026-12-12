import { useEffect, useRef, useState } from 'react'
import { useWakeLock } from '@/hooks/useWakeLock'
import { stopTTS } from '@/services/AudioService'
import { loadSettings } from '@/services/SettingsService'
import { pauseBetweenSentences, playSentence, sentencesInListOrder } from '@/services/sentencePlayback'
import type { Sentence, Word } from '@/types/word'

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

  // End a run when the page goes, so it starts no next clip. The page stops the audio itself.
  useEffect(() => () => { runRef.current += 1 }, [])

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

  async function run(queue: QueueItem[], start: number) {
    const runId = ++runRef.current
    const isCancelled = () => runRef.current !== runId
    stopTTS()
    const settings = loadSettings()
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
    update(null)
  }

  function pause() {
    const s = sessionRef.current
    if (!s || s.paused) return
    // Paused between two sentences: resume reads the next one, as the one shown has been read.
    const waiting = waitingRef.current?.runId === runRef.current ? findListed(s.queue, waitingRef.current.index, 1) : -1
    runRef.current += 1
    stopTTS()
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
    if (!s.paused) { stopTTS(); return }
    // Paused on the word: point at the next listed sentence, so the bar does not show a word that is gone.
    const next = findListed(s.queue, s.index + 1, 1)
    update(next < 0 ? null : { ...s, index: next })
  }

  const nextIndex = session ? findListed(session.queue, session.index + 1, 1) : -1
  const previousIndex = session ? findListed(session.queue, session.index - 1, -1) : -1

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
