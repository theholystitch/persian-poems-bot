<div dir="rtl">

# 📜 ربات شعر فارسی

ربات تلگرام شعر فارسی با ظاهر ریچ و رنگی: ۱۰ شاعر از گنجور، فال حافظ با تفسیر و کارت تصویری، بیت تصادفی، شعر بر اساس حال‌وهوا، بازی حدس شاعر، علاقه‌مندی‌ها، شعر روزانه و اشتراک‌گذاری اینلاین.

**دموی زنده:** [@TelePersianPoemBot](https://t.me/TelePersianPoemBot)

![کارت تصویری فال حافظ](docs/images/fal-card.svg)

## امکانات

- **📚 شاعران** — حافظ، سعدی، مولانا، خیام، نظامی، فردوسی، عطار، رودکی، باباطاهر و وحشی بافقی؛ فهرست آثار و شعرها به‌صورت جدول، آمار هر شاعر (بخش‌ها، تعداد شعر، درصد)
- **شعر خوانا** — بیت‌ها وسط‌چین با فاصله، نه داخل جدول؛ شعرهای بلند بخش‌بخش می‌آیند با دکمهٔ سبز «ادامهٔ شعر» تا متن ریز و جمع نشود
- **🔮 فال حافظ** — غزل غیرتکراری برای هر شخص + دکمهٔ «تفسیر فال» که تفسیر را زیر همان غزل در همان پیام اضافه می‌کند (هر ۴۹۵ غزل)؛ اشتراک‌گذاری غزل و تفسیر با هم در یک پیام
- **🖼 کارت تصویری فال** — کارت طراحی‌شدهٔ ۱۰۸۰×۱۳۵۰ با فونت وزیرمتن (قالب «کاغذ کهنه»)؛ متن با اندازهٔ واقعی فونت سنجیده می‌شود تا هیچ خطی از کادر بیرون نزند
- **🎲 بیت تصادفی** — یک بیت از هر ۱۰ شاعر، با «خواندن کامل شعر»
- **💭 حال‌وهوا** — بیت بر اساس حال‌وهوا (عاشقانه، غمگین، انگیزشی، عرفانی، آرامش، شاد) با `/mood`
- **🎮 سرگرمی** — بازی حدس شاعر: هر دور ۵ سؤال، در خصوصی و گروه، با جدول امتیاز گروه
- **❤️ علاقه‌مندی‌ها** — ذخیرهٔ شعر، بیت و فال با دکمهٔ قلب
- **🌅 شعر روزانه** — شعر و فال روزانه ساعت ۸ صبح تهران (با انتخاب شاعرها) و شعر صبحگاهی گروه با دستور مدیر گروه
- **📢 کانال اسپانسر** — عضویت اجباری اختیاری در کانال (عمومی یا خصوصی با آیدی عددی)، قابل تنظیم از پنل مدیریت
- **📱 مینی‌اپ** — نسخهٔ وب استاتیک در پوشهٔ `webapp/` (فال، بیت تصادفی، حال‌وهوا)؛ راهنمای انتشار در `webapp/README.md`
- **اشتراک‌گذاری اینلاین** — در هر چتی `@YourBot` را تایپ کنید؛ کارت شعر با دکمه‌های رنگی و ذکر منبع («📜 از ربات شعر فارسی») ارسال می‌شود
- **دکمه‌های رنگی و پیام ریچ** — آبی/سبز/قرمز با امکانات تازهٔ تلگرام، با نسخهٔ سادهٔ جایگزین
- **🛠 پنل مدیریت** — آمار کاربران و شعرها در جدول، پیام همگانی با پیش‌نمایش و تأیید، صندوق «تماس با مدیر» با پاسخ مستقیم به کاربر

منوی اصلی:

| |
|---|
| 📚 شاعران |
| 🔮 فال حافظ |
| 🎲 بیت تصادفی |
| 💭 حال‌وهوا |
| 🌅 شعر روزانه |
| 🎮 سرگرمی |
| ❤️ علاقه‌مندی‌های من \| 📨 تماس با مدیر |

## راه‌اندازی سریع

### ۱. ساخت ربات در BotFather

1. در تلگرام به [@BotFather](https://t.me/BotFather) پیام بدهید و `/newbot` را بزنید؛ نام و یوزرنیم انتخاب کنید و توکن را نگه دارید.
2. حالت اینلاین را فعال کنید: `/setinline` ← ربات شما ← متن راهنما مثل «بیت و شعر فارسی». بعد بازخورد اینلاین را هم روی ۱۰۰٪ بگذارید: `/setinlinefeedback` ← ربات شما ← `100%` تا کارت فال اینلاین به عکس تبدیل شود. (بدون این کار، اشتراک‌گذاری با لینک ساده انجام می‌شود.)
3. اگر ربات را به گروه اضافه می‌کنید و می‌خواهید دستورها کار کنند، در `/setprivacy` حالت حریم خصوصی را خاموش کنید (اختیاری).

### ۲. اجرا با Docker (پیشنهادی)

```bash
git clone <آدرس-ریپوی-شما>
cd persian-poems-bot
cp .env.example .env   # توکن و آیدی ادمین را در .env بگذارید
docker compose up -d --build
```

همین! ربات با حالت polling بالا می‌آید و MongoDB هم کنارش اجرا می‌شود؛ به دامنه و HTTPS نیازی نیست. فونت کارت فال هم هنگام ساخت ایمیج خودکار گرفته می‌شود.

### ۳. اجرا بدون Docker

پیش‌نیاز: Node.js نسخهٔ ۲۰ یا بالاتر و یک MongoDB.

```bash
npm ci
npm run fetch-fonts    # فونت وزیرمتن کارت فال (در گیت نیست؛ یک بار دانلود می‌شود)
cp .env.example .env   # TELEGRAM_BOT_TOKEN و MONGODB_URL را تنظیم کنید
npm run build
npm start
```

برای توسعه با بارگذاری خودکار: `npm run dev`

### حالت Webhook (سرور عمومی)

در `.env` بگذارید `BOT_TRANSPORT=webhook` و `WEBHOOK_URL=https://your-domain.example/telegram/webhook` و جلوی پورت ۳۰۰۰ یک ریورس‌پروکسی با HTTPS قرار دهید.

## تنظیمات (متغیرهای محیطی)

| متغیر | لازم؟ | توضیح |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | ✅ | توکن ربات از BotFather |
| `MONGODB_URL` | ✅ | رشتهٔ اتصال MongoDB |
| `BOT_TRANSPORT` | — | `polling` (پیش‌فرض توسعه) یا `webhook` |
| `WEBHOOK_URL` / `WEBHOOK_PATH` | در حالت webhook | آدرس عمومی HTTPS |
| `TELEGRAM_WEBHOOK_SECRET` | — | رمز مشترک بررسی درخواست‌های تلگرام |
| `ADMIN_TELEGRAM_IDS` | — | آیدی عددی ادمین‌ها، با کاما جدا شده |
| `DAILY_DIGEST_ENABLED` | — | فعال‌سازی زمان‌بند شعر/فال روزانه |
| `DAILY_DIGEST_HOUR_TEHRAN` | — | ساعت ارسال روزانه (پیش‌فرض ۸) |
| `DAILY_DIGEST_CHANNEL_ID` | — | ارسال شعر روزانه به کانال |
| `FONT_DIR` / `FONT_FAMILY` | — | فونت دلخواه کارت فال (پیش‌فرض: وزیرمتن همراه پروژه) |
| `PORT` | — | پورت HTTP برای `/health` (پیش‌فرض ۳۰۰۰) |
| `SENTRY_DSN` | — | ردیابی خطا |

همهٔ متغیرها با توضیح در [`.env.example`](.env.example) آمده‌اند.

## دستورها

| دستور | کار |
|---|---|
| `/start` | منوی اصلی |
| `/fal` | فال حافظ |
| `/beyt` | بیت تصادفی |
| `/daily_poem` و `/daily_fal` | شعر و فال روزانه |
| `/quiz` | بازی حدس شاعر |
| `/favorites` | علاقه‌مندی‌های من |
| `/contact` | تماس با مدیر |
| `/daily_on` و `/daily_off` | شعر صبحگاهی گروه (فقط مدیر گروه) |
| `/admin`، `/stats`، `/digest_now` | پنل مدیریت (فقط ادمین) |

## معماری

- **TypeScript + grammY** — هندلرهای دستور و دکمه، پیام ریچ (`sendRichMessage`) با جایگزین ساده
- **MongoDB + Mongoose** — کاربران، علاقه‌مندی‌ها، امتیاز بازی، پیام‌های تماس، اشتراک گروه‌ها، آمار
- **گنجور** — متن شعرها هنگام درخواست از [ganjoor.net](https://ganjoor.net) خوانده می‌شود؛ پیکرهٔ شعر داخل پروژه نیست
- **کارت تصویری** — قالب SVG با resvg به PNG تبدیل می‌شود و پهنای خط‌ها با متریک واقعی فونت اندازه‌گیری می‌شود
- **زمان‌بند** — `node-cron` با منطقهٔ زمانی Asia/Tehran برای ارسال‌های روزانه

## توسعه و تست

```bash
npm run typecheck   # بررسی تایپ‌ها
npm test            # تست‌های رابط ریچ و کارت فال
npm run build       # خروجی در dist/
```

راهنمای مشارکت: [CONTRIBUTING.md](CONTRIBUTING.md) — تغییرات: [CHANGELOG.md](CHANGELOG.md)

## لایسنس و اعتبارها

این پروژه با لایسنس **GPL-3.0** منتشر می‌شود ([LICENSE](LICENSE)) و بر پایهٔ این آثار ساخته شده است ([NOTICE](NOTICE)):

- [MHMALEK/persian-poems](https://github.com/MHMALEK/persian-poems) — پروژهٔ اصلی (ISC)
- [mahmoud-eskandari/HafezFaalDatabase](https://github.com/mahmoud-eskandari/HafezFaalDatabase) — تفسیرهای فال حافظ (GPL-3.0)
- [گنجور](https://ganjoor.net) — منبع متن شعرها
- [وزیرمتن](https://github.com/rastikerdar/vazirmatn) — فونت کارت فال (SIL OFL 1.1)

</div>

---

# 📜 Persian Poems Bot (English)

A rich, colorful Telegram bot for Persian poetry: 10 poets from
[Ganjoor](https://ganjoor.net), Hafez fal (fortune) with interpretation
and a designed image card, random beyt (couplet), a guess-the-poet
quiz, favorites, daily poems, and inline sharing.

**Live demo:** [@TelePersianPoemBot](https://t.me/TelePersianPoemBot)

![Hafez fal image card](docs/images/fal-card.svg)

## Features

- **📚 Poets** — Hafez, Saadi, Rumi (Molana), Khayyam, Nezami,
  Ferdowsi, Attar, Rudaki, Baba Taher, Vahshi Bafqi; works/poem
  lists as tables, per-poet stats (sections, poem counts, share)
- **Readable poems** — centered بیت paragraphs, never inside tables;
  long poems paginate (~10 بیت per page) with a continue button
  instead of shrinking
- **🔮 Hafez fal** — the ghazal plus a «تفسیر فال» button that appends
  the interpretation into the same message (all 495 ghazals);
  ghazal + interpretation share together in one message
- **🖼 Fal image card** — a designed 1080×1350 PNG (SVG → resvg,
  Vazirmatn (fetched by `npm run fetch-fonts`), «کاغذ کهنه» paper theme); lines are measured
  with real font metrics so text never overflows the frame
- **🎲 Random beyt** — one couplet from any of the 10 poets, with
  full-poem reading
- **🎲 Entertainment** — guess-the-poet quiz: 5-question rounds,
  private and group play, group leaderboard
- **❤️ Favorites** — save poems, beyts and fal with a heart button
- **🌅 Daily poem** — daily poem/fal at 08:00 Asia/Tehran (choose
  your poets) and group morning poems via a group-admin command
- **Inline sharing** — type `@YourBot` in any chat; poem cards go
  out with colored buttons and attribution («📜 از ربات شعر فارسی»)
- **Colored buttons & rich messages** — Telegram's blue/green/red
  button styles and `sendRichMessage`, with plain fallback
- **🛠 Admin panel** — user/poem stats in tables, broadcast with
  preview and confirmation, «تماس با مدیر» contact inbox with
  reply relay

## Quick start

### 1. Create the bot in BotFather

1. Message [@BotFather](https://t.me/BotFather), run `/newbot`,
   pick a name and username, keep the token.
2. Enable inline mode: `/setinline` → your bot → a placeholder such
   as «بیت و شعر فارسی». (Without it, sharing falls back to a plain
   share link.)
3. Optional, for group use: turn privacy mode off in `/setprivacy`.

### 2. Run with Docker (recommended)

```bash
git clone <your-repo-url>
cd persian-poems-bot
cp .env.example .env   # put your token and admin IDs in .env
docker compose up -d --build
```

That is it — the bot runs in polling mode next to its own MongoDB;
no domain or HTTPS needed. The fal-card font is fetched
automatically while the image builds.

### 3. Run without Docker

Requires Node.js ≥ 20 and a MongoDB instance.

```bash
npm ci
npm run fetch-fonts    # Vazirmatn fal-card font (not in git; downloaded once)
cp .env.example .env   # set TELEGRAM_BOT_TOKEN and MONGODB_URL
npm run build
npm start
```

For development with auto-reload: `npm run dev`

### Webhook mode (public server)

Set `BOT_TRANSPORT=webhook` and
`WEBHOOK_URL=https://your-domain.example/telegram/webhook` in `.env`,
and put an HTTPS reverse proxy in front of port 3000.

## Configuration

All variables are documented in [`.env.example`](.env.example).
The essentials: `TELEGRAM_BOT_TOKEN` and `MONGODB_URL` (required),
`ADMIN_TELEGRAM_IDS` (comma-separated numeric IDs for `/admin`),
`BOT_TRANSPORT` (`polling`/`webhook`), `DAILY_DIGEST_ENABLED`,
and optional `FONT_DIR`/`FONT_FAMILY` to render fal cards with a
custom font you have the rights to use.

## Commands

`/start` main menu · `/fal` Hafez fal · `/beyt` random beyt ·
`/daily_poem`, `/daily_fal` daily settings · `/quiz` guess-the-poet ·
`/favorites` · `/contact` message the admin ·
`/daily_on`, `/daily_off` group morning poem (group admins) ·
`/admin`, `/stats`, `/digest_now` (bot admins)

## Architecture

- **TypeScript + grammY** — command/callback handlers, rich messages
  (`sendRichMessage`) with plain fallback
- **MongoDB + Mongoose** — users, favorites, quiz scores, contact
  messages, group subscriptions, analytics
- **Ganjoor** — poem texts are fetched live from
  [ganjoor.net](https://ganjoor.net) at request time; no poem corpus
  is bundled
- **Image card** — SVG template rendered to PNG with resvg; line
  widths measured from real font metrics
- **Scheduler** — `node-cron` in Asia/Tehran for daily sends

## Development

```bash
npm run fetch-fonts   # once, for the fal-card tests
npm run typecheck
npm test
npm run build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and
[CHANGELOG.md](CHANGELOG.md).

## License & credits

Released under **GPL-3.0** ([LICENSE](LICENSE)), building on
([NOTICE](NOTICE)):

- [MHMALEK/persian-poems](https://github.com/MHMALEK/persian-poems) —
  the original project (ISC)
- [mahmoud-eskandari/HafezFaalDatabase](https://github.com/mahmoud-eskandari/HafezFaalDatabase) —
  fal interpretations (GPL-3.0)
- [Ganjoor](https://ganjoor.net) — poem texts
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) — fal-card
  font (SIL OFL 1.1)
