/**
 * iOS WebKit (Safari, and Chrome on iOS) ignores speechSynthesis.speak() until
 * the page has called it once while handling a tap. Playback calls speak()
 * only after awaits (loading the voice list can take seconds there), so the
 * first clip was dropped without an end or error event and timed out (#322).
 *
 * Speaking one silent, empty utterance inside the first tap lifts that
 * restriction for the rest of the page's life. Listens in the capture phase so
 * it runs before the tapped button's own handler. Returns a dispose function.
 */
export function unlockSpeechOnFirstGesture(target: Document = document): () => void {
  const events = ['touchend', 'click'] as const
  const dispose = () => events.forEach((type) => target.removeEventListener(type, unlock, true))
  function unlock() {
    dispose()
    const synth = window.speechSynthesis
    if (!synth) return
    const utterance = new SpeechSynthesisUtterance('')
    utterance.volume = 0
    synth.speak(utterance)
  }
  events.forEach((type) => target.addEventListener(type, unlock, true))
  return dispose
}
