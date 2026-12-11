import type { Word } from '@/types/word'

/**
 * What tests seed in place of the real 800 sample words (setup.ts swaps the
 * loader), so a page test renders seven cards instead of 800.
 */
export const SAMPLE_WORDS: Word[] = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    word: 'rarity',
    meaning: '珍しさ・希少性',
    phonetic: 'ˈreər.ɪ.ti',
    sentences: [
      { id: '20000000-0000-4000-8000-000001000001', english: 'True friendship is a rarity in this world.', japanese: '本当の友情はこの世では珍しいものだ。', category: '一般的な使い方' },
      { id: '20000000-0000-4000-8000-000001000002', english: 'Snow is a rarity in this region.', japanese: 'この地域では雪は珍しい。', category: '一般的な使い方' },
      { id: '20000000-0000-4000-8000-000001000003', english: 'Kindness like hers is a rarity these days.', japanese: '彼女のような優しさは、今では稀だ。', category: '一般的な使い方' },
      { id: '20000000-0000-4000-8000-000001000004', english: 'This antique watch is a true rarity.', japanese: 'このアンティーク時計は本当に希少品だ。', category: 'コレクション・骨董' },
      { id: '20000000-0000-4000-8000-000001000005', english: 'Such talent is a rarity among young athletes.', japanese: 'そのような才能は若いアスリートの中では珍しい。', category: 'スポーツ' },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    word: 'experience',
    meaning: '経験、体験',
    phonetic: 'ɪkˈspɪər.i.əns',
    sentences: [
      { id: '20000000-0000-4000-8000-000002000001', english: 'I had a wonderful experience during my trip to Italy.', japanese: 'イタリア旅行中に素晴らしい体験をした。', category: '一般的な経験' },
      { id: '20000000-0000-4000-8000-000002000002', english: 'Experience is the best teacher.', japanese: '経験は最良の教師である。', category: '教育・人生の教訓' },
      { id: '20000000-0000-4000-8000-000002000003', english: 'She has ten years of experience in marketing.', japanese: '彼女はマーケティングで10年の経験がある。', category: 'ビジネス・キャリア' },
      { id: '20000000-0000-4000-8000-000002000004', english: 'The near-death experience changed his perspective on life.', japanese: '臨死体験が人生への見方を変えた。', category: '特別な体験' },
      { id: '20000000-0000-4000-8000-000002000005', english: 'This… is my Stand! Gold Experience!', japanese: 'これが……オレのスタンド！「ゴールド・エクスペリエンス」だッ！', category: 'Gold Experience' },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000003',
    word: 'perspective',
    meaning: '視点・観点',
    phonetic: 'pəˈspek.tɪv',
    sentences: [
      { id: '20000000-0000-4000-8000-000003000001', english: 'Try to see things from a different perspective.', japanese: '物事を別の視点から見てみよう。', category: '思考・考え方' },
      { id: '20000000-0000-4000-8000-000003000002', english: 'Travel broadens your perspective on the world.', japanese: '旅行すると世界に対する視野が広がる。', category: '旅行・文化' },
      { id: '20000000-0000-4000-8000-000003000003', english: 'Keep things in perspective — it\'s not the end of the world.', japanese: 'バランスを保って — 世界の終わりじゃない。', category: 'アドバイス' },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000004',
    word: 'accomplish',
    meaning: '達成する・成し遂げる',
    phonetic: 'əˈkʌm.plɪʃ',
    sentences: [
      { id: '20000000-0000-4000-8000-000004000001', english: 'She accomplished her goal of running a marathon.', japanese: '彼女はマラソンを走るという目標を達成した。', category: '目標・達成' },
      { id: '20000000-0000-4000-8000-000004000002', english: 'What do you hope to accomplish this year?', japanese: '今年は何を達成したいですか？', category: '目標・達成' },
      { id: '20000000-0000-4000-8000-000004000003', english: 'Hard work and dedication will help you accomplish anything.', japanese: '努力と献身があればなんでも達成できる。', category: '励まし・モチベーション' },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000005',
    word: 'remarkable',
    meaning: '注目すべき・素晴らしい',
    phonetic: 'rɪˈmɑːk.ə.bəl',
    sentences: [
      { id: '20000000-0000-4000-8000-000005000001', english: 'The patient made a remarkable recovery.', japanese: '患者は驚くべき回復を見せた。', category: '医療・健康' },
      { id: '20000000-0000-4000-8000-000005000002', english: 'It\'s remarkable how quickly children learn languages.', japanese: '子どもたちが言語を覚える早さは驚くほどだ。', category: '教育・子ども' },
      { id: '20000000-0000-4000-8000-000005000003', english: 'She gave a remarkable performance on stage.', japanese: '彼女は舞台で素晴らしい演技を見せた。', category: '芸術・エンターテインメント' },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000006',
    word: 'challenge',
    meaning: '挑戦・困難',
    phonetic: 'ˈtʃæl.ɪndʒ',
    sentences: [
      { id: '20000000-0000-4000-8000-000006000001', english: 'Learning a new language is a challenging but rewarding experience.', japanese: '新しい言語を学ぶのは難しいが、やりがいのある体験だ。', category: '学習' },
      { id: '20000000-0000-4000-8000-000006000002', english: 'I love a good challenge.', japanese: '良い挑戦は大好きだ。', category: '前向きな姿勢' },
      { id: '20000000-0000-4000-8000-000006000003', english: 'The team faced many challenges during the project.', japanese: 'チームはプロジェクト中に多くの困難に直面した。', category: 'ビジネス' },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000007',
    word: 'opportunity',
    meaning: '機会・チャンス',
    phonetic: 'ˌɒp.əˈtjuː.nɪ.ti',
    sentences: [
      { id: '20000000-0000-4000-8000-000007000001', english: 'Don\'t miss this opportunity — it won\'t come again.', japanese: 'このチャンスを逃すな — 二度と来ないかもしれない。', category: 'アドバイス' },
      { id: '20000000-0000-4000-8000-000007000002', english: 'Studying abroad is a great opportunity to grow.', japanese: '留学は成長する素晴らしい機会だ。', category: '留学・教育' },
      { id: '20000000-0000-4000-8000-000007000003', english: 'Every challenge is an opportunity in disguise.', japanese: 'すべての困難は変装した機会だ。', category: '人生の教訓' },
    ],
  },
]
