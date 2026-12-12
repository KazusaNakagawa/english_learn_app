import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useWakeLock } from '@/hooks/useWakeLock'

class FakeSentinel extends EventTarget {
  released = false
  release = vi.fn(async () => {
    if (this.released) return
    this.released = true
    this.dispatchEvent(new Event('release'))
  })
}

let sentinels: FakeSentinel[]
let request: ReturnType<typeof vi.fn>
let visibility: DocumentVisibilityState

function setVisibility(state: DocumentVisibilityState) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  sentinels = []
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  request = vi.fn(async () => {
    const s = new FakeSentinel()
    sentinels.push(s)
    return s
  })
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  delete (navigator as { wakeLock?: unknown }).wakeLock
})

describe('useWakeLock', () => {
  it('requests a screen lock while active', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
  })

  it('requests nothing while inactive', () => {
    renderHook(() => useWakeLock(false))
    expect(request).not.toHaveBeenCalled()
  })

  it('releases the lock when it becomes inactive', async () => {
    const { rerender } = renderHook(({ active }) => useWakeLock(active), { initialProps: { active: true } })
    await waitFor(() => expect(sentinels).toHaveLength(1))
    rerender({ active: false })
    expect(sentinels[0].release).toHaveBeenCalled()
  })

  it('releases the lock on unmount', async () => {
    const { unmount } = renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    unmount()
    expect(sentinels[0].release).toHaveBeenCalled()
  })

  it('releases a lock granted after it became inactive', async () => {
    let grant!: (s: FakeSentinel) => void
    request.mockImplementationOnce(() => new Promise((resolve) => { grant = resolve }))
    const { rerender } = renderHook(({ active }) => useWakeLock(active), { initialProps: { active: true } })
    rerender({ active: false })
    const late = new FakeSentinel()
    grant(late)
    await waitFor(() => expect(late.release).toHaveBeenCalled())
  })

  it('takes the lock again when the page comes back while active', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    // The browser releases the lock itself when the page is hidden.
    setVisibility('hidden')
    await sentinels[0].release()
    setVisibility('visible')
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  })

  it('does not request a second lock while one is held', async () => {
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(sentinels).toHaveLength(1))
    setVisibility('visible')
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('does not request while the page is hidden', () => {
    visibility = 'hidden'
    renderHook(() => useWakeLock(true))
    expect(request).not.toHaveBeenCalled()
  })

  it('does nothing without the Wake Lock API', () => {
    delete (navigator as { wakeLock?: unknown }).wakeLock
    const error = vi.spyOn(console, 'error')
    expect(() => renderHook(() => useWakeLock(true))).not.toThrow()
    expect(error).not.toHaveBeenCalled()
  })

  it('swallows a rejected request without a console error', async () => {
    request.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
    const error = vi.spyOn(console, 'error')
    renderHook(() => useWakeLock(true))
    await waitFor(() => expect(request).toHaveBeenCalled())
    await Promise.resolve()
    expect(error).not.toHaveBeenCalled()
  })
})
