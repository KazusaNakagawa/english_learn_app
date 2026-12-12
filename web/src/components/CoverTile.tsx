import { coverGradient } from '@/lib/coverArt'
import { cn } from '@/lib/utils'

/** A word's cover: its first letter on the word's gradient, as the iOS CoverArtView draws it. Size and radius come from className. */
export function CoverTile({ word, className }: { word: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('shrink-0 flex items-center justify-center font-bold text-white ring-1 ring-white/25', className)}
      style={{ backgroundImage: coverGradient(word) }}
    >
      {(word[0] ?? '?').toUpperCase()}
    </span>
  )
}
