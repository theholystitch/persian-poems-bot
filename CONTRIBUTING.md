# Contributing

Thanks for helping Persian poetry reach more people! 📜

## Getting started

```bash
npm ci
cp .env.example .env   # add your own bot token + MongoDB URL
npm run dev            # polling mode, auto-reload
```

You need Node.js ≥ 20 and a MongoDB instance (or use
`docker compose up` for both).

## Before opening a pull request

- `npm run typecheck` — must be clean.
- `npm test` — the rich-UI test suite must pass; add a check there
  when you change message/card builders.
- Keep Persian UI text tidy: correct ezafe orthography, ZWNJ where
  Persian orthography requires it, full poet names on cards
  (شاعر: «سعدی شیرازی»).
- Poems render as centered بیت paragraphs — never inside tables.
  Tables belong in lists and stats.
- Never commit tokens, admin IDs, `.env`, or font files you do not
  have redistribution rights for.

## Reporting bugs

Open an issue with the bot command/button you used, what you
expected, and a screenshot if the layout looks wrong.
