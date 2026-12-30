import { InlineKeyboard } from "grammy";
import { isAdmin } from "./admin";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { DAILY_DIGEST_MENU_CALLBACK } from "./daily-digest-callbacks";

/** Callback data used for «منوی اصلی» from pool flows (random poem, etc.). */
const MAIN_MENU_BACK_CALLBACK = "back_to_poet_menu_fa";
/** 📚 شاعران submenu (the 10 poets, 2 per row). */
const POETS_MENU_CALLBACK = "menu_poets";
/** 🎮 سرگرمی submenu — games only (بازی حدس شاعر for now). */
const FUN_MENU_CALLBACK = "menu_fun";

type MainMenuPoet = { title: string; id: string };

const MAIN_MENU_POETS: MainMenuPoet[] = [
  { title: "حافظ شیرازی", id: "hafez" },
  { title: "خیام", id: "khayyam" },
  { title: "مولانا", id: "moulavi" },
  { title: "سعدی", id: "saadi" },
  { title: "فردوسی", id: "ferdousi" },
  { title: "نظامی", id: "nezami" },
  { title: "عطار نیشابوری", id: "attar" },
  { title: "رودکی", id: "roodaki" },
  { title: "باباطاهر", id: "babataher" },
  { title: "وحشی بافقی", id: "vahshi" },
];

/**
 * Grouped main menu (buttons were too many flat; فال حافظ and
 * شعر روزانه are each their own prominent home-page section, سرگرمی
 * holds the games):
 *   📚 شاعران
 *   🔮 فال حافظ
 *   🎲 بیت تصادفی
 *   💭 حال‌وهوا
 *   🌅 شعر روزانه
 *   🎮 سرگرمی
 *   ❤️ علاقه‌مندی‌های من | 📨 تماس با مدیر
 *   🛠 پنل مدیریت (admins only)
 * Pass the viewer's telegram id so the admin button can be gated.
 */
function buildMainKeyboard(viewerTelegramId?: number): InlineKeyboard {
  const keyboard = new InlineKeyboard()
    .text(primaryLabel("📚 شاعران"), POETS_MENU_CALLBACK)
    .row()
    .text(successLabel("🔮 فال حافظ"), "hafez_get_fal")
    .row()
    .text(successLabel("🎲 بیت تصادفی"), "random_beyt_fa")
    .row()
    .text(successLabel("💭 حال‌وهوا"), "menu_mood")
    .row()
    .text(primaryLabel("🌅 شعر روزانه"), DAILY_DIGEST_MENU_CALLBACK)
    .row()
    .text(successLabel("🎮 سرگرمی"), FUN_MENU_CALLBACK)
    .row()
    .text(primaryLabel("❤️ علاقه‌مندی‌های من"), "favs:0")
    .text(successLabel("📨 تماس با مدیر"), "contact_start");
  if (isAdmin(viewerTelegramId)) {
    keyboard.row().text(primaryLabel("🛠 پنل مدیریت"), "admin_panel");
  }
  return keyboard;
}

/** 📚 شاعران submenu: 10 poets, 2 per row, blue + red back to main menu. */
function buildPoetsKeyboard(): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  MAIN_MENU_POETS.forEach((poet, i) => {
    keyboard.text(primaryLabel(poet.title), `select_poet_fa:${poet.id}`);
    if (i % 2 === 1) keyboard.row();
  });
  keyboard.text(dangerLabel("بازگشت به منوی اصلی"), MAIN_MENU_BACK_CALLBACK);
  return keyboard;
}

/** 🎮 سرگرمی submenu: games only — بازی حدس شاعر (for now). */
function buildFunKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(successLabel("🎮 بازی حدس شاعر"), "quiz_start")
    .row()
    .text(dangerLabel("بازگشت به منوی اصلی"), MAIN_MENU_BACK_CALLBACK);
}

export {
  buildFunKeyboard,
  buildMainKeyboard,
  buildPoetsKeyboard,
  FUN_MENU_CALLBACK,
  MAIN_MENU_BACK_CALLBACK,
  MAIN_MENU_POETS,
  POETS_MENU_CALLBACK,
};
