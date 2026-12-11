#!/usr/bin/env python3
"""Build the web app's seed words (web/src/data/sampleWords.json).

Two sources:
- The first 100 words of the iOS bundle, kept whole: their 20 sentences each
  were written by hand. A duplicate word is dropped.
- Further words from the same bundle, for which only id, word, meaning and
  phonetic are reused. Their bundled sentences came from templates and are
  ungrammatical, so the sentences come from seed_sentences/*.txt instead.

seed_sentences/*.txt format, read in file-name order:
    @ word                    starts a word (must match the bundle's spelling)
    @ word | meaning          ... and replaces the bundle's meaning
    english | japanese | category
Blank lines and lines starting with # are ignored.

Sentence ids are UUID v5 of "<word id>/<index>", so a rebuild keeps them.
"""
import json
import pathlib
import sys
import uuid

REPO = pathlib.Path(__file__).resolve().parents[2]
BUNDLE = REPO / "EnglishLearnApp" / "EnglishLearnApp" / "Resources" / "words.json"
SENTENCES_DIR = pathlib.Path(__file__).resolve().parent / "seed_sentences"
OUT = REPO / "web" / "src" / "data" / "sampleWords.json"

CURATED = 100
SENTENCES_PER_WORD = 10
NAMESPACE = uuid.UUID("6f1d3c2a-8a4e-4c3b-9b7e-2f0a5d1e9c41")
FIELDS = ("id", "word", "meaning", "phonetic")


def fail(message: str) -> None:
    sys.exit(f"error: {message}")


def parse_sentence_files() -> list[tuple[str, str | None, list[dict]]]:
    entries: list[tuple[str, str | None, list[dict]]] = []
    for path in sorted(SENTENCES_DIR.glob("*.txt")):
        for n, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            line = raw.strip()
            where = f"{path.name}:{n}"
            if not line or line.startswith("#"):
                continue
            if line.startswith("@"):
                head = [p.strip() for p in line[1:].split("|")]
                entries.append((head[0], head[1] if len(head) > 1 and head[1] else None, []))
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) != 3 or not all(parts):
                fail(f"{where}: expected 'english | japanese | category'")
            if not entries:
                fail(f"{where}: sentence before any '@ word' line")
            english, japanese, category = parts
            entries[-1][2].append({"english": english, "japanese": japanese, "category": category})
    return entries


def main() -> None:
    bundle = json.loads(BUNDLE.read_text(encoding="utf-8"))["words"]
    words: list[dict] = []
    seen: set[str] = set()
    for w in bundle[:CURATED]:
        if w["word"] in seen:
            continue
        seen.add(w["word"])
        entry = {k: w[k] for k in FIELDS}
        entry["sentences"] = [
            {k: s[k] for k in ("id", "english", "japanese", "category")} for s in w["sentences"]
        ]
        words.append(entry)

    by_word = {w["word"]: w for w in bundle[CURATED:]}
    for word, meaning, sentences in parse_sentence_files():
        if word in seen:
            fail(f"duplicate word: {word}")
        if word not in by_word:
            fail(f"not in the iOS bundle: {word}")
        if len(sentences) != SENTENCES_PER_WORD:
            fail(f"{word}: {len(sentences)} sentences, expected {SENTENCES_PER_WORD}")
        englishes = [s["english"] for s in sentences]
        if len(set(englishes)) != len(englishes):
            fail(f"{word}: duplicate sentence")
        seen.add(word)
        source = by_word[word]
        entry = {k: source[k] for k in FIELDS}
        if meaning:
            entry["meaning"] = meaning
        entry["sentences"] = [
            {"id": str(uuid.uuid5(NAMESPACE, f"{source['id']}/{i}")).upper(), **s}
            for i, s in enumerate(sentences)
        ]
        words.append(entry)

    OUT.write_text(json.dumps(words, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    total = sum(len(w["sentences"]) for w in words)
    print(f"{len(words)} words, {total} sentences -> {OUT.relative_to(REPO)}")


if __name__ == "__main__":
    main()
