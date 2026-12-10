/**
 * Continuous playback of sentences, shared by the per-word play-all on the
 * sentence list and the play-all on the word list (#326).
 */
import { playTTS, type VoiceType } from '@/services/AudioService'
import { resolveVoicevox } from '@/lib/voicevox'
import type { AppSettings } from '@/services/SettingsService'
import type { Sentence } from '@/types/word'

/** A word's sentences by category, categories in name order: how the sentence list shows them. */
export function groupByCategory(sentences: Sentence[]): [string, Sentence[]][] {
  const map = new Map<string, Sentence[]>()
  for (const s of sentences) {
    const key = s.category || 'その他'
    const arr = map.get(key) ?? []
    arr.push(s)
    map.set(key, arr)
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
}

/** The order continuous playback reads a word's sentences in: the order the sentence list shows. */
export function sentencesInListOrder(sentences: Sentence[]): Sentence[] {
  return groupByCategory(sentences).flatMap(([, sents]) => sents)
}

/** How often a pause checks whether it should end early. */
const CANCEL_POLL_MS = 50

/** Waits sec seconds, or less once isCancelled() turns true, so a stop or skip is not held up by a pause. */
function sleep(sec: number, isCancelled: () => boolean) {
  return new Promise<void>((resolve) => {
    const end = Date.now() + sec * 1000
    const tick = () => {
      const left = end - Date.now()
      if (left <= 0 || isCancelled()) { resolve(); return }
      setTimeout(tick, Math.min(left, CANCEL_POLL_MS))
    }
    tick()
  })
}

/**
 * The interval continuous playback leaves between two sentences, the same as
 * between the clips of one: playSentence ends on its last clip with no pause.
 */
export function pauseBetweenSentences(settings: AppSettings, isCancelled: () => boolean): Promise<void> {
  return sleep(settings.intervalSec, isCancelled)
}

/**
 * Reads one sentence with the 連続再生設定 pattern: English, then Japanese and
 * English again (bilingual) or English again, with the interval between clips.
 * Returns early once isCancelled() is true; a playback error rejects.
 */
export async function playSentence(sentence: Sentence, settings: AppSettings, isCancelled: () => boolean): Promise<void> {
  const voicevox = resolveVoicevox(settings)
  const speak = (lang: 'en' | 'ja') =>
    playTTS(lang === 'en' ? sentence.english : sentence.japanese, {
      voice: (lang === 'en' ? settings.enVoice : settings.jaVoice) as VoiceType,
      speakerId: settings.voicevoxStyle,
      ...voicevox,
      lang,
    })

  await speak('en')
  if (isCancelled()) return
  await sleep(settings.intervalSec, isCancelled)
  if (isCancelled()) return

  if (settings.playPattern === 'bilingual') {
    await speak('ja')
    if (isCancelled()) return
    await sleep(settings.intervalSec, isCancelled)
    if (isCancelled()) return
  }
  await speak('en')
}
