import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  fetchHtmlPageFromGanjoor,
  getPoems,
} from "../services/ganjoor-crawler";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { dangerLabel, primaryLabel } from "./button-style";
import { editMessageOrReply } from "./menu-delivery";
import { POET_POOL } from "./poet-pool";
import { buildTableRichHtml, editOrSendRich, faNumber } from "./rich-message";

/**
 * Per-poet «آمار» view, inspired by Ganjoor's own stats tables
 * (ردیف | بخش | تعداد شعر | درصد از کل): counts poems in each of the poet's
 * Ganjoor index sections (the same index pages the bot already fetches).
 * Counts are cached in memory for 24h so opening آمار never hammers Ganjoor.
 */

const CACHE_TTL_MS = 24 * 3600_000;

/** Section labels keyed by `${author}:${indexPath}`. */
const SECTION_LABELS: Record<string, string> = {
  "hafez:ghazal": "غزلیات",
  "khayyam:robaee": "رباعیات",
  "moulavi:shams/ghazalsh": "غزلیات شمس",
  "moulavi:shams/mostadrakat": "مستدرکات شمس",
  "moulavi:shams/tarjeeat": "ترجیعات شمس",
  "moulavi:shams/robaeesh": "رباعیات شمس",
  "moulavi:masnavi/daftar1": "مثنوی — دفتر اول",
  "moulavi:masnavi/daftar2": "مثنوی — دفتر دوم",
  "moulavi:masnavi/daftar3": "مثنوی — دفتر سوم",
  "moulavi:masnavi/daftar4": "مثنوی — دفتر چهارم",
  "moulavi:masnavi/daftar5": "مثنوی — دفتر پنجم",
  "moulavi:masnavi/daftar6": "مثنوی — دفتر ششم",
  "saadi:divan/ghazals": "غزلیات دیوان",
  "saadi:divan/robaees": "رباعیات دیوان",
  "saadi:divan/ghetes": "قطعات دیوان",
  "ferdousi:shahname/aghaz": "شاهنامه — آغاز",
  "ferdousi:shahname/sohrab": "شاهنامه — سهراب",
  "ferdousi:shahname/kkhosro": "شاهنامه — کیخسرو",
  "ferdousi:shahname/qmars": "شاهنامه — کیومرث",
  "nezami:5ganj/makhzanolasrar": "مخزن‌الاسرار",
  "nezami:5ganj/khosro-shirin": "خسرو و شیرین",
  "nezami:5ganj/leyli-majnoon": "لیلی و مجنون",
  "nezami:5ganj/7peykar": "هفت‌پیکر",
  "attar:divana/ghazal-attar": "غزلیات دیوان",
  "attar:divana/ghasidea": "قصاید دیوان",
  "roodaki:robaeer": "رباعیات",
  "roodaki:baghimande": "اشعار باقی‌مانده",
  "roodaki:parakande": "اشعار پراکنده",
  "babataher:2beytiha": "دوبیتی‌ها",
  "vahshi:divanv/ghazalv": "غزلیات دیوان",
  "vahshi:divanv/robaee-vahshi": "رباعیات دیوان",
  "vahshi:farhad-shirin": "فرهاد و شیرین",
};

/** Back callback to each poet's own menu (bespoke poets differ). */
const POET_MENU_CALLBACK: Record<string, string> = {
  hafez: "go-back-to-hafez-list",
  khayyam: "go-back-to-khayam-list",
  moulavi: "go-back-to-moulavi-list",
  saadi: "go-back-to-saadi-list",
  ferdousi: "go-back-to-ferdousi-list",
  nezami: "go-back-to-nezami-list",
};

export type PoetSectionStat = { label: string; path: string; count: number };

const cache = new Map<string, { at: number; rows: PoetSectionStat[] }>();

async function poetSectionStats(author: string): Promise<PoetSectionStat[]> {
  const hit = cache.get(author);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows;
  const entry = POET_POOL.find((p) => p.author === author);
  if (!entry) return [];
  const rows: PoetSectionStat[] = [];
  for (const path of entry.indexPaths) {
    let count = 0;
    try {
      const html = await fetchHtmlPageFromGanjoor(author, path);
      count = (await getPoems(html)).length;
    } catch (e) {
      console.warn("poet stats: ganjoor fetch failed", author, path, e);
    }
    rows.push({
      label: SECTION_LABELS[`${author}:${path}`] ?? path,
      path,
      count,
    });
  }
  cache.set(author, { at: Date.now(), rows });
  return rows;
}

/** Pure table builder (unit-tested): ردیف | بخش | تعداد شعر | درصد از کل. */
function buildPoetStatsRichHtml(
  poetLabel: string,
  rows: PoetSectionStat[]
): string {
  const total = rows.reduce((a, r) => a + r.count, 0);
  return buildTableRichHtml({
    title: `آمار ${poetLabel}`,
    intro: `مجموع شعرهای فهرست‌شده در گنجور: ${faNumber(total)}`,
    headers: ["ردیف", "بخش", "تعداد شعر", "درصد از کل"],
    rows: [
      ...rows.map((r, i) => [
        faNumber(i + 1),
        r.label,
        faNumber(r.count),
        total > 0 ? `${faNumber(Math.round((r.count / total) * 100))}٪` : "—",
      ]),
      ["—", "مجموع", faNumber(total), total > 0 ? "۱۰۰٪" : "—"],
    ],
  });
}

function poetStatsKeyboard(author: string): InlineKeyboard {
  const back = POET_MENU_CALLBACK[author] ?? `gp_menu:${author}`;
  return new InlineKeyboard()
    .text(primaryLabel("🔄 بروزرسانی آمار"), `poet_stats:${author}`)
    .row()
    .text(dangerLabel("بازگشت"), back);
}

async function showPoetStats(ctx: Context, author: string): Promise<void> {
  const entry = POET_POOL.find((p) => p.author === author);
  if (!entry) return;
  const rows = await poetSectionStats(author);
  const keyboard = poetStatsKeyboard(author);
  try {
    await editOrSendRich(
      ctx,
      buildPoetStatsRichHtml(entry.labelFa, rows),
      keyboard
    );
    return;
  } catch (e) {
    console.warn("rich poet stats failed, falling back to plain", e);
  }
  const total = rows.reduce((a, r) => a + r.count, 0);
  const lines = [
    `📊 آمار ${entry.labelFa} (مجموع ${total} شعر)`,
    ...rows.map((r, i) => `${i + 1}. ${r.label}: ${r.count}`),
  ];
  await editMessageOrReply(ctx, lines.join("\n"), { reply_markup: keyboard });
}

function addPoetStatsCallbacks(): void {
  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^poet_stats:([a-z]+)$/,
    async (ctx) => {
      const author = String(ctx.match![1]);
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, `poet_stats:${author}`);
      await showPoetStats(ctx, author);
    }
  );
}

export {
  addPoetStatsCallbacks,
  buildPoetStatsRichHtml,
  poetSectionStats,
  showPoetStats,
};
