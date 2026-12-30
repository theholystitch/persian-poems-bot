/**
 * Unit-style tests for the rich-message builders + colored buttons.
 * No bot token / network needed: compiles the pure modules with tsc into a
 * temp dir and exercises them. Run: node scripts/test-rich-ui.cjs
 */
const assert = require("node:assert");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repo = path.join(__dirname, "..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "rich-ui-test-"));
execFileSync(
  path.join(repo, "node_modules", ".bin", "tsc"),
  [
    "src/shared/rich-message.ts",
    "src/shared/button-style.ts",
    "src/shared/scrub-secrets.ts",
    "src/shared/stats.ts",
    "src/shared/poet-stats.ts",
    "src/shared/admin-panel.ts",
    "src/services/contact/index.ts",
    "src/shared/inline-mode.ts",
    "src/shared/poem-display.ts",
    "src/shared/fal-interpretation.ts",
    "src/services/group-subscriptions/index.ts",
    "src/services/quiz/index.ts",
    "src/services/favorites/index.ts",
    "src/services/image-cards/index.ts",
    "src/services/fal-history/index.ts",
    "src/shared/image-card.ts",
    "src/shared/main-menu-keyboard.ts",
    "src/shared/mood.ts",
    "src/shared/menu-delivery.ts",
    "src/shared/help.ts",
    "src/shared/bot-commands.ts",
    "--outDir", outDir,
    "--module", "commonjs",
    "--target", "es2022",
    "--moduleResolution", "bundler",
    "--skipLibCheck",
    "--esModuleInterop",
    "--ignoreConfig",
    "--types", "node",
  ],
  { cwd: repo, stdio: "inherit" }
);

process.env.TELEGRAM_BOT_TOKEN = "123456:dummy-test-token";
process.env.NODE_PATH = path.join(repo, "node_modules");
require("node:module").Module._initPaths();
const rich = require(path.join(outDir, "shared", "rich-message.js"));
const btn = require(path.join(outDir, "shared", "button-style.js"));
const scrub = require(path.join(outDir, "shared", "scrub-secrets.js"));
const { InlineKeyboard } = require(path.join(repo, "node_modules", "grammy"));

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

// Ganjoor extractPoemsText format: "m1\n m2\n \n" per بیت.
const ghazal =
  "الا یا ایها الساقی ادر کاسا و ناولها\n که عشق آسان نمود اول ولی افتاد مشکل‌ها\n \n" +
  "به بوی نافه‌ای کاخر صبا زان طره بگشاید\n ز تاب جعد مشکینش چه خون افتاد در دل‌ها\n \n";

check("verseLines pairs مصراع‌ها from Ganjoor format", () => {
  assert.deepStrictEqual(rich.verseLines(ghazal), [
    "الا یا ایها الساقی ادر کاسا و ناولها",
    "که عشق آسان نمود اول ولی افتاد مشکل‌ها",
    "به بوی نافه‌ای کاخر صبا زان طره بگشاید",
    "ز تاب جعد مشکینش چه خون افتاد در دل‌ها",
  ]);
  assert.deepStrictEqual(rich.pairVerses(rich.verseLines(ghazal)), [
    ["الا یا ایها الساقی ادر کاسا و ناولها", "که عشق آسان نمود اول ولی افتاد مشکل‌ها"],
    ["به بوی نافه‌ای کاخر صبا زان طره بگشاید", "ز تاب جعد مشکینش چه خون افتاد در دل‌ها"],
  ]);
});

check("poem rich HTML: heading + centered بیت paragraphs, NO table", () => {
  const parts = rich.buildPoemRichHtmlParts({
    poetLabel: "حافظ",
    title: "غزل شمارهٔ ۱",
    link: "/hafez/ghazal/sh1",
    poemText: ghazal,
  });
  assert.strictEqual(parts.length, 1);
  const html = parts[0];
  assert.ok(html.includes("<h2>حافظ — غزل شمارهٔ ۱</h2>"), html);
  assert.ok(!html.includes("<table"), html);
  assert.ok(!html.includes("<blockquote>"), html);
  assert.ok(!html.includes("مطالعه در وبسایت گنجور"), html);
  assert.ok(!html.includes("ganjoor.net"), html);
  assert.ok(
    html.includes(
      '<p align="center">الا یا ایها الساقی ادر کاسا و ناولها<br>که عشق آسان نمود اول ولی افتاد مشکل‌ها</p>'
    ),
    html
  );
  assert.strictEqual((html.match(/<p align="center">/g) || []).length, 2);
  console.log("   sample:", html.slice(0, 220) + "…");
});

check("فال حافظ: centered verses, no table/blockquote/link", () => {
  const [html] = rich.buildPoemRichHtmlParts({
    poetLabel: "حافظ",
    title: "غزل شمارهٔ ۱",
    link: "/hafez/ghazal/sh1",
    poemText: ghazal,
    heading: "فال حافظ",
    blockquote: true,
  });
  assert.ok(html.includes('<h2>فال حافظ</h2><p align="center">'), html);
  assert.ok(!html.includes("<table"), html);
  assert.ok(!html.includes("<blockquote>"), html);
  assert.ok(!html.includes("ganjoor.net"), html);
});

check("رباعی (4 lines) -> 2 بیت; odd line -> single-line بیت", () => {
  const rubai = "مصراع یک\n مصراع دو\n \nمصراع سه\n مصراع چهار\n \n";
  const [html] = rich.buildPoemRichHtmlParts({
    poetLabel: "خیام", title: "رباعی", link: "/khayyam/robaee/sh1", poemText: rubai,
  });
  assert.strictEqual((html.match(/<p align="center">/g) || []).length, 2);

  const [odd] = rich.buildPoemRichHtmlParts({
    poetLabel: "خیام", title: "فرد", link: "/x", poemText: "الف\n ب\n \nج\n",
  });
  assert.ok(odd.includes('<p align="center">ج</p>'), odd);
});

check("HTML escaping of poem text and title", () => {
  const [html] = rich.buildPoemRichHtmlParts({
    poetLabel: "حافظ",
    title: '<script>"x"</script>',
    link: "/hafez/ghazal/sh1",
    poemText: "a < b & c > d\n e \"f\"\n",
  });
  assert.ok(!html.includes("<script>"), html);
  assert.ok(html.includes("&lt;script&gt;&quot;x&quot;&lt;/script&gt;"), html);
  assert.ok(html.includes("a &lt; b &amp; c &gt; d"), html);
  assert.strictEqual(rich.escapeHtml(`<&>"`), "&lt;&amp;&gt;&quot;");
});

check("empty poem text -> no rich parts (plain fallback signal)", () => {
  assert.deepStrictEqual(
    rich.buildPoemRichHtmlParts({ poetLabel: "حافظ", title: "x", link: "/x", poemText: "  \n \n" }),
    []
  );
});

check("pagination: <=12 بیت whole, long poems ~10 بیت/page, balanced", () => {
  const mk = (n) =>
    Array.from({ length: n * 2 }, (_, i) => `مصراع ${i}`).join("\n");
  const ghazal12 = rich.buildPoemRichHtmlPage({
    poetLabel: "حافظ", title: "غزل", link: "/hafez/ghazal/sh1", poemText: mk(12),
  });
  assert.strictEqual(ghazal12.totalPages, 1);
  assert.ok(!ghazal12.html.includes("بخش"), ghazal12.html);

  const rows21 = rich.pairVerses(rich.verseLines(mk(21)));
  assert.deepStrictEqual(rich.paginateCouplets(rows21).map((p) => p.length), [7, 7, 7]);
  const rows40 = rich.pairVerses(rich.verseLines(mk(40)));
  assert.deepStrictEqual(rich.paginateCouplets(rows40).map((p) => p.length), [10, 10, 10, 10]);

  const page0 = rich.buildPoemRichHtmlPage({
    poetLabel: "نظامی", title: "لیلی و مجنون", link: "/nezami/x", poemText: mk(40), page: 0,
  });
  assert.strictEqual(page0.totalPages, 4);
  assert.ok(page0.html.includes("بخش ۱ از ۴"), page0.html.slice(0, 200));
  assert.strictEqual((page0.html.match(/<p align="center">/g) || []).length, 11); // label + 10 بیت
  const last = rich.buildPoemRichHtmlPage({
    poetLabel: "نظامی", title: "لیلی و مجنون", link: "/nezami/x", poemText: mk(40), page: 99,
  });
  assert.strictEqual(last.page, 3);
  assert.ok(last.html.includes("بخش ۴ از ۴"), last.html.slice(0, 200));
  assert.ok(!last.html.includes("ganjoor.net"), last.html);
  // All-pages variant (channel posts) = one HTML per page.
  assert.strictEqual(
    rich.buildPoemRichHtmlParts({
      poetLabel: "نظامی", title: "x", link: "/nezami/x", poemText: mk(40),
    }).length,
    4
  );
});

check("random verse picker + card", () => {
  const rows = rich.pairVerses(rich.verseLines(ghazal));
  assert.deepStrictEqual(rich.pickRandomCouplet(rows, () => 0), rows[0]);
  assert.deepStrictEqual(rich.pickRandomCouplet(rows, () => 0.99), rows[1]);
  assert.strictEqual(rich.pickRandomCouplet([], () => 0), null);
  const longSourceTitle =
    "بخش ۱۵۶ - حکایت آن مهمان کی زن خداوند خانه گفت کی باران فرو گرفت و مهمان در گردن ما ماند: آن یکی را بیگهان آمد قنق";
  const html = rich.buildRandomVerseRichHtml({
    couplet: rows[0], poetLabel: "مولانا", title: longSourceTitle,
  });
  assert.ok(html.includes("<h2>بیت تصادفی</h2>"), html);
  assert.ok(html.includes("<blockquote>"), html);
  assert.ok(html.endsWith(
    "<p align=\"center\"><br></p>" +
    "<p align=\"center\">شاعر: «مولانا جلال‌الدین»</p>"
  ), html);
  assert.ok(!html.includes(longSourceTitle), html);
  assert.ok(!html.includes("بخش ۱۵۶"), html);
  assert.ok(!html.includes("— مولانا"), html);
});

check("share text: excerpt + attribution, no bare URL first", () => {
  const display = require(path.join(outDir, "shared", "poem-display.js"));
  const poem = {
    link: "/hafez/ghazal/sh1", title: "غزل شمارهٔ ۱", poetLabel: "حافظ",
    excerpt: "الا یا ایها الساقی… / که عشق آسان نمود اول…",
  };
  const text = display.buildShareText(poem, "YourBotUsername");
  assert.strictEqual(text, [
    "غزل شمارهٔ ۱", "",
    "الا یا ایها الساقی…", "که عشق آسان نمود اول…", "",
    "شاعر: «حافظ شیرازی»", "",
    "📜 از ربات شعر فارسی", "@YourBotUsername",
  ].join("\n"), text);
  const url = display.buildShareUrl(poem, "YourBotUsername");
  assert.ok(url.startsWith("https://t.me/share/url?url="), url);
  assert.ok(decodeURIComponent(url).includes("از ربات شعر فارسی"), url);

  const longTitle =
    "بخش ۱۵۶ - حکایت آن مهمان کی زن خداوند خانه گفت کی باران فرو گرفت و مهمان در گردن ما ماند: آن یکی را بیگهان آمد قنق";
  const beytText = display.buildShareText(
    { ...poem, title: longTitle, poetLabel: "مولانا" },
    "YourBotUsername",
    { heading: "بیت تصادفی" }
  );
  assert.strictEqual(beytText, [
    "بیت تصادفی", "",
    "الا یا ایها الساقی…", "که عشق آسان نمود اول…", "",
    "شاعر: «مولانا جلال‌الدین»", "",
    "📜 از ربات شعر فارسی", "@YourBotUsername",
  ].join("\n"), beytText);
  assert.ok(!beytText.includes(longTitle), beytText);

  const longPoemText = display.buildShareText(
    { ...poem, title: longTitle },
    "YourBotUsername"
  );
  const longHeading = longPoemText.split("\n")[0];
  assert.ok(Array.from(longHeading).length <= 60, longHeading);
  assert.ok(longHeading.endsWith("…"), longHeading);
  assert.ok(!longPoemText.includes(longTitle), longPoemText);
  assert.strictEqual(display.truncateShareHeading("غزل شمارهٔ ۱"), "غزل شمارهٔ ۱");
});

check("inline shared message: rich excerpt + attribution + colored buttons", () => {
  const inline = require(path.join(outDir, "shared", "inline-mode.js"));
  const rows = rich.pairVerses(rich.verseLines(ghazal));
  const html = inline.buildSharedPoemRichHtml({
    poetLabel: "حافظ", title: "غزل شمارهٔ ۱", couplets: rows,
    botUsername: "YourBotUsername",
  });
  assert.ok(html.includes("<h2>غزل شمارهٔ ۱</h2>"), html);
  assert.ok(!html.includes("حافظ —"), html);
  assert.ok(html.includes("شاعر: «حافظ شیرازی»"), html);
  // blank-line spacers around the poet line
  assert.strictEqual((html.match(/<p align="center"><br><\/p>/g) || []).length, 2, html);
  assert.ok(html.indexOf("شاعر:") > html.indexOf("که عشق"), html);
  assert.ok(html.includes("📜 از ربات شعر فارسی"), html);
  assert.ok(html.includes("@YourBotUsername"), html);
  const kb = inline.sharedKeyboard({
    botUsername: "YourBotUsername",
    fullPayload: "t_0123456789abcdef01234567",
    ganjoorLink: "/hafez/ghazal/sh1",
  });
  const json = JSON.parse(JSON.stringify(kb));
  assert.deepStrictEqual(json, {
    inline_keyboard: [
      [{ text: "خواندن کامل در ربات", style: "primary",
         url: "https://t.me/YourBotUsername?start=t_0123456789abcdef01234567" }],
      [{ text: "مطالعه در گنجور", style: "primary",
         url: "https://ganjoor.net/hafez/ghazal/sh1" }],
      [{ text: "🎲 بیت تصادفی", style: "success",
         url: "https://t.me/YourBotUsername?start=beyt" }],
    ],
  });
  assert.strictEqual(
    inline.deepLink("YourBotUsername", "fal"),
    "https://t.me/YourBotUsername?start=fal"
  );
  // Plain-HTML fallback twin (used if Telegram rejects rich inline content)
  const plain = inline.richHtmlToPlainHtml(html);
  assert.ok(plain.startsWith("<b>غزل شمارهٔ ۱</b>"), plain);
  assert.ok(plain.includes("\n\nشاعر: «حافظ شیرازی»\n\n📜 از ربات شعر فارسی\n<a href=\"https://t.me/YourBotUsername\">@YourBotUsername</a>"), plain);
  assert.ok(!plain.includes("<h2>") && !plain.includes("<p"), plain);
  assert.ok(plain.includes("📜 از ربات شعر فارسی"), plain);
  const longSourceTitle =
    "بخش ۱۵۶ - حکایت آن مهمان کی زن خداوند خانه گفت کی باران فرو گرفت و مهمان در گردن ما ماند: آن یکی را بیگهان آمد قنق";
  const beytHtml = inline.buildSharedPoemRichHtml({
    poetLabel: "مولانا", title: longSourceTitle, couplets: [rows[0]],
    botUsername: "YourBotUsername", heading: "بیت تصادفی",
  });
  assert.ok(beytHtml.includes("<h2>بیت تصادفی</h2>"), beytHtml);
  assert.ok(beytHtml.includes(
    "<p align=\"center\"><br></p>" +
    "<p align=\"center\">شاعر: «مولانا جلال‌الدین»</p>" +
    "<p align=\"center\"><br></p>" +
    "<p align=\"center\">📜 از ربات شعر فارسی<br>"
  ), beytHtml);
  assert.ok(!beytHtml.includes(longSourceTitle), beytHtml);
  assert.ok(!beytHtml.includes("بخش ۱۵۶"), beytHtml);
  const beytPlain = inline.richHtmlToPlainHtml(beytHtml);
  assert.ok(beytPlain.includes(
    "\n\nشاعر: «مولانا جلال‌الدین»\n\n📜 از ربات شعر فارسی\n"
  ), beytPlain);
  assert.ok(!beytPlain.includes(longSourceTitle), beytPlain);

  const longPoemHtml = inline.buildSharedPoemRichHtml({
    poetLabel: "مولانا", title: longSourceTitle, couplets: rows,
    botUsername: "YourBotUsername",
  });
  const headingMatch = longPoemHtml.match(/^<h2>(.*?)<\/h2>/);
  assert.ok(headingMatch, longPoemHtml);
  assert.ok(Array.from(headingMatch[1]).length <= 60, headingMatch[1]);
  assert.ok(headingMatch[1].endsWith("…"), headingMatch[1]);
  assert.ok(!longPoemHtml.includes(longSourceTitle), longPoemHtml);
  const fake = [{
    type: "article", id: "x", title: "t", description: "d",
    input_message_content: { rich_message: { html, is_rtl: true, skip_entity_detection: true } },
    reply_markup: { inline_keyboard: kb.inline_keyboard },
    plainHtml: plain,
  }];
  const richOut = inline.toRichResults(fake);
  assert.ok(!("plainHtml" in richOut[0]), JSON.stringify(richOut));
  const plainOut = inline.toPlainResults(fake);
  assert.strictEqual(plainOut[0].input_message_content.parse_mode, "HTML");
  assert.strictEqual(plainOut[0].input_message_content.message_text, plain);
  assert.deepStrictEqual(
    plainOut[0].reply_markup.inline_keyboard[0][0].style, "primary");
});

check("bio rich HTML: collapsible details", () => {
  const html = rich.buildBioRichHtml({
    poetLabel: "حافظ",
    bioText: "خواجه شمس‌الدین محمد شیرازی…",
    wikiUrl: "https://fa.wikipedia.org/wiki/x",
  });
  assert.ok(html.includes("<details open><summary>دربارهٔ حافظ</summary>"), html);
  assert.ok(html.includes("ویکی‌پدیا"), html);
});

check("list + status tables", () => {
  const list = rich.buildListRichHtml({
    title: "اشعار حافظ", items: ["غزل ۱", "غزل <۲>"], startIndex: 11, pageLabel: "صفحهٔ 2",
  });
  assert.ok(list.includes("<th>شماره</th><th>عنوان</th>"), list);
  assert.ok(list.includes("<td>۱۱</td><td>غزل ۱</td>"), list);
  assert.ok(list.includes("غزل &lt;۲&gt;"), list);
  const status = rich.buildStatusTableRichHtml({
    title: "شاعران", rows: [{ label: "حافظ", status: "✅ انتخاب‌شده" }],
  });
  assert.ok(status.includes("<td>حافظ</td><td>✅ انتخاب‌شده</td>"), status);
});

check("colored button objects (grammY InlineKeyboard)", () => {
  assert.deepStrictEqual(btn.primaryLabel("حافظ"), { text: "حافظ", style: "primary" });
  assert.deepStrictEqual(btn.successLabel("فال حافظ"), { text: "فال حافظ", style: "success" });
  assert.deepStrictEqual(btn.dangerLabel("بازگشت"), { text: "بازگشت", style: "danger" });
  assert.deepStrictEqual(btn.callbackButton("غزل", "cb:1", "primary"), {
    text: "غزل", callback_data: "cb:1", style: "primary",
  });
  const kb = new InlineKeyboard()
    .text(btn.primaryLabel("حافظ شیرازی"), "select_poet_fa:hafez").row()
    .text(btn.successLabel("فال حافظ"), "hafez_get_fal").row()
    .url(btn.primaryLabel("گنجور"), "https://ganjoor.net").row()
    .text(btn.dangerLabel("بازگشت"), "back_to_poet_menu_fa");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(kb)), {
    inline_keyboard: [
      [{ text: "حافظ شیرازی", style: "primary", callback_data: "select_poet_fa:hafez" }],
      [{ text: "فال حافظ", style: "success", callback_data: "hafez_get_fal" }],
      [{ text: "گنجور", style: "primary", url: "https://ganjoor.net" }],
      [{ text: "بازگشت", style: "danger", callback_data: "back_to_poet_menu_fa" }],
    ],
  });
});

check("scrubSecrets redacts token URLs", () => {
  const dirty =
    "fetch failed https://api.telegram.org/bot123456:ABC-DEF_secret/setMyCommands and bot123456:ABC-DEF_secret";
  const clean = scrub.scrubSecrets(dirty);
  assert.ok(!clean.includes("ABC-DEF_secret"), clean);
  assert.ok(clean.includes("bot<redacted>"), clean);
  assert.strictEqual(
    scrub.scrubError(new Error("x https://api.telegram.org/bot999:zzz-yyy_123/getMe")),
    "Error: x https://api.telegram.org/bot<redacted>/getMe"
  );
});

check("stats aggregation: poem views by poet (new + legacy events)", () => {
  const stats = require(path.join(outDir, "shared", "stats.js"));
  const views = stats.aggregatePoetViews([
    { event: "poem_view", poet: "hafez", n: 10 },
    { event: "poem_view", poet: "attar", n: 3 },
    { event: "hafez_poems_select_fa:ghazal", n: 2 },
    { event: "gp_sel:babataher:/babataher/2beytiha/sh1", n: 4 },
    { event: "fal", n: 1 },
    { event: "start", n: 99 },
    { event: "hafez_bio", n: 50 },
  ]);
  const by = Object.fromEntries(views.map((v) => [v.author, v.views]));
  assert.strictEqual(by.hafez, 13);
  assert.strictEqual(by.attar, 3);
  assert.strictEqual(by.babataher, 4);
  assert.strictEqual(by.khayyam, 0);
  assert.strictEqual(views[0].author, "hafez");
  const html = stats.buildAdminStatsRichHtml({
    totalUsers: 12, activeUsers: 10, newToday: 2, new7d: 5, deactivated7d: 1,
    dailyPoemOn: 4, dailyFalOn: 3, groupsEnabled: 2, groupsTotal: 3, groupTitles: ["گروه شعر"], poetsNarrowed: 1,
    totalEvents: 100, eventsToday: 9, events7d: 40,
    poetViews: views,
    moodViews: [{ mood: "love", labelFa: "❤️ عاشقانه", views: 3 }],
  }, 2);
  assert.ok(html.includes("پنل مدیریت"), html.slice(0, 200));
  assert.ok(html.includes("<table bordered striped>"), html);
  assert.ok(html.includes("بازدید شعرها به تفکیک شاعر"), html);
  assert.ok(html.includes("پیام تماس خوانده‌نشده"), html);
  assert.ok(html.includes("گروه‌های شعر صبحگاهی"), html);
  assert.ok(!html.includes("پرتکرارترین کارها"), html);
  const adminSrc = fs.readFileSync(path.join(repo, "src/shared/admin-panel.ts"), "utf8");
  assert.ok(
    adminSrc.indexOf("بروزرسانی آمار") < adminSrc.indexOf("کانال اسپانسر") &&
      adminSrc.indexOf("کانال اسپانسر") < adminSrc.indexOf("پیام‌های تماس"),
    "sponsor button must sit right after refresh"
  );
});

check("poet stats table: ردیف | بخش | تعداد شعر | درصد از کل", () => {
  const ps = require(path.join(outDir, "shared", "poet-stats.js"));
  const html = ps.buildPoetStatsRichHtml("حافظ", [
    { label: "غزلیات", path: "ghazal", count: 495 },
    { label: "رباعیات", path: "robaee", count: 42 },
  ]);
  assert.ok(html.includes("<th>ردیف</th><th>بخش</th><th>تعداد شعر</th><th>درصد از کل</th>"), html);
  assert.ok(html.includes("<td>غزلیات</td>"), html);
  assert.ok(html.includes("مجموع"), html);
});

check("contact: rate limit + inbox table", () => {
  const contact = require(path.join(outDir, "services", "contact", "index.js"));
  assert.strictEqual(contact.contactAllowed(0), true);
  assert.strictEqual(contact.contactAllowed(4), true);
  assert.strictEqual(contact.contactAllowed(5), false);
  const panel = require(path.join(outDir, "shared", "admin-panel.js"));
  const html = panel.buildContactInboxRichHtml([
    { firstName: "علی", username: "ali", kind: "text", text: "سلام <b>مدیر</b>", read: false, createdAt: new Date() },
  ]);
  assert.ok(html.includes("<th>فرستنده</th><th>تاریخ</th><th>متن</th>"), html);
  assert.ok(html.includes("🆕 علی (@ali)"), html);
  assert.ok(html.includes("سلام &lt;b&gt;مدیر&lt;/b&gt;"), html);
  assert.ok(panel.buildContactInboxRichHtml([]).includes("هنوز پیامی نرسیده"));
});


check("fal interpretation: lookup, re-keyed mapping, callback parse", () => {
  const fal = require(path.join(outDir, "shared", "fal-interpretation.js"));
  const data = require(path.join(outDir, "shared", "hafez-fal-data.js"));
  assert.strictEqual(Object.keys(data.HAFEZ_FAL_INTERPRETATIONS).length, 495);
  assert.ok(fal.falInterpretationForNumber(1).includes("مشکلات"));
  assert.ok(fal.falInterpretationForLink("/hafez/ghazal/sh255").includes("گم کرده"));
  // Re-keyed by first مصراع: database #400 (ما ز یاران) is Ganjoor sh369.
  assert.ok(fal.falInterpretationForNumber(369).includes("امیدتان به دیگران"));
  assert.strictEqual(fal.falInterpretationForNumber(496), null);
  assert.strictEqual(fal.falInterpretationForNumber(null), null);
  assert.strictEqual(fal.falInterpretationForLink("/saadi/ghazal/sh1"), null);
  assert.strictEqual(fal.ghazalNumberFromLink("/hafez/ghazal/sh5"), 5);
  assert.strictEqual(fal.parseFalTafsirCallback("fal_tafsir:255"), 255);
  assert.strictEqual(fal.parseFalTafsirCallback("fal_tafsir:0"), null);
  assert.strictEqual(fal.parseFalTafsirCallback("fal_tafsir:999"), null);
  assert.strictEqual(fal.parseFalTafsirCallback("hafez_get_fal"), null);
});

check("fal append: interpretation under ghazal in same rich message, last page only", () => {
  const longPoem = Array.from({ length: 30 }, (_, i) => `مصراع ${i + 1} الف\n مصراع ${i + 1} ب\n \n`).join("");
  const parts = rich.buildPoemRichHtmlParts({
    poetLabel: "حافظ", title: "غزل", link: "/hafez/ghazal/sh1",
    poemText: longPoem, heading: "فال حافظ", interpretation: "تفسیر نمونه",
  });
  assert.ok(parts.length > 1);
  assert.ok(!parts[0].includes("تفسیر فال"), parts[0]);
  assert.ok(parts[parts.length - 1].includes("<h3>🔮 تفسیر فال</h3><p>تفسیر نمونه</p>"));
});

check("shared fal card: full ghazal + interpretation + attribution, plain twin too", () => {
  const inline = require(path.join(outDir, "shared", "inline-mode.js"));
  const html = inline.buildSharedPoemRichHtml({
    poetLabel: "حافظ", title: "غزل شمارهٔ ۱",
    couplets: rich.pairVerses(rich.verseLines(ghazal)),
    botUsername: "YourBotUsername", heading: "فال حافظ — غزل شمارهٔ 1",
    interpretation: "مشکلات تان بزودی حل خواهد شد.",
  });
  assert.ok(html.includes("الا یا ایها الساقی"), html);
  assert.ok(html.includes("<h3>🔮 تفسیر فال</h3>"), html);
  assert.ok(html.includes("مشکلات تان بزودی حل خواهد شد."), html);
  assert.ok(html.includes("شاعر: «حافظ شیرازی»"), html);
  assert.ok(html.includes("از ربات شعر فارسی"), html);
  const plain = inline.richHtmlToPlainHtml(html);
  assert.ok(plain.includes("<b>🔮 تفسیر فال</b>"), plain);
  assert.ok(plain.includes("مشکلات تان"), plain);
});

check("group daily: chat-type + admin-status gates", () => {
  const g = require(path.join(outDir, "services", "group-subscriptions", "index.js"));
  assert.strictEqual(g.isGroupChatType("group"), true);
  assert.strictEqual(g.isGroupChatType("supergroup"), true);
  assert.strictEqual(g.isGroupChatType("private"), false);
  assert.strictEqual(g.isGroupChatType("channel"), false);
  assert.strictEqual(g.canManageGroupDaily("creator"), true);
  assert.strictEqual(g.canManageGroupDaily("administrator"), true);
  assert.strictEqual(g.canManageGroupDaily("member"), false);
  assert.strictEqual(g.canManageGroupDaily(undefined), false);
});

check("quiz: options, takhallos filter, suitable couplet, score/streak", () => {
  const quiz = require(path.join(outDir, "services", "quiz", "index.js"));
  // Deterministic rng: options = correct + 3 distinct others, shuffled.
  let seed = 42;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const options = quiz.buildQuizOptions("hafez", rng);
  assert.strictEqual(options.length, 4);
  assert.strictEqual(new Set(options).size, 4);
  assert.ok(options.includes("hafez"));
  // Own تخلص gives it away; another poet's name too; arabic ي/ك normalized.
  assert.strictEqual(quiz.containsTakhallos(["حافظا می خور و رندی کن", "مصراع دوم نمونه"], "hafez"), true);
  assert.strictEqual(quiz.containsTakhallos(["سعدی به روزگاران مهری نشسته در دل", "مصراع دوم نمونه"], "hafez"), true);
  assert.strictEqual(quiz.containsTakhallos(["یوسف گم‌گشته بازآید به کنعان", "کلبهٔ احزان شود روزی گلستان"], "hafez"), false);
  assert.strictEqual(quiz.isSuitableQuizCouplet(["یوسف گم‌گشته بازآید به کنعان غم مخور", "کلبهٔ احزان شود روزی گلستان غم مخور"], "hafez"), true);
  assert.strictEqual(quiz.isSuitableQuizCouplet(["حافظ از دست مده دولت این کشتی نوح", "ور نه طوفان حوادث ببرد بنیادت"], "hafez"), false);
  assert.strictEqual(quiz.isSuitableQuizCouplet(["کوتاه", "مصراع دوم به اندازه کافی بلند است"], "saadi"), false);
  assert.strictEqual(quiz.isSuitableQuizCouplet(["بخش ۱۵۶ - حکایت آن مهمان کی زن خداوند خانه گفت", "مصراع دوم به اندازه کافی بلند است"], "moulavi"), false);
  let score = { correct: 0, total: 0, streak: 0, bestStreak: 0 };
  score = quiz.applyAnswerToScore(score, true);
  score = quiz.applyAnswerToScore(score, true);
  assert.deepStrictEqual(score, { correct: 2, total: 2, streak: 2, bestStreak: 2 });
  score = quiz.applyAnswerToScore(score, false);
  assert.deepStrictEqual(score, { correct: 2, total: 3, streak: 0, bestStreak: 2 });
  // 5-question rounds: progress dots, verdict tiers, participant ranking.
  assert.strictEqual(quiz.QUIZ_ROUND_QUESTIONS, 5);
  assert.strictEqual(quiz.quizProgressDots([], 1), "◉ ○ ○ ○ ○");
  assert.strictEqual(quiz.quizProgressDots([true, false], 3), "✅ ❌ ◉ ○ ○");
  assert.strictEqual(
    quiz.quizProgressDots([true, true, false, true, false], 6),
    "✅ ✅ ❌ ✅ ❌"
  );
  assert.ok(quiz.quizRoundVerdict(5).includes("بی‌نقص"));
  assert.ok(quiz.quizRoundVerdict(4).includes("فقط یکی"));
  assert.ok(quiz.quizRoundVerdict(0).includes("دور تازه"));
  let parts = [];
  parts = quiz.applyRoundAnswer(parts, 1, "شهاب", true);
  parts = quiz.applyRoundAnswer(parts, 2, "نیلوفر", true);
  parts = quiz.applyRoundAnswer(parts, 1, "شهاب", false);
  parts = quiz.applyRoundAnswer(parts, 2, "نیلوفر", true);
  assert.deepStrictEqual(
    quiz.rankRoundParticipants(parts).map((p) => [p.name, p.correct, p.answered]),
    [["نیلوفر", 2, 2], ["شهاب", 1, 2]]
  );
});

check("favorites: dedupe key + toggle decision", () => {
  const fav = require(path.join(outDir, "services", "favorites", "index.js"));
  assert.strictEqual(fav.favoriteKey("poem", "/hafez/ghazal/sh1"), "poem:/hafez/ghazal/sh1");
  assert.strictEqual(fav.favoriteKey("fal", "hafez/ghazal/sh1"), "fal:/hafez/ghazal/sh1");
  assert.notStrictEqual(
    fav.favoriteKey("poem", "/hafez/ghazal/sh1"),
    fav.favoriteKey("fal", "/hafez/ghazal/sh1")
  );
  assert.strictEqual(fav.favoriteKey("beyt", "/saadi/x", 3), "beyt:/saadi/x:3");
  assert.notStrictEqual(
    fav.favoriteKey("beyt", "/saadi/x", 3),
    fav.favoriteKey("beyt", "/saadi/x", 4)
  );
  assert.strictEqual(fav.nextFavoriteState(false), "added");
  assert.strictEqual(fav.nextFavoriteState(true), "removed");
});

check("fal image card: Vazirmatn weights, themes, escaping, wrap/truncate", () => {
  const card = require(path.join(outDir, "shared", "image-card.js"));
  const cache = require(path.join(outDir, "services", "image-cards", "index.js"));
  const input = {
    lines: ["یوسف گم‌گشته بازآید به کنعان غم مخور", "کلبهٔ احزان شود روزی گلستان غم مخور",
            "ای دل غمدیده حالت به شود دل بد مکن", "وین سر شوریده بازآید به سامان غم مخور"],
    ghazalNumber: 255,
    interpretation: "گم کرده ی خود را پیدا می کنی و روزگار پر درد و رنجت تبدیل به خوشبختی می شود.",
    botUsername: "YourBotUsername",
  };
  for (const theme of ["paper", "teal", "minimal"]) {
    const svg = card.buildCardSvg({ ...input, theme });
    assert.ok(svg.includes('width="1080" height="1350"'), svg.slice(0, 120));
    assert.ok(svg.includes("فال حافظ"), svg);
    assert.ok(svg.includes("غزل شمارهٔ ۲۵۵"), svg); // Persian digits converted in code
    assert.ok(svg.includes('font-family="Vazirmatn"'), svg);
    assert.ok(svg.includes('font-weight="800"'), svg); // ExtraBold heading
    assert.ok(svg.includes('font-weight="600"'), svg); // SemiBold verses
    assert.ok(svg.includes('font-weight="300"'), svg); // Light interpretation
    assert.ok(svg.includes("تفسیر فال"), svg);
    assert.ok(svg.includes("شاعر: «حافظ شیرازی»"), svg);
    assert.ok(svg.includes("@YourBotUsername"), svg);
  }
  assert.notStrictEqual(
    card.buildCardSvg({ ...input, theme: "paper" }),
    card.buildCardSvg({ ...input, theme: "teal" })
  );
  // kept only «کاغذ کهنه»: no theme passed -> paper.
  assert.strictEqual(card.DEFAULT_CARD_THEME, "paper");
  assert.strictEqual(
    card.buildCardSvg(input),
    card.buildCardSvg({ ...input, theme: "paper" })
  );
  const evil = card.buildCardSvg({ ...input, theme: "paper", lines: ['<script>"x"</script>', "مصراع دوم"] });
  assert.ok(!evil.includes("<script>"), evil);
  assert.ok(evil.includes("&lt;script&gt;"), evil);
  // Wrap + auto-fit + graceful truncation of a very long interpretation.
  assert.deepStrictEqual(card.wrapFaText("یک دو سه چهار پنج", 7), ["یک دو", "سه چهار", "پنج"]);
  const long = card.fitInterpretation("واژه ".repeat(220).trim());
  assert.ok(long.lines.length <= 6, JSON.stringify(long));
  assert.ok(long.lines[long.lines.length - 1].endsWith("…"), JSON.stringify(long));
  const short = card.fitInterpretation("تفسیر کوتاه است.");
  assert.strictEqual(short.fontSize, 34);
  assert.strictEqual(short.lines.length, 1);
  // Overflow regression (ghazal 136 screenshot): every wrapped
  // interpretation line and every verse line must measure within
  // TEXT_MAX_WIDTH with real font metrics, inside the frame.
  assert.strictEqual(card.CARD_LAYOUT_VERSION, 4);
  assert.ok(card.TEXT_MAX_WIDTH <= 880);
  const interp136 =
    "تقدیر را نمی توان عوض کرد. با چه می جنگی نمی توانی سرنوشت خود را تغییر دهی. البته تو نظر بدی نداری. با مردم هم سر جنگ نداشته باش. از خداوند طلب یاری کن و نیز هر کسی ار راه رسید نمی تواند رفیق شفیقی برایت باشد.";
  const fitted136 = card.fitInterpretation(interp136);
  assert.ok(fitted136.lines.length >= 4, JSON.stringify(fitted136));
  for (const line of fitted136.lines) {
    const w = card.measureTextWidth(line, card.INTERPRETATION_FONT_FILE, fitted136.fontSize);
    assert.ok(w <= card.TEXT_MAX_WIDTH, `${w} > ${card.TEXT_MAX_WIDTH}: ${line}`);
  }
  const verses136 = [
    "دست در حلقهٔ آن زلفِ دوتا نتوان کرد",
    "تکیه بر عهدِ تو و بادِ صبا نتوان کرد",
    "آن‌چه سعی است، من اندر طلبت بنمایم",
    "این قَدَر هست که تغییرِ قضا نتوان کرد",
  ];
  const verseSize136 = card.fitVerseFontSize(verses136);
  for (const line of verses136) {
    const w = card.measureTextWidth(line, card.VERSE_FONT_FILE, verseSize136);
    assert.ok(w <= card.TEXT_MAX_WIDTH, `${w} > ${card.TEXT_MAX_WIDTH}: ${line}`);
  }
  // Longest interpretation in the dataset (ghazal 367, 396 chars).
  const longest = card.fitInterpretation(
    "به قولی که داده اید عمل کنید. از صحبت کردن با نامحرمان بپرهیزید. مدتهاست که در پی حاجت خودتان این در و آن در می زنید. فکر می کنید دیگران از عهدی که با شما بسته اند پشیمان شده اند. امید داشته باشید گره ی کارتان باز می شود و کسانی کمکتان می کنند به شرط اینکه به نصایح آنها گوش کنید. به لطف خدا از دامی که برایتان پهن کرده اند رهایی پیدا می کنید و شیطان را شکست می دهید و به دولت و نیک بختی می رسید."
  );
  assert.ok(longest.lines.length <= 6, JSON.stringify(longest));
  for (const line of longest.lines) {
    const w = card.measureTextWidth(line, card.INTERPRETATION_FONT_FILE, longest.fontSize);
    assert.ok(w <= card.TEXT_MAX_WIDTH, `${w} > ${card.TEXT_MAX_WIDTH}: ${line}`);
  }
  assert.strictEqual(
    cache.cardCacheKey({ type: "fal", link: "/hafez/ghazal/sh255", theme: "paper", version: 2 }),
    "v2|fal|/hafez/ghazal/sh255|-|paper"
  );
});

check("grouped main menu: 7 rows, poets/fun submenus, admin gate", () => {
  const menu = require(path.join(outDir, "shared", "main-menu-keyboard.js"));
  const rows = (kb) =>
    kb.inline_keyboard.map((row) =>
      row.map((b) => [b.text, b.callback_data, b.style])
    );
  process.env.ADMIN_TELEGRAM_IDS = "111";
  // فال حافظ and شعر روزانه are each their own prominent home-page row.
  assert.deepStrictEqual(rows(menu.buildMainKeyboard(999)), [
    [["📚 شاعران", "menu_poets", "primary"]],
    [["🔮 فال حافظ", "hafez_get_fal", "success"]],
    [["🎲 بیت تصادفی", "random_beyt_fa", "success"]],
    [["💭 حال‌وهوا", "menu_mood", "success"]],
    [["🌅 شعر روزانه", "daily_digest_menu", "primary"]],
    [["🎮 سرگرمی", "menu_fun", "success"]],
    [["❤️ علاقه‌مندی‌های من", "favs:0", "primary"], ["📨 تماس با مدیر", "contact_start", "success"]],
  ]);
  const adminRows = rows(menu.buildMainKeyboard(111));
  assert.strictEqual(adminRows.length, 8);
  assert.deepStrictEqual(adminRows[7], [
    ["🛠 پنل مدیریت", "admin_panel", "primary"],
  ]);
  delete process.env.ADMIN_TELEGRAM_IDS;
  const poets = rows(menu.buildPoetsKeyboard());
  assert.strictEqual(poets.length, 6); // 5 rows x 2 poets + back
  assert.ok(poets.slice(0, 5).every((r) => r.length === 2));
  assert.strictEqual(poets[0][0][1], "select_poet_fa:hafez");
  assert.deepStrictEqual(poets[5], [
    ["بازگشت به منوی اصلی", "back_to_poet_menu_fa", "danger"],
  ]);
  assert.deepStrictEqual(
    rows(menu.buildFunKeyboard()).map((r) => r[0][1]),
    ["quiz_start", "back_to_poet_menu_fa"]
  );
});

check("mood: 6 moods, verified seeds, keyword scoring, keyboard", () => {
  const mood = require(path.join(outDir, "shared", "mood.js"));
  const data = require(path.join(outDir, "shared", "mood-data.js"));
  assert.strictEqual(data.MOODS.length, 6);
  for (const m of data.MOODS) {
    assert.ok(m.seeds.length >= 5, m.id);
    for (const seed of m.seeds) {
      assert.ok(seed.m1 && seed.m2 && seed.poetLabel, JSON.stringify(seed));
      assert.match(seed.link, /^\/[a-z0-9]+\//);
      assert.ok(Number.isInteger(seed.coupletIndex) && seed.coupletIndex >= 0);
    }
  }
  const love = data.moodById("love");
  assert.ok(mood.scoreCouplet(["عشق پیدا شد و آتش به همه عالم زد", "دلبر آمد"], love) >= 2);
  assert.strictEqual(mood.scoreCouplet(["توانا بود هر که دانا بود", "ز دانش دل پیر برنا بود"], love), 0);
  assert.strictEqual(mood.normalizeFa("عشق يار كجاست"), "عشق یار کجاست");
  const rows = mood.buildMoodKeyboard().inline_keyboard;
  assert.strictEqual(rows.length, 4); // 3 rows x 2 moods + back
  assert.strictEqual(rows[0][0].callback_data, "mood:love");
  assert.strictEqual(rows[3][0].callback_data, "back_to_poet_menu_fa");
});

check("editable-message guard: photo/rich/inline cannot plain-edit", () => {
  const md = require(path.join(outDir, "shared", "menu-delivery.js"));
  const ctxOf = (message, inline_message_id) => ({
    callbackQuery: { message, inline_message_id },
  });
  assert.strictEqual(md.canEditPlainText(ctxOf({ text: "سلام" })), true);
  assert.strictEqual(md.canEditPlainText(ctxOf({ photo: [{}], caption: "x" })), false);
  assert.strictEqual(md.canEditPlainText(ctxOf({ rich_message: {} })), false);
  assert.strictEqual(md.canEditPlainText(ctxOf(undefined, "inline1")), false);
  assert.strictEqual(md.canEditRichText(ctxOf({ text: "سلام" })), true);
  assert.strictEqual(md.canEditRichText(ctxOf({ rich_message: {} })), true);
  assert.strictEqual(md.canEditRichText(ctxOf({ photo: [{}], caption: "x" })), false);
  assert.strictEqual(md.canEditRichText(ctxOf(undefined, "inline1")), false);
});

check("fal photo share: caption + cached-photo result passthrough", () => {
  const inline = require(path.join(outDir, "shared", "inline-mode.js"));
  const caption = inline.buildFalPhotoCaption({
    ghazalNumber: 255,
    firstCouplet: ["یوسف گم‌گشته بازآید به کنعان غم مخور", "کلبهٔ احزان شود روزی گلستان غم مخور"],
    interpretation: "غمگین نباشید؛ گمشدهٔ شما پیدا می‌شود. " + "x".repeat(400),
    botUsername: "YourBotUsername",
  });
  assert.ok(caption.includes("فال حافظ — غزل شمارهٔ ۲۵۵"), caption);
  assert.ok(caption.includes("شاعر: «حافظ شیرازی»"), caption);
  assert.ok(caption.includes("📜 از ربات شعر فارسی\n@YourBotUsername"), caption);
  assert.ok(caption.length <= 1024, String(caption.length));
  // Title + description beside the inline thumbnail (blank-row fix).
  const meta = inline.falPhotoResultMeta({
    ghazalNumber: 255,
    firstCouplet: ["یوسف گم‌گشته بازآید به کنعان غم مخور", "کلبهٔ احزان شود روزی گلستان غم مخور"],
  });
  assert.strictEqual(meta.title, "🔮 فال حافظ — غزل شمارهٔ ۲۵۵");
  assert.strictEqual(
    meta.description,
    "یوسف گم‌گشته بازآید به کنعان غم مخور / کلبهٔ احزان شود روزی گلستان غم مخور"
  );
  const photo = {
    type: "photo", id: "falimg-255", photo_file_id: "FILEID",
    ...meta, caption, parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "خواندن کامل در ربات", style: "primary", url: "https://t.me/x" }]] },
  };
  assert.deepStrictEqual(inline.toRichResults([photo]), [photo]);
  assert.deepStrictEqual(inline.toPlainResults([photo]), [photo]);
});

check("fal share photo-only + empty inline = beyt + fal photo only + 3-button fal row", () => {
  const inline = require(path.join(outDir, "shared", "inline-mode.js"));
  const cards = require(path.join(outDir, "services", "image-cards", "index.js"));
  // Cache-key parsing drives which ghazals can offer the photo inline.
  assert.strictEqual(cards.falNumberFromCardCacheKey("v3|fal|/hafez/ghazal/sh136|-|paper", 3, "paper"), 136);
  assert.strictEqual(cards.falNumberFromCardCacheKey("v2|fal|/hafez/ghazal/sh136|-|paper", 3, "paper"), null);
  assert.strictEqual(cards.falNumberFromCardCacheKey("v3|fal|/hafez/ghazal/sh999|-|paper", 3, "paper"), null);
  assert.strictEqual(cards.falNumberFromCardCacheKey("v3|poem|/hafez/ghazal/sh5|-|paper", 3, "paper"), null);
  // Photo caption carries the text: two بیت + interpretation + attribution.
  const caption = inline.buildFalPhotoCaption({
    ghazalNumber: 136,
    firstCouplet: ["مصراع یکم بیت اول", "مصراع دوم بیت اول"],
    secondCouplet: ["مصراع یکم بیت دوم", "مصراع دوم بیت دوم"],
    interpretation: "تفسیر ".repeat(200),
    botUsername: "YourBotUsername",
  });
  assert.ok(caption.includes("مصراع یکم بیت دوم"), caption);
  assert.ok(caption.includes("تفسیر فال:"), caption);
  assert.ok(caption.length <= 1024, String(caption.length));
  // Source-level guards: no fal invite, photo-only share, no row pop-merge.
  const inlineSrc = fs.readFileSync(path.join(repo, "src/shared/inline-mode.ts"), "utf8");
  assert.ok(!inlineSrc.includes("fal-invite"), "fal invite must be gone");
  assert.ok(!inlineSrc.includes("نیت کنید و در ربات"), "invite text must be gone");
  assert.ok(inlineSrc.includes("return photo ? [photo] : [textCard];"), "fal share must be photo-only");
  // Empty inline query: ONLY 🎲 بیت تصادفی + 🔮 fal photo (2026-12-30).
  assert.ok(!inlineSrc.includes("daily-invite"), "شعر روزانه must leave the empty inline query");
  assert.ok(!inlineSrc.includes("fal-inline-"), "fal text card must leave the empty inline query");
  assert.ok(inlineSrc.includes("requireCachedCard: false"), "inline fal must offer unseen ghazals beyond cached cards");
  assert.ok(inlineSrc.includes('"inline_offer"'), "inline fal offer must be recorded as seen");
  assert.ok(inlineSrc.includes('"inline_chosen"'), "chosen fal must be recorded as received");
  // Both fal paths (empty query + fal:/falimg: share) go through
  // falArticleResult: ARTICLE result (iOS ignores cached-photo
  // title/description) swapped to the photo on chosen_inline_result.
  assert.strictEqual(
    (inlineSrc.match(/await falArticleResult\(/g) || []).length, 2,
    "empty-query and share fal must share falArticleResult"
  );
  assert.ok(!inlineSrc.includes('type: "photo",\n    id: `falimg-'), "no cached-photo inline result (iOS blank row)");
  assert.ok(inlineSrc.includes('bot?.on("chosen_inline_result"'), "chosen handler registered");
  assert.ok(inlineSrc.includes("editMessageMediaInline"), "placeholder swapped to photo");
  assert.ok(inlineSrc.includes("editMessageTextInline"), "full-text fallback on media failure");
  assert.deepStrictEqual(inline.parseFalPhotoResultId("falphoto-136-t_abc"), { ghazalNumber: 136, fullPayload: "t_abc" });
  assert.strictEqual(inline.parseFalPhotoResultId("falphoto-999-t_abc"), null);
  assert.strictEqual(inline.parseFalPhotoResultId("beyt-random-x"), null);
  assert.ok(inlineSrc.includes("const meta = falPhotoResultMeta({"), "fal article needs title+description");
  assert.ok(inlineSrc.includes("const answerOpts = { cache_time: 0, is_personal: true };"), "inline answers must never be cached");
  assert.ok(!inlineSrc.includes("cache_time: shared"), "stale inline cache must stay gone");
  // /start always main menu + quiz emoji 🎮 (2026-12-30).
  const startSrc = fs.readFileSync(path.join(repo, "src/commands/index.ts"), "utf8");
  assert.ok(startSrc.includes("await abandonQuizForChat(ctx);"), "/start must abandon active quiz");
  const quizSrc = fs.readFileSync(path.join(repo, "src/shared/quiz.ts"), "utf8");
  assert.ok(!quizSrc.includes("🎲 <b>بازی حدس شاعر</b>"), "quiz header must be 🎮");
  assert.ok(quizSrc.includes("🎮 <b>بازی حدس شاعر</b>"));
  const displaySrc = fs.readFileSync(path.join(repo, "src/shared/poem-display.ts"), "utf8");
  assert.ok(!displaySrc.includes("inline_keyboard.pop()"), "row pop-merge bug must stay gone");
});

check("non-repeating fal: unseen pick, cached preference, cycle reset", () => {
  const fh = require(path.join(outDir, "services", "fal-history", "index.js"));
  const zero = () => 0;
  // Prefer cached-card ghazals, but never one already seen.
  assert.deepStrictEqual(
    fh.pickFalFromSeen({ seen: new Set([136]), prefer: [136, 308, 485], rng: zero }),
    { ghazalNumber: 308, reset: false }
  );
  // Cached set exhausted for this person -> any unseen ghazal.
  assert.deepStrictEqual(
    fh.pickFalFromSeen({ seen: new Set([136, 308, 485]), prefer: [136, 308, 485], rng: zero }),
    { ghazalNumber: 1, reset: false }
  );
  // Seen ghazals are never re-picked within the cycle.
  const seen = new Set([1, 2, 3]);
  for (let i = 0; i < 50; i++) {
    const p = fh.pickFalFromSeen({ seen, rng: Math.random });
    assert.ok(!seen.has(p.ghazalNumber) && !p.reset);
  }
  // Whole pool exhausted -> reset, last ghazal stays out (no immediate repeat).
  const all = new Set(Array.from({ length: 495 }, (_, i) => i + 1));
  const reset = fh.pickFalFromSeen({ seen: all, last: 495, rng: zero });
  assert.deepStrictEqual(reset, { ghazalNumber: 1, reset: true });
  for (let i = 0; i < 50; i++) {
    const p = fh.pickFalFromSeen({ seen: all, last: 308, rng: Math.random });
    assert.ok(p.reset && p.ghazalNumber !== 308);
  }
  // Identity keys: private/inline per person, groups per chat.
  assert.deepStrictEqual(fh.falKeyForContext({ from: { id: 7 }, chat: { id: 7, type: "private" } }), { key: "user:7", userId: 7 });
  assert.deepStrictEqual(fh.falKeyForContext({ from: { id: 7 }, chat: { id: -100, type: "supergroup" } }), { key: "chat:-100", chatId: -100 });
  assert.deepStrictEqual(fh.falKeyForContext({ from: { id: 7 } }), { key: "user:7", userId: 7 });
  // Wiring guards: in-bot + daily fal go through fal-history.
  const hafezSrc = fs.readFileSync(path.join(repo, "src/poets/hafez/fa/index.ts"), "utf8");
  assert.ok(hafezSrc.includes('pickAndRecordFal(falKey, "bot")'), "in-bot fal must be non-repeating");
  const dailySrc = fs.readFileSync(path.join(repo, "src/jobs/daily-digest.ts"), "utf8");
  assert.ok(dailySrc.includes("pickedFalForKey(falKeyForUser(r.telegramId))"), "daily fal must be per recipient");
  assert.ok(dailySrc.includes('"daily_fal"'), "daily fal must be recorded");
});

check("sponsor channel: parse refs, invite links, membership, gate wiring", () => {
  const bs = require(path.join(outDir, "services", "bot-settings", "index.js"));
  assert.deepStrictEqual(bs.parseChannelRef("@MyChannel"), { kind: "username", ref: "@MyChannel" });
  assert.deepStrictEqual(bs.parseChannelRef("https://t.me/MyChannel"), { kind: "username", ref: "@MyChannel" });
  assert.deepStrictEqual(bs.parseChannelRef("-1001234567890"), { kind: "id", ref: -1001234567890 });
  assert.strictEqual(bs.parseChannelRef("سلام"), null);
  assert.strictEqual(bs.parseChannelRef(""), null);
  assert.strictEqual(bs.parseInviteLink("https://t.me/+AbCdEfGh"), "https://t.me/+AbCdEfGh");
  assert.strictEqual(bs.parseInviteLink("t.me/joinchat/AbCdEf"), "https://t.me/joinchat/AbCdEf");
  assert.strictEqual(bs.parseInviteLink("https://example.com/x"), null);
  assert.strictEqual(bs.sponsorJoinUrl({ chatId: -1, title: "x", username: "chan" }), "https://t.me/chan");
  assert.strictEqual(bs.sponsorJoinUrl({ chatId: -1, title: "x", inviteLink: "https://t.me/+zz" }), "https://t.me/+zz");
  assert.strictEqual(bs.sponsorJoinUrl({ chatId: -1, title: "x" }), null);
  for (const s of ["creator", "administrator", "member"]) assert.ok(bs.isMemberStatus(s));
  assert.ok(bs.isMemberStatus("restricted", true));
  assert.ok(!bs.isMemberStatus("restricted", false));
  assert.ok(!bs.isMemberStatus("left") && !bs.isMemberStatus("kicked"));
  assert.ok(bs.botCanCheckMembers("administrator") && !bs.botCanCheckMembers("member"));
  // Gate keyboard colors: green join URL, blue recheck.
  const gate = require(path.join(outDir, "shared", "sponsor-gate.js"));
  const kb = gate.sponsorGateKeyboard({ enabled: true, chatId: -1001, title: "اسپانسر", username: "chan" });
  const rows = kb.inline_keyboard;
  assert.strictEqual(rows[0][0].style, "success");
  assert.strictEqual(rows[0][0].url, "https://t.me/chan");
  assert.strictEqual(rows[1][0].style, "primary");
  assert.strictEqual(rows[1][0].callback_data, "sponsor_check");
  assert.ok(gate.sponsorGateText({ enabled: true, chatId: -1, title: "کانال من" }).includes("عضو کانال «کانال من» شو"));
  // Wiring guards: gate registered before commands, inline switch_pm,
  // admin panel section present.
  const indexSrc = fs.readFileSync(path.join(repo, "src/index.ts"), "utf8");
  assert.ok(indexSrc.indexOf("addSponsorGate();") < indexSrc.indexOf("addDefaultCommands();"), "gate before commands");
  const inlineSrc2 = fs.readFileSync(path.join(repo, "src/shared/inline-mode.ts"), "utf8");
  assert.ok(inlineSrc2.includes("switch_pm_text"), "inline gate switch_pm");
  const adminSrc = fs.readFileSync(path.join(repo, "src/shared/admin-panel.ts"), "utf8");
  assert.ok(adminSrc.includes("📢 کانال اسپانسر"), "admin sponsor section");
  assert.ok(adminSrc.includes("forward_origin"), "forwarded channel accepted");
  const gateSrc = fs.readFileSync(path.join(repo, "src/shared/sponsor-gate.ts"), "utf8");
  assert.ok(gateSrc.includes('ctx.chat?.type !== "private"'), "groups not gated");
  assert.ok(gateSrc.includes("fail-open"), "fail-open documented");
});

check("group /help: commands table, morning status, colored buttons, scope", () => {
  const help = require(path.join(outDir, "shared", "help.js"));
  const cmds = require(path.join(outDir, "shared", "bot-commands.js"));
  const groupCmds = cmds.GROUP_COMMANDS.map((c) => c.command);
  assert.deepStrictEqual(groupCmds, ["help", "fal", "beyt", "mood", "quiz", "daily_on", "daily_off"]);
  assert.ok(cmds.PUBLIC_COMMANDS.some((c) => c.command === "help"));
  for (const c of cmds.GROUP_COMMANDS) assert.ok(c.description.length > 3);
  // Help rows match the registered group scope exactly.
  assert.deepStrictEqual(help.GROUP_HELP_ROWS.map(([c]) => c.slice(1)).sort(), [...groupCmds].sort());
  const off = help.buildGroupHelpRichHtml(false);
  assert.ok(off.includes("شعر صبحگاهی این گروه: خاموش"), off);
  assert.ok(off.includes("/daily_on") && off.includes("@YourBotUsername"), off);
  assert.ok(off.includes("/favorites") && off.includes("چت خصوصی"), off);
  assert.ok(help.buildGroupHelpRichHtml(true).includes("شعر صبحگاهی این گروه: روشن"));
  assert.ok(help.buildGroupHelpPlainHtml(false).includes("/quiz"));
  const kbOff = help.buildGroupHelpKeyboard(false).inline_keyboard;
  assert.strictEqual(kbOff[0][0].style, "success");
  assert.strictEqual(kbOff[0][0].callback_data, "help_daily_on");
  const kbOn = help.buildGroupHelpKeyboard(true).inline_keyboard;
  assert.strictEqual(kbOn[0][0].style, "danger");
  assert.strictEqual(kbOn[0][0].callback_data, "help_daily_off");
  for (const row of kbOff.slice(1)) for (const b of row) assert.strictEqual(b.style, "primary");
  assert.ok(help.buildPrivateHelpRichHtml().includes("/favorites"));
  // Wiring: /help registered, daily toggle admin-only, favorites not listed in groups.
  const helpSrc = fs.readFileSync(path.join(repo, "src/shared/help.ts"), "utf8");
  assert.ok(helpSrc.includes('bot.command("help"'));
  assert.ok(helpSrc.includes("senderCanManage(ctx)"), "help daily toggle admin-only");
  const indexSrc2 = fs.readFileSync(path.join(repo, "src/index.ts"), "utf8");
  assert.ok(indexSrc2.includes("addHelpHandlers();"));
  const commandsSrc = fs.readFileSync(path.join(repo, "src/commands/index.ts"), "utf8");
  assert.ok(commandsSrc.includes("علاقه‌مندی‌ها شخصی‌اند"), "favorites guarded in groups");
  const groupDailySrc = fs.readFileSync(path.join(repo, "src/shared/group-daily.ts"), "utf8");
  assert.ok(groupDailySrc.includes("/help همهٔ امکانات"), "welcome mentions /help");
});

console.log(`\nAll ${passed} rich-ui checks passed.`);
