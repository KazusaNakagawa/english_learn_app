import { act, render, screen } from '@testing-library/react'
import { HashRouter, MemoryRouter } from 'react-router'
import { afterEach, describe, it, expect, vi } from 'vitest'
import App from '@/App'
import { setZundamonSpeech } from '@/lib/zundamonSpeech'

vi.mock('@/services/AudioService', () => ({
  playTTS: vi.fn().mockResolvedValue('webspeech'),
  stopTTS: vi.fn(),
}))

describe('App', () => {
  it('renders the word list page heading', () => {
    render(
      <HashRouter>
        <App />
      </HashRouter>,
    )
    expect(screen.getByText('単語一覧')).toBeInTheDocument()
  })

  describe('zundamon avatar', () => {
    afterEach(() => {
      act(() => setZundamonSpeech(null))
      vi.unstubAllEnvs()
    })
    const renderApp = () => render(<HashRouter><App /></HashRouter>)

    it('is not shown unless VITE_ZUNDAMON_AVATAR is true', () => {
      vi.stubEnv('VITE_ZUNDAMON_AVATAR', '')
      renderApp()
      act(() => setZundamonSpeech({ audio: null, envelope: null }))
      expect(screen.queryByTestId('zundamon-avatar')).toBeNull()
    })

    it('is shown while zundamon speaks when VITE_ZUNDAMON_AVATAR is true', () => {
      vi.stubEnv('VITE_ZUNDAMON_AVATAR', 'true')
      renderApp()
      act(() => setZundamonSpeech({ audio: null, envelope: null }))
      expect(screen.getByTestId('zundamon-avatar')).toBeInTheDocument()
    })
  })

  // App reads VITE_DEV_TOOLS once at import, so each case imports a fresh copy.
  describe('/poc route', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      vi.doUnmock('@/pages/PocPage')
      vi.resetModules()
    })
    const renderAt = async (flag: string) => {
      vi.stubEnv('VITE_DEV_TOOLS', flag)
      vi.resetModules()
      // The real page probes Web Speech, which jsdom lacks; only the route is under test.
      vi.doMock('@/pages/PocPage', () => ({ default: () => <h1>PoC page</h1> }))
      const { default: FreshApp } = await import('@/App')
      render(<MemoryRouter initialEntries={['/poc']}><FreshApp /></MemoryRouter>)
    }

    it('does not exist unless VITE_DEV_TOOLS is true', async () => {
      await renderAt('')
      await act(async () => {})
      expect(screen.queryByText('PoC page')).toBeNull()
    })

    it('shows the PoC page when VITE_DEV_TOOLS is true', async () => {
      await renderAt('true')
      expect(await screen.findByText('PoC page')).toBeInTheDocument()
    })
  })
})
