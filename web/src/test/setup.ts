import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
import { vi } from 'vitest'

// Every test seeds seven fixture words, not the 800 real ones, which would make
// each page test render 800 cards. sampleWords.test.ts checks the real data.
vi.mock('@/data/sampleWords', async () => {
  const { SAMPLE_WORDS } = await import('./fixtures/sampleWords')
  return { loadSampleWords: vi.fn(async () => SAMPLE_WORDS) }
})

// jsdom does not implement scrollIntoView
window.HTMLElement.prototype.scrollIntoView = () => {}

// jsdom does not implement window.scrollTo
window.scrollTo = (() => {}) as typeof window.scrollTo

// jsdom does not implement Blob.text
Blob.prototype.text ??= function (this: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsText(this)
  })
}

// jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX and pointerId
if (!('PointerEvent' in window)) {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number
    pointerType: string
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 1
      this.pointerType = init.pointerType ?? 'touch'
    }
  }
  Object.assign(window, { PointerEvent: PointerEventPolyfill })
}
