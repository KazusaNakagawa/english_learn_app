import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('unlockSpeechOnFirstGesture', () => {
  let speak: ReturnType<typeof vi.fn>
  // Listeners live on the shared document, so each test removes its own.
  let disposers: (() => void)[] = []

  beforeEach(() => {
    vi.resetModules()
    speak = vi.fn()
    vi.stubGlobal('speechSynthesis', { speak, cancel: vi.fn(), getVoices: () => [] })
    vi.stubGlobal('SpeechSynthesisUtterance', class { volume = 1; constructor(public text: string) {} })
  })

  afterEach(() => {
    disposers.forEach((dispose) => dispose())
    disposers = []
    vi.unstubAllGlobals()
  })

  async function install() {
    const { unlockSpeechOnFirstGesture } = await import('@/lib/unlockSpeech')
    const dispose = unlockSpeechOnFirstGesture(document)
    disposers.push(dispose)
    return dispose
  }

  it('speaks nothing before the first tap', async () => {
    await install()
    expect(speak).not.toHaveBeenCalled()
  })

  it('speaks one silent, empty utterance inside the first tap', async () => {
    await install()
    document.dispatchEvent(new Event('touchend'))
    expect(speak).toHaveBeenCalledOnce()
    expect(speak.mock.calls[0][0]).toMatchObject({ text: '', volume: 0 })
  })

  it('unlocks on a click as well, and only once across both events', async () => {
    await install()
    document.dispatchEvent(new MouseEvent('click'))
    document.dispatchEvent(new Event('touchend'))
    document.dispatchEvent(new MouseEvent('click'))
    expect(speak).toHaveBeenCalledOnce()
  })

  it('does nothing where the browser has no speech synthesis', async () => {
    vi.stubGlobal('speechSynthesis', undefined)
    await install()
    expect(() => document.dispatchEvent(new MouseEvent('click'))).not.toThrow()
  })

  it('stops listening when disposed before any tap', async () => {
    const dispose = await install()
    dispose()
    document.dispatchEvent(new MouseEvent('click'))
    expect(speak).not.toHaveBeenCalled()
  })
})
