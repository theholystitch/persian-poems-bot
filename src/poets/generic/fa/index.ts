import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../../../services/analytics";
import {
  extractPoemsText,
  fetchHtmlPageFromGanjoor,
  getPoems,
} from "../../../services/ganjoor-crawler";
import PersianPoemsTelegramBot from "../../../services/telegram-bot";
import { dangerLabel, primaryLabel } from "../../../shared/button-style";
import { ganjoorIndexPathFromPoemLink, pathAfterAuthor } from "../../../shared/ganjoor-path";
import { editMessageOrReply, poemAwareMenuMode } from "../../../shared/menu-delivery";
import { buildPoemActionKeyboard, type PoemListNav } from "../../../shared/poem-display";
import { showPoemListPage, showPoetBio } from "../../../shared/poem-list";
import { derivePoemTitle } from "../../../shared/poem-titles";
import { POET_POOL } from "../../../shared/poet-pool";
import { buildPoemDelivery, replyPoem } from "../../../shared/send-poem-message";

/**
 * Config-driven poet menus for poets without a bespoke module (عطار، رودکی،
 * باباطاهر، وحشی بافقی). Sections come from the poet pool's verified Ganjoor
 * index paths; rendering (rich table lists/poems, colored buttons) is the
 * same shared path the bespoke poets use.
 *
 * Callback scheme (new, no clash with existing poets):
 * - `<author>_poems:fa`          sections menu
 * - `<author>_bio:fa`            bio
 * - `gp_menu:<author>`           back to this poet's menu
 * - `gp_sec:<author>:<idx>`      open section list, page 0
 * - `gp_page:<author>:<idx>:<n>` list page n
 * - `gp_sel:<author>:<link>`     open one poem
 */

type GenericPoet = {
  author: string;
  labelFa: string;
  menuText: string;
  bioText: string;
  wikiTitle: string;
  /** Section labels keyed by Ganjoor index path (from POET_POOL). */
  sectionLabels: Record<string, string>;
};

const GENERIC_POETS: GenericPoet[] = [
  {
    author: "attar",
    labelFa: "عطار",
    menuText: "عطار نیشابوری — غزلیات و قصاید دیوان او را از گنجور بخوانید.",
    bioText:
      "فریدالدین محمد عطار نیشابوری از بزرگ‌ترین شاعران و عارفان پارسی‌گوی سده‌های ششم و هفتم هجری است. منطق‌الطیر، الهی‌نامه، مصیبت‌نامه و تذکره‌الاولیا از آثار ماندگار اوست و دیوانش غزلیات و قصاید بسیاری دارد.",
    wikiTitle: "عطار نیشابوری",
    sectionLabels: {
      "divana/ghazal-attar": "غزلیات دیوان",
      "divana/ghasidea": "قصاید دیوان",
    },
  },
  {
    author: "roodaki",
    labelFa: "رودکی",
    menuText: "رودکی، پدر شعر فارسی — رباعیات و اشعار باقی‌ماندهٔ او را از گنجور بخوانید.",
    bioText:
      "ابوعبدالله جعفر بن محمد رودکی از نخستین شاعران بزرگ پارسی‌گوی و شاعر دربار سامانیان در سده‌های سوم و چهارم هجری است. از دیوان بزرگ او تنها بخشی باقی مانده که در گنجور گرد آمده است.",
    wikiTitle: "رودکی",
    sectionLabels: {
      robaeer: "رباعیات",
      baghimande: "اشعار باقی‌مانده",
      parakande: "اشعار پراکنده",
    },
  },
  {
    author: "babataher",
    labelFa: "باباطاهر",
    menuText: "باباطاهر همدانی — دوبیتی‌های او را از گنجور بخوانید.",
    bioText:
      "باباطاهر عریان همدانی از شاعران و عارفان نامدار ایران است که بیشتر با دوبیتی‌های ساده و سوزناکش به گویش لری و فارسی شناخته می‌شود.",
    wikiTitle: "باباطاهر",
    sectionLabels: {
      "2beytiha": "دوبیتی‌ها",
    },
  },
  {
    author: "vahshi",
    labelFa: "وحشی بافقی",
    menuText: "وحشی بافقی — غزلیات و رباعیات دیوان و مثنوی فرهاد و شیرین او را از گنجور بخوانید.",
    bioText:
      "کمال‌الدین وحشی بافقی از شاعران برجستهٔ سدهٔ دهم هجری است. دیوان او شامل غزلیات، قصاید و رباعیات است و مثنوی‌های فرهاد و شیرین، ناظر و منظور و خلد برین از آثار اوست.",
    wikiTitle: "وحشی بافقی",
    sectionLabels: {
      "divanv/ghazalv": "غزلیات دیوان",
      "divanv/robaee-vahshi": "رباعیات دیوان",
      "farhad-shirin": "فرهاد و شیرین",
    },
  },
];

const ITEM_PER_PAGE = 10;

function genericPoet(author: string): GenericPoet | undefined {
  return GENERIC_POETS.find((p) => p.author === author);
}

function sectionsOf(poet: GenericPoet): { label: string; path: string }[] {
  const entry = POET_POOL.find((p) => p.author === poet.author);
  return (entry?.indexPaths ?? []).map((path) => ({
    path,
    label: poet.sectionLabels[path] ?? path,
  }));
}

function wikiUrl(poet: GenericPoet): string {
  return `https://fa.wikipedia.org/wiki/${encodeURIComponent(poet.wikiTitle.replace(/ /g, "_"))}`;
}

const createGenericPoetMenuFa = (
  ctx: Context,
  author: string,
  editOrReply: "editMessage" | "replyMessage"
) => {
  const poet = genericPoet(author);
  if (!poet) return;
  const menu = new InlineKeyboard()
    .text(primaryLabel(`اشعار ${poet.labelFa}`), `${author}_poems:fa`)
    .row()
    .text(primaryLabel(`درباره ${poet.labelFa}`), `${author}_bio:fa`)
    .row()
    .text(primaryLabel(`📊 آمار ${poet.labelFa}`), `poet_stats:${author}`)
    .row()
    .text(dangerLabel("بازگشت"), "menu_poets")
    .row();
  if (editOrReply === "editMessage") {
    return editMessageOrReply(ctx, poet.menuText, { reply_markup: menu });
  }
  return ctx.reply(poet.menuText, { reply_markup: menu });
};

const createGenericSectionsMenu = (
  ctx: Context,
  poet: GenericPoet,
  editOrReply: "editMessage" | "replyMessage" = "editMessage"
) => {
  const menu = new InlineKeyboard();
  sectionsOf(poet).forEach((s, i) => {
    menu.text(primaryLabel(s.label), `gp_sec:${poet.author}:${i}`).row();
  });
  menu.text(dangerLabel("بازگشت"), `gp_menu:${poet.author}`);
  const text = "یک بخش را انتخاب کنید.";
  if (editOrReply === "editMessage") {
    return editMessageOrReply(ctx, text, { reply_markup: menu });
  }
  return ctx.reply(text, { reply_markup: menu });
};

async function openSectionPage(
  ctx: Context,
  poet: GenericPoet,
  sectionIdx: number,
  pageNum: number
): Promise<void> {
  const section = sectionsOf(poet)[sectionIdx];
  if (!section) return;
  const htmlPage = await fetchHtmlPageFromGanjoor(poet.author, section.path);
  const list = await getPoems(htmlPage);
  await showPoemListPage(ctx, {
    header: `اشعار ${poet.labelFa} — ${section.label}`,
    items: list,
    pageNum,
    itemPerPage: ITEM_PER_PAGE,
    mode: "editMessage",
    itemCallback: (item) => `gp_sel:${poet.author}:${item.link}`,
    prevCallback:
      pageNum > 0 ? `gp_page:${poet.author}:${sectionIdx}:${pageNum - 1}` : undefined,
    nextCallback:
      (pageNum + 1) * ITEM_PER_PAGE < list.length
        ? `gp_page:${poet.author}:${sectionIdx}:${pageNum + 1}`
        : undefined,
    backCallback: `${poet.author}_poems:fa`,
  });
}

async function openPoem(ctx: Context, poet: GenericPoet, itemLink: string): Promise<void> {
  const rel = pathAfterAuthor(poet.author, itemLink);
  const htmlPage = await fetchHtmlPageFromGanjoor(poet.author, rel);
  const poemText = await extractPoemsText(htmlPage);

  const indexPath = ganjoorIndexPathFromPoemLink(poet.author, itemLink);
  let listNav: PoemListNav | undefined;
  let poemTitle: string | undefined;
  if (indexPath) {
    const listPage = await fetchHtmlPageFromGanjoor(poet.author, indexPath);
    const list = await getPoems(listPage);
    const listIndex = list.findIndex((x: { link: string }) => x.link === itemLink);
    if (listIndex !== -1 && list.length > 1) {
      poemTitle = list[listIndex]?.text;
      listNav = {
        author: poet.author,
        indexPath,
        listIndex,
        listLength: list.length,
        backCallback: `${poet.author}_poems:fa`,
        poetLabel: poet.labelFa,
      };
    }
  }

  const title = poemTitle ?? derivePoemTitle(poemText);
  const keyboard = await buildPoemActionKeyboard(
    ctx,
    { link: itemLink, title, poetLabel: poet.labelFa },
    `${poet.author}_poems:fa`,
    listNav ? { listNav } : undefined
  );
  await replyPoem(
    ctx,
    buildPoemDelivery({ poetLabel: poet.labelFa, title, link: itemLink, poemText }),
    keyboard
  );
}

const addGenericPoetCallbacks = () => {
  const bot = PersianPoemsTelegramBot.bot;

  for (const poet of GENERIC_POETS) {
    bot?.callbackQuery(new RegExp(`^${poet.author}_poems:fa$`), async (ctx) => {
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, `${poet.author}_poems:fa`);
      return createGenericSectionsMenu(ctx, poet, poemAwareMenuMode(ctx));
    });

    bot?.callbackQuery(new RegExp(`^${poet.author}_bio:fa$`), async (ctx) => {
      saveAnalyticsEvent(ctx, `${poet.author}_bio`);
      const keyboard = new InlineKeyboard()
        .url(primaryLabel("ویکی‌پدیا"), wikiUrl(poet))
        .row()
        .text(dangerLabel("بازگشت"), `gp_menu:${poet.author}`);
      await showPoetBio(ctx, {
        poetLabel: poet.labelFa,
        bioText: poet.bioText,
        wikiUrl: wikiUrl(poet),
        keyboard,
      });
    });
  }

  bot?.callbackQuery(/^gp_menu:(.+)$/, async (ctx) => {
    const author = String(ctx.match![1]);
    saveAnalyticsEvent(ctx, `gp_menu:${author}`);
    return createGenericPoetMenuFa(ctx, author, "editMessage");
  });

  bot?.callbackQuery(/^gp_sec:([^:]+):(\d+)$/, async (ctx) => {
    const poet = genericPoet(String(ctx.match![1]));
    if (!poet) return;
    saveAnalyticsEvent(ctx, `gp_sec:${poet.author}:${ctx.match![2]}`);
    await openSectionPage(ctx, poet, parseInt(String(ctx.match![2]), 10), 0);
  });

  bot?.callbackQuery(/^gp_page:([^:]+):(\d+):(\d+)$/, async (ctx) => {
    const poet = genericPoet(String(ctx.match![1]));
    if (!poet) return;
    saveAnalyticsEvent(ctx, `gp_page:${poet.author}`);
    await openSectionPage(
      ctx,
      poet,
      parseInt(String(ctx.match![2]), 10),
      parseInt(String(ctx.match![3]), 10)
    );
  });

  bot?.callbackQuery(/^gp_sel:([^:]+):(.+)$/, async (ctx) => {
    const poet = genericPoet(String(ctx.match![1]));
    if (!poet) return;
    const itemLink = String(ctx.match![2]);
    saveAnalyticsEvent(ctx, `gp_sel:${poet.author}:${itemLink}`);
    await openPoem(ctx, poet, itemLink);
  });
};

export { addGenericPoetCallbacks, createGenericPoetMenuFa, GENERIC_POETS };
