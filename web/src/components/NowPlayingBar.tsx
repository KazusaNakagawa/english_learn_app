import { Square } from 'lucide-react'
import { coverGradient } from '@/lib/coverArt'
import type { Sentence, Word } from '@/types/word'

export interface NowPlaying {
  word: Word
  sentence: Sentence
  /** 1-based position of the sentence among the word's, in the order they are read. */
  position: number
}

interface Props {
  playing: NowPlaying
  onStop: () => void
  /** Tapping the bar, outside the stop button. */
  onSelect: () => void
}

/**
 * What play-all is reading, above the tab bar: the web counterpart of the iOS
 * MiniPlayerView. It follows each sentence as it starts. There is no pause:
 * a speech clip cannot resume where it stopped, so stop is the only control.
 */
export function NowPlayingBar({ playing: { word, sentence, position }, onStop, onSelect }: Props) {
  const total = word.sentences.length
  return (
    <section aria-label="再生中" className="fixed inset-x-0 bottom-16 z-30 px-2 pb-1.5">
      <div
        className="relative max-w-2xl mx-auto rounded-lg overflow-hidden shadow-lg text-white"
        style={{ backgroundImage: `linear-gradient(rgb(0 0 0 / 0.18), rgb(0 0 0 / 0.18)), ${coverGradient(word.word)}` }}
      >
        <div className="flex items-center gap-2.5 pl-2 pr-1.5 py-2">
          <button
            type="button"
            onClick={onSelect}
            aria-label={`再生中の「${word.word}」へ移動`}
            className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
          >
            <span
              aria-hidden
              className="shrink-0 size-[42px] rounded flex items-center justify-center text-lg font-bold ring-1 ring-white/25"
              style={{ backgroundImage: coverGradient(word.word) }}
            >
              {(word.word[0] ?? '?').toUpperCase()}
            </span>
            <span className="flex-1 min-w-0">
              <span className="flex items-baseline gap-2">
                <span className="text-[13px] font-bold truncate">{word.word}</span>
                <span className="shrink-0 text-[10px] tabular-nums text-white/70">{position} / {total}</span>
              </span>
              <span className="block text-[12px] text-white/90 truncate">{sentence.english}</span>
              <span className="block text-[11px] text-white/65 truncate">{sentence.japanese}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="停止"
            className="shrink-0 size-10 rounded-full flex items-center justify-center hover:bg-white/15 active:bg-white/25"
          >
            <Square size={18} fill="currentColor" />
          </button>
        </div>
        {/* How far through the word's sentences play-all is, as the iOS progress line shows. */}
        <div className="absolute inset-x-2 bottom-[3px] h-0.5">
          <div className="h-full rounded-full bg-white/55 transition-[width] duration-300" style={{ width: `${(position / total) * 100}%` }} />
        </div>
      </div>
    </section>
  )
}
