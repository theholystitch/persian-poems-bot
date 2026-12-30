import { Context, InlineKeyboard } from "grammy";
import { callbackButton, type RawCallbackButton } from "./button-style";
import { editMessageOrReply } from "./menu-delivery";
import {
  buildBioRichHtml,
  buildListRichHtml,
  editOrSendRich,
  sendRich,
} from "./rich-message";

/**
 * Paginated poem/works list page, shared by every poet module.
 *
 * Body: rich-message table (شماره | عنوان) when possible, plain header text
 * otherwise. Keyboard: colored buttons — items and prev/next are `primary`
 * (blue navigation), «بازگشت» is `danger` (red). Callback data is supplied by
 * the caller and unchanged from the pre-rich UI, so pagination keeps working
 * whichever body form was delivered.
 */
export type PoemListPageOptions = {
  /** Header shown above the list, e.g. «اشعار حافظ». */
  header: string;
  items: { text: string; link: string }[];
  pageNum: number;
  itemPerPage: number;
  mode: "replyMessage" | "editMessage";
  /** Callback data for tapping an item. */
  itemCallback: (item: { text: string; link: string }) => string;
  prevCallback?: string;
  nextCallback?: string;
  backCallback: string;
  prevLabel?: string;
  nextLabel?: string;
};

async function showPoemListPage(
  ctx: Context,
  opts: PoemListPageOptions
): Promise<void> {
  const start = opts.pageNum * opts.itemPerPage;
  const pageItems = opts.items.slice(start, start + opts.itemPerPage);

  const rows: RawCallbackButton[][] = pageItems.map((item) => [
    callbackButton(item.text, opts.itemCallback(item), "primary"),
  ]);
  if (opts.prevCallback) {
    rows.push([
      callbackButton(opts.prevLabel ?? "⬅️ قبلی", opts.prevCallback, "primary"),
    ]);
  }
  if (opts.nextCallback) {
    rows.push([
      callbackButton(opts.nextLabel ?? "بعدی ➡️", opts.nextCallback, "primary"),
    ]);
  }
  rows.push([callbackButton("بازگشت", opts.backCallback, "danger")]);

  const keyboard = new InlineKeyboard(rows);
  const totalPages = Math.max(1, Math.ceil(opts.items.length / opts.itemPerPage));
  const pageLabel =
    totalPages > 1
      ? `صفحهٔ ${opts.pageNum + 1} از ${totalPages} — یک مورد را انتخاب کنید:`
      : "یک مورد را انتخاب کنید:";

  try {
    const html = buildListRichHtml({
      title: opts.header,
      items: pageItems.map((i) => i.text),
      startIndex: start + 1,
      pageLabel,
    });
    if (opts.mode === "replyMessage") {
      await sendRich(ctx, html, keyboard);
    } else {
      await editOrSendRich(ctx, html, keyboard);
    }
    return;
  } catch (e) {
    console.warn("rich list send failed, falling back to plain", e);
  }

  if (opts.mode === "replyMessage") {
    await ctx.reply(opts.header, { reply_markup: keyboard });
  } else {
    await editMessageOrReply(ctx, opts.header, { reply_markup: keyboard });
  }
}

/**
 * Poet bio: rich message with collapsible <details> when possible, plain
 * text otherwise. Keyboard (Wikipedia link + بازگشت) is built by the caller.
 */
async function showPoetBio(
  ctx: Context,
  opts: {
    poetLabel: string;
    bioText: string;
    wikiUrl: string;
    keyboard: InlineKeyboard;
  }
): Promise<void> {
  try {
    await editOrSendRich(ctx, buildBioRichHtml(opts), opts.keyboard);
    return;
  } catch (e) {
    console.warn("rich bio send failed, falling back to plain", e);
  }
  await editMessageOrReply(ctx, opts.bioText, { reply_markup: opts.keyboard });
}

export { showPoemListPage, showPoetBio };
