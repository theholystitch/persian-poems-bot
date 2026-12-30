# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/),
and the project uses [Semantic Versioning](https://semver.org/).

## [1.1.0] — 2026-12-30

### Added
- 💭 حال‌وهوا (mood poems): 6 moods, 44 curated seed beyts plus
  keyword-scored variety, `/mood` command and main-menu row.
- Non-repeating Hafez fal per person/group/channel across in-bot,
  daily and inline fal (495-ghazal cycle).
- Inline fal photo card: article result with title/description that
  swaps to the fal image card via `chosen_inline_result`
  (BotFather `/setinlinefeedback` 100%); empty inline query offers
  only بیت تصادفی + fal.
- 📢 Sponsor channel forced join, configurable in the admin panel
  (public @username or private numeric ID + invite link), off by default.
- Group `/help` with morning-poem status and on/off buttons;
  private `/help` command table.
- Telegram Mini App prototype in `webapp/` (static, GitHub Pages-ready).

### Changed
- Strict button-color scheme (blue navigation / green positive /
  red destructive) and 🎮 for سرگرمی/quiz vs 🎲 for بیت تصادفی.
- `/start` always shows the main menu (abandons any active quiz round).
- Admin stats: removed the top-actions table; added حال‌وهوا stats.
- Edit-message guards: photo/rich/inline messages are never text-edited.

## [1.0.0] — 2026-12-30

First public release: a ground-up extension of
[MHMALEK/persian-poems](https://github.com/MHMALEK/persian-poems).

### Added
- Grouped main menu (شاعران / فال حافظ / بیت تصادفی / شعر روزانه / سرگرمی)
  with Telegram colored buttons (blue/green/red) and rich messages
  with plain-message fallback.
- 10 poets: حافظ، سعدی، مولانا، خیام، نظامی، فردوسی، عطار، رودکی،
  باباطاهر، وحشی بافقی — works/poem lists as tables, per-poet stats.
- Poems as centered بیت paragraphs; long poems paginate (~10 بیت per
  page) with a continue button instead of shrinking.
- بیت تصادفی (random beyt) with full-poem reading.
- فال حافظ with interpretation appended into the same message
  (495/495 ghazals, re-keyed to Ganjoor numbering) and one-message
  sharing of ghazal + interpretation.
- Fal image card: designed 1080×1350 PNG (SVG → resvg, Vazirmatn fetched by `npm run fetch-fonts`), text measured with real font metrics so nothing
  overflows the frame.
- Inline-mode sharing with attribution and colored buttons.
- بازی حدس شاعر: 5-question rounds, private and group play,
  group leaderboard.
- علاقه‌مندی‌ها (favorites) for poems, beyts and fal.
- Daily poem / daily fal opt-ins (08:00 Asia/Tehran) and group
  morning poems via admin `/daily_on`.
- Admin panel with rich stats tables, broadcast with preview and
  confirmation, and a «تماس با مدیر» contact inbox with reply relay.
- Docker + Compose (bot + MongoDB), CI, bilingual README.
