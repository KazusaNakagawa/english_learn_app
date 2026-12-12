import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import SentenceListPage from '@/pages/SentenceListPage'
import { SAMPLE_WORDS } from '@/test/fixtures/sampleWords'
import * as AudioService from '@/services/AudioService'
import { useWakeLock } from '@/hooks/useWakeLock'

vi.mock('@/services/AudioService', () => ({
  playTTS: vi.fn().mockResolvedValue('webspeech'),
  stopTTS: vi.fn(),
}))

vi.mock('@/hooks/useWakeLock', () => ({ useWakeLock: vi.fn() }))
/** Whether the page currently asks to keep the screen on. */
const screenKeptOn = () => vi.mocked(useWakeLock).mock.lastCall?.[0]

vi.mock('@/services/SettingsService', () => ({
  loadSettings: () => ({
    enVoice: 'default',
    jaVoice: 'default',
    voicevoxStyle: '3',
    voicevoxEndpoint: '',
    voicevoxApiKey: '',
    intervalSec: 0,
    playPattern: 'en-en',
  }),
}))

const mockNavigate = vi.fn()
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>()
  return { ...actual, useNavigate: () => mockNavigate }
})

const word = SAMPLE_WORDS[0]

async function renderPage() {
  const view = render(
    <MemoryRouter initialEntries={[`/words/${word.id}/sentences`]}>
      <Routes>
        <Route path="/words/:id/sentences" element={<SentenceListPage />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByText(word.word)
  return view
}

describe('SentenceListPage', () => {
  beforeEach(() => {
    mockNavigate.mockClear()
    vi.mocked(AudioService.stopTTS).mockClear()
    vi.mocked(AudioService.playTTS).mockClear()
  })

  it('renders the word heading', async () => {
    await renderPage()
    expect(screen.getByText(word.word)).toBeInTheDocument()
  })

  it('renders all sentences', async () => {
    await renderPage()
    for (const sentence of word.sentences) {
      expect(screen.getByText(sentence.english)).toBeInTheDocument()
    }
  })

  it('sentence row click navigates to PronunciationPage', async () => {
    await renderPage()
    const firstSentence = word.sentences[0]
    // Row aria-label ends with "— 発音練習へ"
    const row = screen.getByRole('button', {
      name: `${firstSentence.english} — 発音練習へ`,
    })
    await userEvent.click(row)
    expect(mockNavigate).toHaveBeenCalledWith(
      `/words/${word.id}/pronunciation/${firstSentence.id}`,
    )
  })

  it('play button click does NOT navigate to PronunciationPage', async () => {
    await renderPage()
    const firstSentence = word.sentences[0]
    // Play button aria-label is 「...」を再生
    const playButton = screen.getByLabelText(`「${firstSentence.english}」を再生`)
    await userEvent.click(playButton)
    expect(mockNavigate).not.toHaveBeenCalledWith(
      expect.stringContaining('/pronunciation/'),
    )
  })

  it('play button has accessible aria-label', async () => {
    await renderPage()
    const firstSentence = word.sentences[0]
    expect(
      screen.getByLabelText(`「${firstSentence.english}」を再生`),
    ).toBeInTheDocument()
  })

  it('calls stopTTS on unmount', async () => {
    const { unmount } = await renderPage()
    unmount()
    expect(AudioService.stopTTS).toHaveBeenCalled()
  })

  it('edit button opens the edit page', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: '編集' }))
    expect(mockNavigate).toHaveBeenCalledWith(`/words/${word.id}/edit`)
  })

  it('back button navigates to word list', async () => {
    await renderPage()
    await userEvent.click(screen.getByText('単語一覧'))
    expect(mockNavigate).toHaveBeenCalledWith('/')
  })

  it('shows a message when the words cannot be loaded', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<MemoryRouter initialEntries={['/words/any/sentences']}><Routes><Route path="/words/:id/sentences" element={<SentenceListPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('単語データを読み込めませんでした')).toBeInTheDocument()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows not found for an unknown word', async () => {
    render(<MemoryRouter initialEntries={['/words/missing/sentences']}><Routes><Route path="/words/:id/sentences" element={<SentenceListPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('単語が見つかりません')).toBeInTheDocument()
  })

  describe('stopping and replaying while audio is still pending', () => {
    type Resolve = (source: AudioService.PlaySource) => void

    function holdNextPlay(): Resolve {
      let resolve: Resolve = () => {}
      vi.mocked(AudioService.playTTS).mockImplementationOnce(
        () => new Promise((r) => { resolve = r }),
      )
      return (source) => resolve(source)
    }

    const settle = (action: () => void) =>
      act(async () => {
        action()
        await new Promise((resolve) => setTimeout(resolve, 20))
      })

    it('does not resume a stopped sentence loop alongside the new one', async () => {
      await renderPage()
      const sentence = word.sentences[0]
      const stale = holdNextPlay()
      holdNextPlay()

      await userEvent.click(screen.getByLabelText(`「${sentence.english}」を再生`))
      await userEvent.click(screen.getByLabelText(`「${sentence.english}」の再生を停止`))
      await userEvent.click(screen.getByLabelText(`「${sentence.english}」を再生`))
      expect(AudioService.playTTS).toHaveBeenCalledTimes(2)

      await settle(() => stale('cancelled'))

      expect(AudioService.playTTS).toHaveBeenCalledTimes(2)
      expect(screen.getByLabelText(`「${sentence.english}」の再生を停止`)).toBeInTheDocument()
    })

    it('keeps the screen on through a sentence run, until it is stopped (#346)', async () => {
      await renderPage()
      holdNextPlay()
      const sentence = word.sentences[0]
      expect(screenKeptOn()).toBe(false)

      await userEvent.click(screen.getByLabelText(`「${sentence.english}」を再生`))
      expect(screenKeptOn()).toBe(true)

      await userEvent.click(screen.getByLabelText(`「${sentence.english}」の再生を停止`))
      expect(screenKeptOn()).toBe(false)
    })

    it('does not keep the screen on for a single word', async () => {
      await renderPage()
      holdNextPlay()

      await userEvent.click(screen.getByRole('button', { name: '英語を聞く' }))

      expect(screen.getByRole('button', { name: `「${word.word}」の再生を停止` })).toBeInTheDocument()
      expect(screenKeptOn()).toBe(false)
    })

    it('shows a stop label on the playing word button, inside its accessible name', async () => {
      await renderPage()
      holdNextPlay()

      await userEvent.click(screen.getByRole('button', { name: '英語を聞く' }))

      const stop = screen.getByRole('button', { name: `「${word.word}」の再生を停止` })
      expect(stop).toHaveTextContent('停止')
      expect(stop).not.toHaveTextContent('英語')
      expect(stop.getAttribute('aria-label')).toContain(stop.textContent!.trim())
    })

    it('keeps the new word playback active when the stopped call resolves late', async () => {
      await renderPage()
      const stale = holdNextPlay()
      const current = holdNextPlay()

      await userEvent.click(screen.getByRole('button', { name: '英語を聞く' }))
      await userEvent.click(screen.getByLabelText(`「${word.word}」の再生を停止`))
      await userEvent.click(screen.getByRole('button', { name: '英語を聞く' }))

      await settle(() => stale('cancelled'))
      expect(screen.getByLabelText(`「${word.word}」の再生を停止`)).toBeInTheDocument()

      await settle(() => current('webspeech'))
      expect(screen.getByRole('button', { name: '英語を聞く' })).toBeInTheDocument()
    })
  })
})
