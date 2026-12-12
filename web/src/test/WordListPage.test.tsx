import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { IDBFactory } from 'fake-indexeddb'
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import WordListPage from '@/pages/WordListPage'
import { SAMPLE_WORDS } from '@/test/fixtures/sampleWords'
import * as AudioService from '@/services/AudioService'
import { getArchivedWords, getWords } from '@/services/WordRepository'
import { sentencesInListOrder } from '@/services/sentencePlayback'
import { useWakeLock } from '@/hooks/useWakeLock'

vi.mock('@/services/AudioService', () => ({
  playTTS: vi.fn().mockResolvedValue('webspeech'),
  stopTTS: vi.fn(),
}))

vi.mock('@/hooks/useWakeLock', () => ({ useWakeLock: vi.fn() }))
/** Whether the page currently asks to keep the screen on. */
const screenKeptOn = () => vi.mocked(useWakeLock).mock.lastCall?.[0]

// No pause between clips (loadSettings clamps the stored interval), and each
// sentence read as English twice, so play-all runs through quickly. A test that
// needs the pause sets interval.sec and puts it back.
const interval = vi.hoisted(() => ({ sec: 0 }))
vi.mock('@/services/SettingsService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/SettingsService')>()
  return { ...actual, loadSettings: () => ({ ...actual.loadSettings(), intervalSec: interval.sec, playPattern: 'en-only' as const }) }
})

// Short enough for waitFor, long enough to act on the notice before it goes.
vi.mock('@/lib/ui', () => ({ UNDO_TOAST_MS: 300 }))

const mockNavigate = vi.fn()
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>()
  return { ...actual, useNavigate: () => mockNavigate }
})

async function renderPage() {
  const view = render(
    <MemoryRouter initialEntries={['/']}>
      <WordListPage />
    </MemoryRouter>,
  )
  await screen.findByText(SAMPLE_WORDS[0].word)
  return view
}

describe('WordListPage', () => {
  it('renders all sample words', async () => {
    await renderPage()
    for (const word of SAMPLE_WORDS) {
      expect(screen.getByText(word.word)).toBeInTheDocument()
    }
  })

  it('navigates to SentenceListPage on word card click', async () => {
    await renderPage()
    const firstWord = SAMPLE_WORDS[0]
    const card = screen.getByRole('button', { name: `${firstWord.word} — 例文一覧へ` })
    await userEvent.click(card)
    expect(mockNavigate).toHaveBeenCalledWith(`/words/${firstWord.id}/sentences`)
  })

  it('navigates on Enter key press', async () => {
    await renderPage()
    const firstWord = SAMPLE_WORDS[0]
    const card = screen.getByRole('button', { name: `${firstWord.word} — 例文一覧へ` })
    card.focus()
    await userEvent.keyboard('{Enter}')
    expect(mockNavigate).toHaveBeenCalledWith(`/words/${firstWord.id}/sentences`)
  })

  it('navigates on Space key press', async () => {
    await renderPage()
    const firstWord = SAMPLE_WORDS[0]
    const card = screen.getByRole('button', { name: `${firstWord.word} — 例文一覧へ` })
    card.focus()
    await userEvent.keyboard(' ')
    expect(mockNavigate).toHaveBeenCalledWith(`/words/${firstWord.id}/sentences`)
  })

  it('word card has tabIndex=0 for keyboard focus', async () => {
    await renderPage()
    const firstWord = SAMPLE_WORDS[0]
    const card = screen.getByRole('button', { name: `${firstWord.word} — 例文一覧へ` })
    expect(card).toHaveAttribute('tabindex', '0')
  })

  it('TTS button click does not navigate to sentence page', async () => {
    await renderPage()
    mockNavigate.mockClear()
    const ttsButtons = screen.getAllByTitle('英語を再生')
    await userEvent.click(ttsButtons[0])
    expect(mockNavigate).not.toHaveBeenCalledWith(expect.stringContaining('/sentences'))
  })

  it('shows a message when the words cannot be loaded', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<MemoryRouter initialEntries={['/']}><WordListPage /></MemoryRouter>)
    expect(await screen.findByText('単語データを読み込めませんでした')).toBeInTheDocument()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('playing every listed word (#326)', () => {
    const byWord = (a: { word: string }, b: { word: string }) => a.word.localeCompare(b.word)

    beforeEach(() => {
      vi.mocked(AudioService.stopTTS).mockClear()
      vi.mocked(AudioService.playTTS).mockReset().mockResolvedValue('webspeech')
    })

    it('plays the sentences of the filtered words only, in list order', async () => {
      await renderPage()
      const letter = SAMPLE_WORDS[0].word[0].toUpperCase()
      await userEvent.click(screen.getByRole('button', { name: letter }))
      const listed = SAMPLE_WORDS.filter((w) => w.word.toUpperCase().startsWith(letter)).sort(byWord)
      const expected = listed.flatMap((w) => sentencesInListOrder(w.sentences)).flatMap((s) => [s.english, s.english])
      expect(listed.length).toBeLessThan(SAMPLE_WORDS.length) // the filter really narrows the list
      expect(expected.length).toBeGreaterThan(0)

      await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

      await vi.waitFor(() => expect(screen.getByRole('button', { name: '全例文を再生' })).toBeInTheDocument())
      expect(vi.mocked(AudioService.playTTS).mock.calls.map(([text]) => text)).toEqual(expected)
    })

    it('stops at once and plays nothing more', async () => {
      vi.mocked(AudioService.playTTS).mockImplementation(() => new Promise(() => {}))
      await renderPage()
      await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))
      expect(AudioService.playTTS).toHaveBeenCalledOnce()

      await userEvent.click(screen.getByRole('button', { name: '再生を停止' }))

      expect(AudioService.stopTTS).toHaveBeenCalled()
      expect(screen.getByRole('button', { name: '全例文を再生' })).toBeInTheDocument()
      expect(AudioService.playTTS).toHaveBeenCalledOnce()
    })

    it('disables the per-word buttons and marks the word being played', async () => {
      vi.mocked(AudioService.playTTS).mockImplementation(() => new Promise(() => {}))
      await renderPage()
      await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

      for (const button of screen.getAllByTitle('英語を再生')) expect(button).toBeDisabled()
      const first = [...SAMPLE_WORDS].filter((w) => w.sentences.length > 0).sort(byWord)[0]
      expect(screen.getByRole('button', { name: `${first.word} — 例文一覧へ` })).toHaveAttribute('aria-current', 'true')
    })

    describe('the now-playing bar (#333)', () => {
      let pending: (() => void)[] = []
      const bar = () => screen.queryByRole('region', { name: '再生中' })

      beforeEach(() => {
        pending = []
        vi.mocked(AudioService.playTTS).mockImplementation(() => new Promise((r) => { pending.push(() => r('webspeech')) }))
      })

      it('is not shown until play-all starts', async () => {
        await renderPage()
        expect(bar()).toBeNull()
      })

      it('shows the sentence being read, and switches as the next one starts', async () => {
        const word = [...SAMPLE_WORDS].filter((w) => w.sentences.length > 1).sort(byWord)[0]
        const [first, second] = sentencesInListOrder(word.sentences)
        await renderPage()
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

        const region = bar()!
        expect(region).toHaveTextContent(word.word)
        expect(region).toHaveTextContent(first.english)
        expect(region).toHaveTextContent(first.japanese)
        expect(region).toHaveTextContent(`1 / ${word.sentences.length}`)

        // The en-only pattern reads each sentence twice.
        pending.shift()!()
        await vi.waitFor(() => expect(pending).toHaveLength(1))
        pending.shift()!()

        await vi.waitFor(() => expect(bar()).toHaveTextContent(second.english))
        expect(bar()).toHaveTextContent(second.japanese)
        expect(bar()).toHaveTextContent(`2 / ${word.sentences.length}`)
      })

      it('stops play-all from its own button and goes away', async () => {
        await renderPage()
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

        await userEvent.click(within(bar()!).getByRole('button', { name: '停止' }))

        expect(AudioService.stopTTS).toHaveBeenCalled()
        expect(bar()).toBeNull()
        expect(screen.getByRole('button', { name: '全例文を再生' })).toBeInTheDocument()
      })

      it('keeps the screen on while playing, not while paused or stopped (#346)', async () => {
        await renderPage()
        expect(screenKeptOn()).toBe(false)

        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))
        expect(screenKeptOn()).toBe(true)

        await userEvent.click(within(bar()!).getByRole('button', { name: '一時停止' }))
        expect(screenKeptOn()).toBe(false)

        await userEvent.click(within(bar()!).getByRole('button', { name: '再開' }))
        expect(screenKeptOn()).toBe(true)

        await userEvent.click(within(bar()!).getByRole('button', { name: '停止' }))
        expect(screenKeptOn()).toBe(false)
      })

      it('publishes its height while shown, so the notices above the tab bar clear it', async () => {
        const height = () => document.documentElement.style.getPropertyValue('--now-playing-h')
        await renderPage()
        expect(height()).toBe('')

        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))
        expect(height()).toMatch(/^\d+px$/)

        await userEvent.click(within(bar()!).getByRole('button', { name: '停止' }))
        expect(height()).toBe('')
      })

      it('opens the full-screen player when tapped, without leaving the list', async () => {
        const word = [...SAMPLE_WORDS].filter((w) => w.sentences.length > 0).sort(byWord)[0]
        await renderPage()
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

        await userEvent.click(within(bar()!).getByRole('button', { name: 'プレイヤーを開く' }))

        const dialog = screen.getByRole('dialog', { name: 'プレイヤー' })
        expect(dialog).toHaveTextContent(word.word)
        expect(dialog).toHaveTextContent(sentencesInListOrder(word.sentences)[0].english)
        expect(mockNavigate).not.toHaveBeenCalled()
      })
    })

    describe('moving through the queue (#335)', () => {
      // Clips stay pending until settled; stopTTS settles them, as the real one does.
      let pending: (() => void)[] = []
      const withSentences = () => SAMPLE_WORDS.filter((w) => w.sentences.length > 0).sort(byWord)
      const spoken = () => vi.mocked(AudioService.playTTS).mock.calls.map(([text]) => text)
      const bar = () => screen.getByRole('region', { name: '再生中' })
      const dialog = () => screen.queryByRole('dialog', { name: 'プレイヤー' })

      beforeEach(() => {
        vi.stubGlobal('indexedDB', new IDBFactory())
        pending = []
        vi.mocked(AudioService.playTTS).mockImplementation(() => new Promise((r) => { pending.push(() => r('webspeech')) }))
        vi.mocked(AudioService.stopTTS).mockImplementation(() => { pending.splice(0).forEach((settle) => settle()) })
      })

      afterEach(() => {
        vi.mocked(AudioService.stopTTS).mockReset()
        vi.unstubAllGlobals()
      })

      async function startPlayAll() {
        await renderPage()
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))
      }

      async function openPlayer() {
        await userEvent.click(within(bar()).getByRole('button', { name: 'プレイヤーを開く' }))
        return dialog()!
      }

      it('pauses, and resumes by reading the sentence again from its start', async () => {
        const [first] = sentencesInListOrder(withSentences()[0].sentences)
        await startPlayAll()

        await userEvent.click(within(bar()).getByRole('button', { name: '一時停止' }))
        await new Promise((r) => setTimeout(r, 20))
        expect(spoken()).toEqual([first.english]) // nothing more while paused
        expect(bar()).toHaveTextContent(first.english)

        await userEvent.click(within(bar()).getByRole('button', { name: '再開' }))
        expect(spoken()).toEqual([first.english, first.english])
        expect(within(bar()).getByRole('button', { name: '一時停止' })).toBeInTheDocument()
      })

      it('resumes on the next sentence when paused between two', async () => {
        const word = withSentences()[0]
        const [first, second] = sentencesInListOrder(word.sentences)
        interval.sec = 0.3
        try {
          await startPlayAll()
          pending.shift()!() // first.english, then the interval between its clips
          await vi.waitFor(() => expect(pending).toHaveLength(1))
          pending.shift()!() // its second clip ends: now waiting the interval before `second`

          await userEvent.click(within(bar()).getByRole('button', { name: '一時停止' }))
          await new Promise((r) => setTimeout(r, 350))
          expect(spoken()).toEqual([first.english, first.english]) // nothing more while paused

          await userEvent.click(within(bar()).getByRole('button', { name: '再開' }))
          expect(spoken().at(-1)).toBe(second.english)
          expect(bar()).toHaveTextContent(`2 / ${word.sentences.length}`)
        } finally {
          interval.sec = 0
        }
      })

      it('keeps counting the current sentence while paused on a word a search has hidden', async () => {
        const [a, b] = withSentences()
        await startPlayAll()
        await userEvent.click(within(bar()).getByRole('button', { name: '一時停止' }))

        await userEvent.type(screen.getByPlaceholderText('単語・日本語訳・発音記号を検索…'), b.word)
        const player = await openPlayer()

        expect(player).toHaveTextContent(/全体 1 \/ \d+/)
        await userEvent.click(within(player).getByRole('button', { name: 'キューを表示' }))
        expect(within(player).getByRole('list', { name: `「${a.word}」の例文` })).toBeInTheDocument()
      })

      it('skips to the next sentence from the bar', async () => {
        const word = withSentences().find((w) => w.sentences.length > 1)!
        const [, second] = sentencesInListOrder(word.sentences)
        await renderPage()
        await userEvent.type(screen.getByPlaceholderText('単語・日本語訳・発音記号を検索…'), word.word)
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

        await userEvent.click(within(bar()).getByRole('button', { name: '次の例文' }))

        expect(spoken().at(-1)).toBe(second.english)
        expect(bar()).toHaveTextContent(`2 / ${word.sentences.length}`)
      })

      it('goes back with previous, which is disabled at the start of the queue', async () => {
        const [first] = sentencesInListOrder(withSentences()[0].sentences)
        await startPlayAll()
        const player = await openPlayer()
        expect(within(player).getByRole('button', { name: '前の例文' })).toBeDisabled()

        await userEvent.click(within(player).getByRole('button', { name: '次の例文' }))
        await userEvent.click(within(player).getByRole('button', { name: '前の例文' }))

        expect(spoken().at(-1)).toBe(first.english)
        expect(within(player).getByRole('button', { name: '前の例文' })).toBeDisabled()
      })

      it('starts from the word picked in the queue', async () => {
        const target = withSentences()[2]
        await startPlayAll()
        const player = await openPlayer()

        await userEvent.click(within(player).getByRole('button', { name: 'キューを表示' }))
        const queue = within(player).getByRole('list', { name: 'キュー' })
        await userEvent.click(within(queue).getByRole('button', { name: new RegExp(`^${target.word}`) }))

        expect(spoken().at(-1)).toBe(sentencesInListOrder(target.sentences)[0].english)
        expect(bar()).toHaveTextContent(target.word)
        expect(screen.getByRole('button', { name: `${target.word} — 例文一覧へ` })).toHaveAttribute('aria-current', 'true')
      })

      it('starts from the sentence picked among the current word\'s', async () => {
        const word = withSentences()[0]
        const third = sentencesInListOrder(word.sentences)[2]
        expect(third).toBeDefined()
        await startPlayAll()
        const player = await openPlayer()

        await userEvent.click(within(player).getByRole('button', { name: 'キューを表示' }))
        const sentences = within(player).getByRole('list', { name: `「${word.word}」の例文` })
        await userEvent.click(within(sentences).getByRole('button', { name: new RegExp(third.english.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }))

        expect(spoken().at(-1)).toBe(third.english)
        expect(bar()).toHaveTextContent(`3 / ${word.sentences.length}`)
      })

      it('closes with Escape and keeps playing', async () => {
        await startPlayAll()
        await openPlayer()
        vi.mocked(AudioService.stopTTS).mockClear() // a run stops any clip before it starts

        await userEvent.keyboard('{Escape}')

        expect(dialog()).toBeNull()
        expect(within(bar()).getByRole('button', { name: '一時停止' })).toBeInTheDocument()
        expect(AudioService.stopTTS).not.toHaveBeenCalled()
      })

      it('closes when play-all reaches the end', async () => {
        await startPlayAll()
        await openPlayer()

        vi.mocked(AudioService.playTTS).mockResolvedValue('webspeech')
        pending.splice(0).forEach((settle) => settle())

        await vi.waitFor(() => expect(dialog()).toBeNull())
        expect(screen.queryByRole('region', { name: '再生中' })).toBeNull()
      })

      it('moves past a word removed while paused, and resumes on the next one', async () => {
        const [a, b] = withSentences()
        await startPlayAll()
        await userEvent.click(within(bar()).getByRole('button', { name: '一時停止' }))

        screen.getByLabelText(`${a.word} — 例文一覧へ`).focus()
        await userEvent.keyboard('{Delete}')

        await vi.waitFor(() => expect(bar()).toHaveTextContent(b.word))
        await userEvent.click(within(bar()).getByRole('button', { name: '再開' }))
        expect(spoken().at(-1)).toBe(sentencesInListOrder(b.sentences)[0].english)
      })
    })

    describe('following the list as it changes', () => {
      // Clips stay pending until settled; stopTTS settles them, as the real one does.
      let pending: (() => void)[] = []
      const withSentences = () => SAMPLE_WORDS.filter((w) => w.sentences.length > 0).sort(byWord)
      const spoken = () => vi.mocked(AudioService.playTTS).mock.calls.map(([text]) => text)

      beforeEach(() => {
        vi.stubGlobal('indexedDB', new IDBFactory())
        pending = []
        vi.mocked(AudioService.playTTS).mockImplementation(() => new Promise((r) => { pending.push(() => r('webspeech')) }))
        vi.mocked(AudioService.stopTTS).mockImplementation(() => { pending.splice(0).forEach((settle) => settle()) })
      })

      afterEach(() => {
        vi.mocked(AudioService.stopTTS).mockReset()
        vi.unstubAllGlobals()
      })

      it('moves on to the next word when the word being read is removed', async () => {
        const [a, b] = withSentences()
        await renderPage()
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))
        expect(spoken()).toEqual([sentencesInListOrder(a.sentences)[0].english])

        screen.getByLabelText(`${a.word} — 例文一覧へ`).focus()
        await userEvent.keyboard('{Delete}')

        await vi.waitFor(() => expect(spoken().at(-1)).toBe(sentencesInListOrder(b.sentences)[0].english))
        expect(spoken()).toHaveLength(2) // nothing more of the removed word
        expect(screen.getByRole('button', { name: '再生を停止' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: `${b.word} — 例文一覧へ` })).toHaveAttribute('aria-current', 'true')
      })

      it('skips the words a search hides after the run began', async () => {
        const [a] = withSentences()
        await renderPage()
        await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

        await userEvent.type(screen.getByPlaceholderText('単語・日本語訳・発音記号を検索…'), a.word)
        vi.mocked(AudioService.playTTS).mockResolvedValue('webspeech')
        pending.splice(0).forEach((settle) => settle())

        await vi.waitFor(() => expect(screen.getByRole('button', { name: '全例文を再生' })).toBeInTheDocument())
        const q = a.word.toLowerCase()
        const listed = withSentences().filter((w) => w.word.toLowerCase().includes(q) || w.meaning.includes(a.word) || w.phonetic.includes(a.word))
        expect(spoken()).toEqual(listed.flatMap((w) => sentencesInListOrder(w.sentences)).flatMap((s) => [s.english, s.english]))
      })
    })
  })

  describe('filtering by sentence category (#340)', () => {
    const categorySelect = () => screen.getByRole('combobox', { name: 'カテゴリで絞り込む' })
    const listedWords = () =>
      screen.queryAllByRole('button', { name: / — 例文一覧へ$/ }).map((el) => el.getAttribute('aria-label')!.replace(' — 例文一覧へ', ''))
    const withCategory = (category: string) =>
      SAMPLE_WORDS.filter((w) => w.sentences.some((s) => s.category === category)).map((w) => w.word).sort()

    beforeEach(() => {
      vi.mocked(AudioService.playTTS).mockReset().mockResolvedValue('webspeech')
    })

    it('offers every category in the data, most sentences first, after "all"', async () => {
      await renderPage()
      const options = within(categorySelect()).getAllByRole('option').map((o) => o.getAttribute('value'))
      const categories = new Set(SAMPLE_WORDS.flatMap((w) => w.sentences.map((s) => s.category)))
      expect(options[0]).toBe('')
      expect(new Set(options.slice(1))).toEqual(categories)
      expect(options[1]).toBe('一般的な使い方') // 3 sentences, the most in the sample
      expect(categorySelect()).toHaveValue('')
    })

    it('lists only words with a sentence in the chosen category, and "all" brings the rest back', async () => {
      await renderPage()
      await userEvent.selectOptions(categorySelect(), 'アドバイス')
      expect(listedWords().sort()).toEqual(withCategory('アドバイス'))
      expect(listedWords().length).toBeLessThan(SAMPLE_WORDS.length)

      await userEvent.selectOptions(categorySelect(), '')
      expect(listedWords()).toHaveLength(SAMPLE_WORDS.length)
    })

    it('counts only the sentences in the chosen category', async () => {
      await renderPage()
      await userEvent.selectOptions(categorySelect(), '目標・達成') // two sentences of one word
      expect(screen.getByText('1 単語 · 2 例文')).toBeInTheDocument()
    })

    it('combines with the letter filter and the search box', async () => {
      await renderPage()
      await userEvent.selectOptions(categorySelect(), 'アドバイス') // perspective, opportunity
      await userEvent.click(screen.getByRole('button', { name: 'P' }))
      expect(listedWords()).toEqual(['perspective'])

      await userEvent.click(screen.getByRole('button', { name: 'ALL' }))
      await userEvent.type(screen.getByPlaceholderText(/検索/), 'opp')
      expect(listedWords()).toEqual(['opportunity'])

      await userEvent.click(screen.getByRole('button', { name: 'P' }))
      expect(listedWords()).toEqual([])
      expect(screen.getByText('該当する単語がありません')).toBeInTheDocument()
    })

    it('plays only the sentences in the chosen category', async () => {
      await renderPage()
      await userEvent.selectOptions(categorySelect(), 'アドバイス')
      const expected = SAMPLE_WORDS
        .filter((w) => withCategory('アドバイス').includes(w.word))
        .sort((a, b) => a.word.localeCompare(b.word))
        .flatMap((w) => sentencesInListOrder(w.sentences).filter((s) => s.category === 'アドバイス'))
        .flatMap((s) => [s.english, s.english])
      expect(expected).toHaveLength(4)

      await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))

      await vi.waitFor(() => expect(screen.getByRole('button', { name: '全例文を再生' })).toBeInTheDocument())
      expect(vi.mocked(AudioService.playTTS).mock.calls.map(([text]) => text)).toEqual(expected)
    })

    it('stops play-all when the category changes during the run', async () => {
      // The first clip stays pending until stopTTS settles it, as the real one does.
      let settle: (() => void) | null = null
      vi.mocked(AudioService.playTTS).mockImplementation(() => new Promise((r) => { settle = () => r('webspeech') }))
      vi.mocked(AudioService.stopTTS).mockImplementation(() => { settle?.(); settle = null })
      onTestFinished(() => { vi.mocked(AudioService.stopTTS).mockReset() })
      await renderPage()
      await userEvent.selectOptions(categorySelect(), 'アドバイス')
      await userEvent.click(screen.getByRole('button', { name: '全例文を再生' }))
      expect(screen.getByRole('button', { name: '再生を停止' })).toBeInTheDocument()

      await userEvent.selectOptions(categorySelect(), '一般的な使い方')

      expect(screen.getByRole('button', { name: '全例文を再生' })).toBeInTheDocument()
      await new Promise((r) => setTimeout(r, 20))
      expect(AudioService.playTTS).toHaveBeenCalledOnce() // nothing more of the old category
    })

    it('keeps the chosen category selectable after its last word leaves the list', async () => {
      // A database of its own, so the trashed word does not leak into later tests.
      vi.stubGlobal('indexedDB', new IDBFactory())
      onTestFinished(() => { vi.unstubAllGlobals() })
      await renderPage()
      await userEvent.selectOptions(categorySelect(), 'スポーツ') // rarity only
      expect(listedWords()).toEqual(['rarity'])

      screen.getByRole('button', { name: 'rarity — 例文一覧へ' }).focus()
      await userEvent.keyboard('{Delete}')

      await screen.findByText('該当する単語がありません')
      expect(categorySelect()).toHaveValue('スポーツ')
      await userEvent.selectOptions(categorySelect(), '')
      expect(listedWords()).toHaveLength(SAMPLE_WORDS.length - 1)
    })
  })

  describe('stopping audio when leaving the page', () => {
    beforeEach(() => {
      vi.mocked(AudioService.stopTTS).mockClear()
      // mockReset, not mockClear: it also drops an unconsumed mockImplementationOnce.
      vi.mocked(AudioService.playTTS).mockReset().mockResolvedValue('webspeech')
    })

    it('calls stopTTS on unmount with nothing playing', async () => {
      const { unmount } = await renderPage()
      expect(AudioService.stopTTS).not.toHaveBeenCalled()
      unmount()
      expect(AudioService.stopTTS).toHaveBeenCalledOnce()
    })

    it('does not stop a clip while the page stays mounted', async () => {
      vi.mocked(AudioService.playTTS).mockImplementationOnce(() => new Promise(() => {}))
      await renderPage()
      await userEvent.click(screen.getAllByTitle('英語を再生')[0])
      expect(AudioService.playTTS).toHaveBeenCalledOnce()
      expect(AudioService.stopTTS).not.toHaveBeenCalled()
    })

    it('stops a clip that is still pending when the page unmounts', async () => {
      vi.mocked(AudioService.playTTS).mockImplementationOnce(() => new Promise(() => {}))
      const { unmount } = await renderPage()
      await userEvent.click(screen.getAllByTitle('英語を再生')[0])
      expect(AudioService.playTTS).toHaveBeenCalledOnce()
      unmount()
      expect(AudioService.stopTTS).toHaveBeenCalledOnce()
    })
  })

  describe('moving a word to the trash', () => {
    const first = () => [...SAMPLE_WORDS].sort((a, b) => a.word.localeCompare(b.word))[0]

    beforeEach(() => {
      vi.stubGlobal('indexedDB', new IDBFactory())
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    it('removes the word from the list without opening it', async () => {
      await renderPage()
      const word = first()
      await userEvent.click(screen.getByLabelText(`「${word.word}」をゴミ箱へ移動`))
      expect(await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)).toBeInTheDocument()
      expect(screen.queryByLabelText(`「${word.word}」をゴミ箱へ移動`)).not.toBeInTheDocument()
      expect(mockNavigate).not.toHaveBeenCalledWith(expect.stringContaining('/sentences'))
      expect((await getWords()).map((w) => w.id)).not.toContain(word.id)
    })

    it('brings the word back with undo', async () => {
      await renderPage()
      const word = first()
      await userEvent.click(screen.getByLabelText(`「${word.word}」をゴミ箱へ移動`))
      await userEvent.click(await screen.findByRole('button', { name: '元に戻す' }))
      expect(await screen.findByLabelText(`「${word.word}」をゴミ箱へ移動`)).toBeInTheDocument()
      expect(screen.queryByText(`「${word.word}」をゴミ箱に移動しました`)).not.toBeInTheDocument()
      expect((await getWords()).map((w) => w.id)).toContain(word.id)
    })

    const card = (word: string) => screen.getByLabelText(`${word} — 例文一覧へ`)
    const swipe = (word: string, dx: number, dy = 0) => {
      const row = card(word).parentElement as HTMLElement
      fireEvent.pointerDown(row, { pointerId: 1, button: 0, clientX: 300, clientY: 100 })
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 300 + dx / 2, clientY: 100 + dy / 2 })
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 300 + dx, clientY: 100 + dy })
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 300 + dx, clientY: 100 + dy })
      fireEvent.click(card(word))
    }
    const deleteButton = (word: string) => screen.getByRole('button', { name: `「${word}」をゴミ箱へ移動` })

    it('shows no trash button until the row is swiped', async () => {
      await renderPage()
      const word = first()
      expect(screen.queryByText('削除')).not.toBeInTheDocument()
      swipe(word.word, -100)
      expect(screen.getByText('削除')).toBeInTheDocument()
      expect(deleteButton(word.word)).toHaveAttribute('tabindex', '0')
      expect(mockNavigate).not.toHaveBeenCalledWith(expect.stringContaining('/sentences'))
    })

    it('deletes from the revealed button', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -100)
      await userEvent.click(deleteButton(word.word))
      expect(await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)).toBeInTheDocument()
      expect((await getWords()).map((w) => w.id)).not.toContain(word.id)
    })

    it('archives from the button beside delete, and undo brings the word back', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -100)
      const archive = screen.getByRole('button', { name: `「${word.word}」をアーカイブ` })
      expect(archive).toHaveAttribute('tabindex', '0')
      await userEvent.click(archive)
      expect(await screen.findByText(`「${word.word}」をアーカイブしました`)).toBeInTheDocument()
      expect((await getWords()).map((w) => w.id)).not.toContain(word.id)
      expect((await getArchivedWords()).map((w) => w.id)).toEqual([word.id])

      await userEvent.click(screen.getByRole('button', { name: '元に戻す' }))
      expect(await screen.findByLabelText(`${word.word} — 例文一覧へ`)).toBeInTheDocument()
      expect(await getArchivedWords()).toEqual([])
    })

    it('covers the row with archive while archiving, and a second tap does not trash it', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -100)
      fireEvent.click(screen.getByRole('button', { name: `「${word.word}」をアーカイブ` }))
      // Mid-animation: archive spans the row, delete is gone, and taps do nothing.
      expect(screen.queryByRole('button', { name: `「${word.word}」をゴミ箱へ移動` })).not.toBeInTheDocument()
      const archive = screen.getByRole('button', { name: `「${word.word}」をアーカイブ` })
      expect(archive).toBeDisabled()
      fireEvent.click(archive)
      expect(await screen.findByText(`「${word.word}」をアーカイブしました`)).toBeInTheDocument()
      expect((await getArchivedWords()).map((w) => w.id)).toEqual([word.id])
      expect((await getArchivedWords())[0].deletedAt).toBeUndefined()
    })

    it('hides the archive button during a full swipe, which trashes instead', async () => {
      await renderPage()
      const word = first()
      const row = card(word.word).parentElement as HTMLElement
      fireEvent.pointerDown(row, { pointerId: 1, button: 0, clientX: 300, clientY: 100 })
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 175, clientY: 100 })
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 50, clientY: 100 })
      expect(screen.queryByRole('button', { name: `「${word.word}」をアーカイブ` })).not.toBeInTheDocument()
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 50, clientY: 100 })
      expect(await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)).toBeInTheDocument()
      expect(await getArchivedWords()).toEqual([])
    })

    it('reports a failed archive and keeps the word', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await renderPage()
      const word = first()
      swipe(word.word, -100)
      vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
      await userEvent.click(screen.getByRole('button', { name: `「${word.word}」をアーカイブ` }))
      expect(await screen.findByText('アーカイブできませんでした')).toBeInTheDocument()
      expect(screen.getByLabelText(`${word.word} — 例文一覧へ`)).toBeInTheDocument()
    })

    it('deletes at once on a full swipe', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -250)
      expect(await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)).toBeInTheDocument()
      expect((await getWords()).map((w) => w.id)).not.toContain(word.id)
    })

    it('springs back after a short swipe, so a tap still opens the word', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -20)
      expect(screen.queryByText('削除')).not.toBeInTheDocument()
      await userEvent.click(card(word.word))
      expect(mockNavigate).toHaveBeenCalledWith(`/words/${word.id}/sentences`)
    })

    it('leaves a vertical drag to scrolling', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -10, 60)
      expect(screen.queryByText('削除')).not.toBeInTheDocument()
    })

    it('closes an open row on tap instead of opening the word', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -100)
      mockNavigate.mockClear()
      await userEvent.click(card(word.word))
      expect(screen.queryByText('削除')).not.toBeInTheDocument()
      expect(mockNavigate).not.toHaveBeenCalled()
    })

    it('keeps only one row open at a time', async () => {
      await renderPage()
      const [a, b] = [...SAMPLE_WORDS].sort((x, y) => x.word.localeCompare(y.word))
      swipe(a.word, -100)
      fireEvent.pointerDown(card(b.word), { pointerId: 2, button: 0, clientX: 10, clientY: 10 })
      fireEvent.pointerUp(card(b.word), { pointerId: 2, clientX: 10, clientY: 10 })
      expect(screen.queryByText('削除')).not.toBeInTheDocument()
    })

    it('hides the notice after a few seconds', async () => {
      await renderPage()
      const word = first()
      swipe(word.word, -250)
      const notice = await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)
      await vi.waitFor(() => expect(notice).not.toBeInTheDocument())
    })

    it('stops the audio of a word that is being trashed', async () => {
      vi.mocked(AudioService.playTTS).mockImplementationOnce(() => new Promise(() => {}))
      await renderPage()
      const word = first()
      await userEvent.click(screen.getAllByTitle('英語を再生')[0])
      expect(screen.getAllByTitle('英語を再生')[1]).toBeDisabled()
      vi.mocked(AudioService.stopTTS).mockClear()
      card(word.word).focus()
      await userEvent.keyboard('{Delete}')
      await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)
      expect(AudioService.stopTTS).toHaveBeenCalled()
      expect(screen.getAllByTitle('英語を再生')[0]).toBeEnabled()
    })

    it('keeps undo available when the undo itself fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await renderPage()
      swipe(first().word, -250)
      const undo = await screen.findByRole('button', { name: '元に戻す' })
      vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
      await userEvent.click(undo)
      expect(await screen.findByText('元に戻せませんでした')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '元に戻す' })).toBeInTheDocument()
    })

    it('keeps the earlier undo when trashing another word fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await renderPage()
      const [a, b] = [...SAMPLE_WORDS].sort((x, y) => x.word.localeCompare(y.word))
      swipe(a.word, -250)
      await screen.findByText(`「${a.word}」をゴミ箱に移動しました`)
      vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
      card(b.word).focus()
      await userEvent.keyboard('{Delete}')
      expect(await screen.findByText('ゴミ箱に移動できませんでした')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '元に戻す' })).toBeInTheDocument()
    })

    it('deletes the focused card with the Delete key', async () => {
      await renderPage()
      const word = first()
      card(word.word).focus()
      await userEvent.keyboard('{Delete}')
      expect(await screen.findByText(`「${word.word}」をゴミ箱に移動しました`)).toBeInTheDocument()
    })

    it('reports a failure and keeps the word', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await renderPage()
      const word = first()
      vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked') } })
      await userEvent.click(screen.getByLabelText(`「${word.word}」をゴミ箱へ移動`))
      expect(await screen.findByText('ゴミ箱に移動できませんでした')).toBeInTheDocument()
      expect(screen.getByLabelText(`「${word.word}」をゴミ箱へ移動`)).toBeInTheDocument()
    })
  })
})
