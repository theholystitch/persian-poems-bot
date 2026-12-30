/**
 * Colored inline buttons (Bot API `style` field on InlineKeyboardButton).
 *
 * Color scheme used across the bot:
 * - `primary` (blue): navigation — poets, main menu, sections, prev/next, links.
 * - `success` (green): positive actions — فال حافظ, random poem, روشن کردن.
 * - `danger` (red): destructive / exit actions — خاموش کردن, لغو, بازگشت.
 *
 * grammY 1.42 types this natively: `InlineKeyboard.text({ text, style }, data)`
 * and `.url({ text, style }, url)` (see AbstractInlineKeyboardButton), so the
 * label helpers below just build that object. `callbackButton` / `urlButton`
 * build raw button objects for keyboards assembled as plain arrays
 * (paginated poem lists).
 */

type ButtonStyle = "primary" | "success" | "danger";

type StyledLabel = { text: string; style: ButtonStyle };

const primaryLabel = (text: string): StyledLabel => ({ text, style: "primary" });
const successLabel = (text: string): StyledLabel => ({ text, style: "success" });
const dangerLabel = (text: string): StyledLabel => ({ text, style: "danger" });

type RawCallbackButton = {
  text: string;
  callback_data: string;
  style: ButtonStyle;
};

type RawUrlButton = { text: string; url: string; style: ButtonStyle };

function callbackButton(
  text: string,
  callbackData: string,
  style: ButtonStyle
): RawCallbackButton {
  return { text, callback_data: callbackData, style };
}

function urlButton(text: string, url: string, style: ButtonStyle): RawUrlButton {
  return { text, url, style };
}

export {
  callbackButton,
  dangerLabel,
  primaryLabel,
  successLabel,
  urlButton,
  type ButtonStyle,
  type RawCallbackButton,
  type RawUrlButton,
  type StyledLabel,
};
