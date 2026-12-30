/*
 * شعر فارسی — مینی‌اپ تلگرام (نمونهٔ اولیه، بدون مرحلهٔ build)
 * دادهٔ شعرها از API گنجور می‌آید؛ تفسیر فال و بیت‌های حال‌وهوا در data.js است.
 * بیرون از تلگرام هم کار می‌کند (همهٔ فراخوانی‌های Telegram با guard هستند).
 */
"use strict";

var GANJOOR_API = "https://api.ganjoor.net/api/ganjoor";
var BOT_URL = "https://t.me/YourBotUsername";
var FAL_MAX = 495; // غزل‌های حافظ در گنجور: sh1 تا sh495

var MOODS = [
  { key: "عاشقانه", icon: "❤️" },
  { key: "غمگین", icon: "🌧️" },
  { key: "انگیزشی", icon: "🌱" },
  { key: "عرفانی", icon: "🕯️" },
  { key: "آرامش", icon: "🍃" },
  { key: "شاد", icon: "☀️" }
];

/* همان ده شاعر منوی ربات */
var POETS = [
  { name: "حافظ شیرازی", desc: "لسان‌الغیب", icon: "🔮" },
  { name: "خیام", desc: "رباعیات", icon: "🍷" },
  { name: "مولانا", desc: "مثنوی و دیوان شمس", icon: "🌀" },
  { name: "سعدی", desc: "گلستان و بوستان", icon: "🌹" },
  { name: "فردوسی", desc: "شاهنامه", icon: "🏹" },
  { name: "نظامی", desc: "خمسه", icon: "✨" },
  { name: "عطار نیشابوری", desc: "منطق‌الطیر", icon: "🕊️" },
  { name: "رودکی", desc: "پدر شعر فارسی", icon: "🌿" },
  { name: "باباطاهر", desc: "دوبیتی‌ها", icon: "⛰️" },
  { name: "وحشی بافقی", desc: "غزلیات", icon: "🦌" }
];

/* ---------- تلگرام (اختیاری؛ بیرون از تلگرام null است) ---------- */

var tg = (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;

function applyTelegramTheme() {
  if (!tg) return;
  // تم کاغذی پیش‌فرض می‌ماند؛ فقط رنگ دکمهٔ تلگرام را به‌عنوان لهجه می‌گیریم
  // تا اگر کاربر تم تیره/روشن خاصی داشت، دکمه‌ها با آن ناسازگار نباشند.
  var params = tg.themeParams || {};
  if (params.button_text_color) {
    document.documentElement.style.setProperty("--tg-button-text", params.button_text_color);
  }
  try {
    if (tg.setHeaderColor) tg.setHeaderColor("#f7ecd2");
    if (tg.setBackgroundColor) tg.setBackgroundColor("#f7ecd2");
  } catch (e) { /* نسخهٔ قدیمی تلگرام */ }
}

function initTelegram() {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
  } catch (e) { /* نادیده بگیر */ }
  applyTelegramTheme();
  if (tg.onEvent) tg.onEvent("themeChanged", applyTelegramTheme);
  if (tg.BackButton && tg.BackButton.onClick) {
    tg.BackButton.onClick(function () { switchTab("fal"); });
  }
}

function haptic(kind) {
  if (!tg || !tg.HapticFeedback) return;
  try {
    if (kind === "success") tg.HapticFeedback.notificationOccurred("success");
    else tg.HapticFeedback.impactOccurred(kind || "light");
  } catch (e) { /* نادیده بگیر */ }
}

function openBot() {
  if (tg && tg.openTelegramLink) tg.openTelegramLink(BOT_URL);
  else window.open(BOT_URL, "_blank", "noopener");
}

/* ---------- ابزار ---------- */

function $(id) { return document.getElementById(id); }

function faNum(n) {
  return String(n).replace(/\d/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[d]; });
}

function showOnly(ids, visibleId) {
  ids.forEach(function (id) { $(id).hidden = id !== visibleId; });
}

/* plainText گنجور: هر مصراع یک خط (\r\n)؛ بیت‌ها را جفت‌جفت برمی‌گرداند */
function parseCouplets(plainText) {
  var lines = String(plainText || "")
    .split(/\r?\n/)
    .map(function (s) { return s.trim(); })
    .filter(Boolean);
  var couplets = [];
  for (var i = 0; i + 1 < lines.length; i += 2) {
    couplets.push([lines[i], lines[i + 1]]);
  }
  if (lines.length % 2 === 1 && lines.length > 1) {
    couplets.push([lines[lines.length - 1], ""]);
  }
  return couplets;
}

function renderCouplets(container, couplets) {
  container.textContent = "";
  couplets.forEach(function (pair) {
    var div = document.createElement("div");
    div.className = "couplet";
    pair.forEach(function (mesra) {
      if (!mesra) return;
      var p = document.createElement("span");
      p.className = "mesra";
      p.textContent = mesra;
      div.appendChild(p);
    });
    container.appendChild(div);
  });
}

function ganjoorUrl(poem) {
  var url = poem && (poem.fullUrl || poem.url);
  if (!url) return "https://ganjoor.net";
  if (/^https?:\/\//.test(url)) return url;
  return "https://ganjoor.net" + (url.charAt(0) === "/" ? url : "/" + url);
}

function fetchJson(url) {
  return fetch(url, { headers: { "Accept": "application/json" } }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  });
}

/* ---------- تب‌ها ---------- */

var currentTab = "fal";

function switchTab(tab) {
  currentTab = tab;
  ["fal", "random", "mood", "poets"].forEach(function (name) {
    var panel = $("panel-" + name);
    var btn = $("tab-" + name);
    var active = name === tab;
    panel.hidden = !active;
    panel.classList.toggle("is-active", active);
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  window.scrollTo({ top: 0 });
  // دکمهٔ برگشت تلگرام: در تب‌های فرعی نشان داده می‌شود و به فال برمی‌گردد
  if (tg && tg.BackButton) {
    try {
      if (tab === "fal") tg.BackButton.hide();
      else tg.BackButton.show();
    } catch (e) { /* نادیده بگیر */ }
  }
}

/* ---------- 🔮 فال حافظ ---------- */

var FAL_STATES = ["fal-empty", "fal-loading", "fal-error", "fal-result"];
var currentFalNumber = null;

function takeFal() {
  haptic("medium");
  showOnly(FAL_STATES, "fal-loading");
  var n = 1 + Math.floor(Math.random() * FAL_MAX);
  var url = GANJOOR_API + "/poem?url=" + encodeURIComponent("/hafez/ghazal/sh" + n);

  fetchJson(url).then(function (poem) {
    var couplets = parseCouplets(poem.plainText);
    if (!couplets.length) throw new Error("empty poem");
    currentFalNumber = n;
    $("fal-title").textContent = poem.title || ("غزل شمارهٔ " + faNum(n));
    renderCouplets($("fal-couplets"), couplets);
    $("fal-ganjoor-link").href = ganjoorUrl(poem);

    var tafsir = (window.FAL_TAFSIR || {})[n];
    $("fal-tafsir-text").textContent = tafsir || "برای این غزل تفسیری در دسترس نیست.";
    $("fal-tafsir").hidden = true;
    $("fal-tafsir-btn").hidden = false;

    showOnly(FAL_STATES, "fal-result");
    haptic("success");
  }).catch(function () {
    showOnly(FAL_STATES, "fal-error");
  });
}

function revealTafsir() {
  haptic("light");
  $("fal-tafsir").hidden = false;
  $("fal-tafsir-btn").hidden = true;
  $("fal-tafsir").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------- 🎲 بیت تصادفی ---------- */

var RANDOM_STATES = ["random-empty", "random-loading", "random-error", "random-result"];

/* fullTitle گنجور چیزی شبیه «حافظ » غزلیات » غزل شمارهٔ ۱» است؛ بخش اول نام شاعر است */
function poetFromFullTitle(fullTitle) {
  if (!fullTitle) return "";
  return String(fullTitle).split(/[»>]/)[0].trim();
}

function takeRandomBeyt() {
  haptic("light");
  showOnly(RANDOM_STATES, "random-loading");

  fetchJson(GANJOOR_API + "/poem/random").then(function (poem) {
    var couplets = parseCouplets(poem.plainText);
    if (!couplets.length) throw new Error("empty poem");
    var couplet = couplets[Math.floor(Math.random() * couplets.length)];
    renderCouplets($("random-couplet"), [couplet]);
    var poet = poetFromFullTitle(poem.fullTitle);
    $("random-poet").textContent = poet ? "— " + poet : "";
    $("random-poem-title").textContent = poem.title || "";
    $("random-ganjoor-link").href = ganjoorUrl(poem);
    showOnly(RANDOM_STATES, "random-result");
  }).catch(function () {
    showOnly(RANDOM_STATES, "random-error");
  });
}

/* ---------- 💭 حال‌وهوا ---------- */

var currentMood = null;
var lastMoodIndex = {};

function renderMoodChips() {
  var wrap = $("mood-chips");
  wrap.textContent = "";
  MOODS.forEach(function (mood) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip" + (mood.key === currentMood ? " is-active" : "");
    btn.textContent = mood.icon + " " + mood.key;
    btn.setAttribute("aria-pressed", mood.key === currentMood ? "true" : "false");
    btn.addEventListener("click", function () { pickMood(mood.key); });
    wrap.appendChild(btn);
  });
}

function pickMood(key) {
  currentMood = key;
  haptic("light");
  renderMoodChips();
  showMoodBeyt();
}

function showMoodBeyt() {
  if (!currentMood) return;
  var seeds = (window.MOOD_SEEDS || {})[currentMood] || [];
  if (!seeds.length) return;
  var idx = Math.floor(Math.random() * seeds.length);
  if (seeds.length > 1 && idx === lastMoodIndex[currentMood]) {
    idx = (idx + 1) % seeds.length; // همان بیت قبلی تکرار نشود
  }
  lastMoodIndex[currentMood] = idx;
  var beyt = seeds[idx];
  renderCouplets($("mood-couplet"), [[beyt.mesra1, beyt.mesra2]]);
  $("mood-poet").textContent = beyt.poet ? "— " + beyt.poet : "";
  showOnly(["mood-empty", "mood-result"], "mood-result");
}

/* ---------- 📚 شاعران ---------- */

function renderPoets() {
  var grid = $("poet-grid");
  grid.textContent = "";
  POETS.forEach(function (poet) {
    var a = document.createElement("a");
    a.className = "poet-card";
    a.href = BOT_URL;
    a.target = "_blank";
    a.rel = "noopener";
    a.addEventListener("click", function (ev) {
      if (tg && tg.openTelegramLink) {
        ev.preventDefault();
        haptic("light");
        openBot();
      }
    });

    var icon = document.createElement("span");
    icon.className = "poet-emoji";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = poet.icon;

    var name = document.createElement("span");
    name.className = "poet-card-name";
    name.textContent = poet.name;

    var desc = document.createElement("span");
    desc.className = "poet-card-desc";
    desc.textContent = poet.desc;

    a.appendChild(icon);
    a.appendChild(name);
    a.appendChild(desc);
    grid.appendChild(a);
  });
}

/* ---------- شروع ---------- */

document.addEventListener("DOMContentLoaded", function () {
  initTelegram();

  document.querySelectorAll(".nav-item").forEach(function (btn) {
    btn.addEventListener("click", function () {
      haptic("light");
      switchTab(btn.getAttribute("data-tab"));
    });
  });

  $("fal-start").addEventListener("click", takeFal);
  $("fal-retry").addEventListener("click", takeFal);
  $("fal-again").addEventListener("click", takeFal);
  $("fal-tafsir-btn").addEventListener("click", revealTafsir);

  $("random-start").addEventListener("click", takeRandomBeyt);
  $("random-retry").addEventListener("click", takeRandomBeyt);
  $("random-again").addEventListener("click", takeRandomBeyt);

  $("mood-again").addEventListener("click", function () {
    haptic("light");
    showMoodBeyt();
  });

  renderMoodChips();
  renderPoets();
  switchTab("fal");
});
