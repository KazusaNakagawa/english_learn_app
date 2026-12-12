import { useLayoutEffect, useRef } from 'react'
import { Pause, Play, SkipForward, Square } from 'lucide-react'
import { CoverTile } from '@/components/CoverTile'
import { coverGradient } from '@/lib/coverArt'
import type { QueueItem } from '@/hooks/usePlayAll'

/** The bar's height while it is shown; unset otherwise. Class names spell it out, as Tailwind needs literal strings. */
export const NOW_PLAYING_HEIGHT_VAR = '--now-playing-h'

interface Props {
  playing: QueueItem
  paused: boolean
  onPause: () => void
  onResume: () => void
  onNext: () => void
  hasNext: boolean
  onStop: () => void
  /** Tapping the bar, outside its buttons: opens the full-screen player. */
  onOpen: () => void
}

/**
 * What play-all is reading, above the tab bar: the web counterpart of the iOS
 * MiniPlayerView. It follows each sentence as it starts. Resume reads the
 * sentence again from its start: a speech clip cannot resume where it stopped.
 *
 * While shown, it publishes its height as --now-playing-h on <html>. The other
 * things fixed above the tab bar (the app notices, the zundamon avatar, the
 * undo toast) add it to their offset, so none of them covers the stop button.
 */
const BUTTON = 'shrink-0 size-9 rounded-full flex items-center justify-center hover:bg-white/15 active:bg-white/25 disabled:opacity-40 disabled:pointer-events-none'

export function NowPlayingBar({ playing: { word, sentence, position }, paused, onPause, onResume, onNext, hasNext, onStop, onOpen }: Props) {
  const total = word.sentences.length
  const ref = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const publish = () => root.style.setProperty(NOW_PLAYING_HEIGHT_VAR, `${el.offsetHeight}px`)
    publish()
    // The height only changes with the text size, but a stale offset would put a notice back over the bar.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish)
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      root.style.removeProperty(NOW_PLAYING_HEIGHT_VAR)
    }
  }, [])

  return (
    <section ref={ref} aria-label="再生中" className="fixed inset-x-0 bottom-16 z-30 px-2 pb-1.5">
      <div
        className="relative max-w-2xl mx-auto rounded-lg overflow-hidden shadow-lg text-white"
        style={{ backgroundImage: `linear-gradient(rgb(0 0 0 / 0.18), rgb(0 0 0 / 0.18)), ${coverGradient(word.word)}` }}
      >
        <div className="flex items-center gap-2.5 pl-2 pr-1.5 py-2">
          <button
            type="button"
            onClick={onOpen}
            aria-label="プレイヤーを開く"
            aria-haspopup="dialog"
            className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
          >
            <CoverTile word={word.word} className="size-[42px] rounded text-lg" />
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
            onClick={paused ? onResume : onPause}
            aria-label={paused ? '再開' : '一時停止'}
            className={BUTTON}
          >
            {paused ? <Play size={20} fill="currentColor" /> : <Pause size={20} fill="currentColor" />}
          </button>
          <button type="button" onClick={onNext} disabled={!hasNext} aria-label="次の例文" className={BUTTON}>
            <SkipForward size={20} fill="currentColor" />
          </button>
          <button type="button" onClick={onStop} aria-label="停止" className={BUTTON}>
            <Square size={16} fill="currentColor" />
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
