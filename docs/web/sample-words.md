# Web 版の初期単語（800 語）

データベースを初めて開いたとき、Web 版には 800 語の単語が入っている（#331）。

## 中身

- 先頭 99 語は iOS バンドル `EnglishLearnApp/EnglishLearnApp/Resources/words.json` の最初の 100 語をそのまま使う。例文は 1 語 20 個で、手書きのもの。`efficient` が 2 回あるため 1 語は除いている。
- 残りの 701 語はバンドルの 101 語目以降から取る。id・綴り・意味・発音記号だけを使い、例文はバンドルのものを使わない。バンドルの例文はテンプレートから作られていて文法が崩れているため、`scripts/data/seed_sentences/*.txt` に 1 語 10 個書き直してある。
- 単語の id はバンドルと同じにしている。iOS から書き出したファイルを Web で読み込むと、同じ単語は重複として扱われる。

## 再生成

例文を直すときは `seed_sentences/*.txt` を編集して、JSON を作り直す。JSON は直接編集しない。

```bash
python3 scripts/data/build_web_seed.py   # → web/src/data/sampleWords.json
cd web && npm test                       # sampleWords.test.ts が語数・id・重複を確認する
```

txt の書式はスクリプト冒頭の docstring にある。例文の id は「単語 id と例文の位置」から UUID v5 で作るので、作り直しても変わらない。ただし例文を並べ替えたり途中に挿入したりすると id がずれ、すでに初期データが入っている利用者の環境とは別の例文として扱われる。

## 落とし穴

- **`.gitignore` の `data*` に当たる。** `scripts/data/` と `web/src/data/` の新しいファイルは `git add -f` で追加する。
- **読み込みは遅延 import。** JSON は約 1.7 MB あるので、`loadSampleWords()` で必要なときだけ読む（別チャンクになり、メインバンドルには入らない）。IndexedDB のトランザクションは await をまたげないため、`WordRepository.seedOnce` は「空か確かめる → JSON を読む → もう一度確かめて書き込む」の 2 段階になっている。
- **テストは 7 語のフィクスチャを使う。** `src/test/setup.ts` が `loadSampleWords` を `src/test/fixtures/sampleWords.ts` に差し替える。800 語の本物を調べるのは `sampleWords.test.ts` だけ。
- **PWA のプリキャッシュ上限。** Workbox の既定上限は 1 ファイル 2 MiB。JSON がこれを超えると、オフラインで初期データを読めなくなる。
