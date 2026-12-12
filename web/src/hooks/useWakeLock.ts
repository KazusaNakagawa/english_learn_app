import { useEffect } from 'react'

/**
 * Keeps the screen on while active (#346), so a home-screen install on iPhone
 * does not auto-lock and suspend the page during hands-free listening.
 *
 * The browser drops the lock whenever the page is hidden, so it is taken again
 * when the page comes back. Where the Wake Lock API is missing or the request
 * is refused (low battery, an unsupported browser), playback simply goes on
 * without it: this is a convenience, not something to report.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    const wakeLock = navigator.wakeLock
    let sentinel: WakeLockSentinel | null = null
    let pending = false
    let disposed = false

    const acquire = () => {
      if (disposed || sentinel || pending || document.visibilityState !== 'visible') return
      pending = true
      wakeLock.request('screen').then(
        (granted) => {
          pending = false
          // Stopped while the request was in flight: give the lock straight back.
          if (disposed) { granted.release().catch(() => {}); return }
          sentinel = granted
          granted.addEventListener('release', () => { if (sentinel === granted) sentinel = null }, { once: true })
        },
        (err) => {
          pending = false
          console.debug('[useWakeLock] screen wake lock unavailable:', err)
        },
      )
    }

    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', acquire)
      sentinel?.release().catch(() => {})
      sentinel = null
    }
  }, [active])
}
