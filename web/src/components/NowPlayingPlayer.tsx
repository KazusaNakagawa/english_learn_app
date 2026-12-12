import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ListMusic, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { CoverTile } from '@/components/CoverTile'
import { coverColors } from '@/lib/coverArt'
import { cn } from '@/lib/utils'
import type { PlayAllSession, QueueItem } from '@/hooks/usePlayAll'

interface Props {
  session: PlayAllSession
  onPause: () => void
  onResume: () => void
  onNext: () => void
  onPrevious: () => void
  hasNext: boolean
  hasPrevious: boolean
  /** Starts reading from this queue index. */
  onMoveTo: (index: number) => void
  isGone: (item: QueueItem) => boolean
  onClose: () => void
}

/** How far down a drag must go to close the player, as on iOS. */
const CLOSE_DRAG_PX = 120
/** Movement before a press becomes a drag. Capturing earlier would take the click from the buttons under it. */
const DRAG_SLOP_PX = 8

/** The queue's words, each with the index of its first sentence. */
function wordsInQueue(queue: QueueItem[]) {
  const groups: { first: number; items: QueueItem[] }[] = []
  queue.forEach((item, i) => {
    const last = groups.at(-1)
    if (last && last.items[0].word.id === item.word.id) last.items.push(item)
    else groups.push({ first: i, items: [item] })
  })
  return groups
}

/**
 * The full-screen player for the word list's play-all (#335), the web
 * counterpart of the iOS NowPlayingView, with its queue (iOS FullPlayerView)
 * in place of the cover when toggled. The queue lists words rather than every
 * sentence, as a full word book holds thousands; the word being read lists its
 * sentences. Closes with its button, Escape, or a drag down.
 */
export function NowPlayingPlayer({ session, onPause, onResume, onNext, onPrevious, hasNext, hasPrevious, onMoveTo, isGone, onClose }: Props) {
  const { queue, index, paused } = session
  const { word, sentence, position } = queue[index]
  const [a, b] = coverColors(word.word)
  const [showQueue, setShowQueue] = useState(false)
  const [dragY, setDragY] = useState(0)
  const dragStartRef = useRef<number | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const currentRowRef = useRef<HTMLLIElement>(null)
  const groups = useMemo(() => wordsInQueue(queue), [queue])
  // The current item counts while paused on a word a search has since hidden, so the count never reads 0.
  const listed = queue.filter((item, i) => i === index || !isGone(item))
  const overall = listed.indexOf(queue[index]) + 1

  // A modal: focus moves in, the page behind stops scrolling, and focus goes back where it was.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      opener?.focus?.()
    }
  }, [])

  useLayoutEffect(() => {
    if (showQueue) currentRowRef.current?.scrollIntoView?.({ block: 'center' })
  }, [showQueue, word.id])

  const drag = {
    onPointerDown: (e: React.PointerEvent) => { dragStartRef.current = e.clientY },
    onPointerMove: (e: React.PointerEvent) => {
      if (dragStartRef.current === null) return
      const dy = Math.max(0, e.clientY - dragStartRef.current)
      if (dy < DRAG_SLOP_PX && dragY === 0) return
      if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.setPointerCapture?.(e.pointerId)
      setDragY(dy)
    },
    onPointerUp: () => {
      if (dragStartRef.current === null) return
      dragStartRef.current = null
      if (dragY > CLOSE_DRAG_PX) onClose()
      else setDragY(0)
    },
    onPointerCancel: () => { dragStartRef.current = null; setDragY(0) },
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="プレイヤー"
      className={cn('fixed inset-0 z-[60] text-white flex flex-col', dragY === 0 && 'transition-transform duration-300')}
      style={{
        transform: `translateY(${dragY}px)`,
        backgroundImage: `linear-gradient(to bottom, ${a} 0%, ${b} 22%, #1a1a1a 75%, #000 100%)`,
      }}
    >
      <div className="flex flex-col flex-1 min-h-0 w-full max-w-md mx-auto px-6 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        {/* Top chrome; dragging it down closes the player, in the queue view too. */}
        <div className="flex items-center touch-none select-none" {...drag}>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="閉じる" className="size-11 -ml-2 flex items-center justify-center rounded-full hover:bg-white/10">
            <ChevronDown size={22} />
          </button>
          <div className="flex-1 min-w-0 text-center">
            <p className="text-[11px] font-semibold text-white/70">再生中・全例文</p>
            <p className="text-[13px] font-semibold truncate">{word.word}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowQueue((v) => !v)}
            aria-label={showQueue ? 'キューを閉じる' : 'キューを表示'}
            aria-pressed={showQueue}
            className={cn('size-11 -mr-2 flex items-center justify-center rounded-full hover:bg-white/10', showQueue && 'bg-white/15')}
          >
            <ListMusic size={20} />
          </button>
        </div>

        {showQueue ? (
          <ol aria-label="キュー" className="flex-1 min-h-0 overflow-y-auto -mx-2 my-3 space-y-0.5">
            {groups.map(({ first, items }) => {
              const w = items[0].word
              const isCurrent = w.id === word.id
              if (!isCurrent && isGone(items[0])) return null
              return (
                <li key={w.id} ref={isCurrent ? currentRowRef : undefined}>
                  {isCurrent ? (
                    <div className="rounded-lg bg-white/12 py-1">
                      <p className="px-3 pt-1 pb-0.5 text-[13px] font-bold">{w.word}</p>
                      <ol aria-label={`「${w.word}」の例文`}>
                        {items.map((item, i) => {
                          const at = first + i
                          return (
                            <li key={item.sentence.id}>
                              <button
                                type="button"
                                onClick={() => onMoveTo(at)}
                                aria-current={at === index ? 'true' : undefined}
                                className={cn('w-full text-left px-3 py-1.5 text-[13px] leading-snug rounded-md hover:bg-white/10', at === index ? 'font-semibold text-white' : 'text-white/70')}
                              >
                                <span className="mr-1.5 text-[10px] tabular-nums text-white/50">{item.position}</span>
                                {item.sentence.english}
                              </button>
                            </li>
                          )
                        })}
                      </ol>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onMoveTo(first)}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-white/10"
                    >
                      <CoverTile word={w.word} className="size-9 rounded text-sm" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-semibold truncate">{w.word}</span>
                        <span className="block text-[11px] text-white/60 truncate">{w.meaning}</span>
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-white/50">{items.length} 例文</span>
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
        ) : (
          <div className="flex-1 min-h-0 flex items-center justify-center py-6 touch-none select-none" {...drag}>
            <CoverTile word={word.word} className="w-[min(72vw,300px,40vh)] aspect-square rounded-md text-8xl shadow-[0_16px_40px_rgb(0_0_0/0.45)]" />
          </div>
        )}

        {/* Track info */}
        <div className="space-y-1.5">
          <p className="text-2xl font-extrabold truncate">{word.word}</p>
          <p className="text-[15px] leading-snug line-clamp-3">{sentence.english}</p>
          <p className="text-[13px] leading-snug text-white/65 line-clamp-3">{sentence.japanese}</p>
        </div>

        {/* Progress through the word's sentences; no seeking, as a speech clip cannot seek. */}
        <div className="mt-5">
          <div className="h-1 rounded-full bg-white/25">
            <div className="h-full rounded-full bg-white transition-[width] duration-300" style={{ width: `${(position / word.sentences.length) * 100}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-white/70">
            <span>例文 {position} / {word.sentences.length}</span>
            <span>全体 {overall} / {listed.length}</span>
          </div>
        </div>

        {/* Controls */}
        <div className="mt-6 flex items-center justify-center gap-10">
          <button type="button" onClick={onPrevious} disabled={!hasPrevious} aria-label="前の例文" className="p-2 disabled:opacity-35">
            <SkipBack size={30} fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={paused ? onResume : onPause}
            aria-label={paused ? '再開' : '一時停止'}
            className="size-[72px] rounded-full bg-white text-black flex items-center justify-center shadow-[0_6px_18px_rgb(0_0_0/0.3)] active:scale-95 transition-transform"
          >
            {paused ? <Play size={30} fill="currentColor" className="ml-1" /> : <Pause size={30} fill="currentColor" />}
          </button>
          <button type="button" onClick={onNext} disabled={!hasNext} aria-label="次の例文" className="p-2 disabled:opacity-35">
            <SkipForward size={30} fill="currentColor" />
          </button>
        </div>
      </div>
    </div>
  )
}
