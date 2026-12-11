/**
 * A word's cover tile colours, chosen as the iOS app's CoverArtView does, so a
 * word looks the same on both.
 */

/** The iOS palettes, as Color(hue:saturation:brightness:) values. */
const PALETTES: [number, number, number][][] = [
  [[0.65, 0.70, 0.80], [0.75, 0.60, 0.90]],
  [[0.00, 0.70, 0.80], [0.08, 0.60, 0.90]],
  [[0.30, 0.70, 0.65], [0.42, 0.60, 0.78]],
  [[0.50, 0.70, 0.80], [0.60, 0.60, 0.90]],
  [[0.85, 0.65, 0.80], [0.95, 0.60, 0.90]],
  [[0.10, 0.80, 0.90], [0.15, 0.70, 0.80]],
]

/** CSS has no HSB, so the iOS values are converted to HSL. */
function hsbToHsl([h, s, v]: [number, number, number]): string {
  const l = v * (1 - s / 2)
  const sl = l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l)
  return `hsl(${Math.round(h * 360)} ${Math.round(sl * 100)}% ${Math.round(l * 100)}%)`
}

/**
 * DJB2 over the word's code points, wrapping at 64 bits as Swift's &* and &+
 * do on Int, so long words land on the same palette as on iOS.
 */
function djb2(word: string): bigint {
  let hash = 5381n
  for (const ch of word) hash = BigInt.asIntN(64, hash * 33n + BigInt(ch.codePointAt(0) ?? 0))
  return hash
}

/** The tile's two gradient colours, top-left to bottom-right. */
export function coverColors(word: string): [string, string] {
  const n = BigInt(PALETTES.length)
  const [a, b] = PALETTES[Number(((djb2(word) % n) + n) % n)]
  return [hsbToHsl(a), hsbToHsl(b)]
}

export function coverGradient(word: string): string {
  const [a, b] = coverColors(word)
  return `linear-gradient(135deg, ${a}, ${b})`
}
