import { AnalyticsEvent } from "../services/analytics";
import { BotUser } from "../services/users";
import { groupDailyStats } from "../services/group-subscriptions";
import { POET_POOL } from "./poet-pool";
import { MOODS } from "./mood-data";
import { buildTableRichHtml, faNumber } from "./rich-message";

/**
 * Admin statistics: user counts, opt-ins, event volume, poem views by poet
 * (new `poem_view` events carry meta.poet; older events are mapped from
 * their event names). Rendered as rich tables for the
 * admin panel, with a plain-text report kept for /stats fallback.
 */

const DAY_MS = 24 * 3600_000;
const WEEK_MS = 7 * DAY_MS;

/** Event-name prefixes that identify a poet in pre-`poem_view` analytics. */
const LEGACY_POET_PREFIXES: [string, string][] = [
  ["hafez", "hafez"],
  ["ghazal", "hafez"],
  ["ghete", "hafez"],
  ["saghiname", "hafez"],
  ["fal", "hafez"],
  ["poem_command", "hafez"],
  ["khayam", "khayyam"],
  ["moulavi", "moulavi"],
  ["masnavi", "moulavi"],
  ["saadi", "saadi"],
  ["ferdousi", "ferdousi"],
  ["nezami", "nezami"],
  ["attar", "attar"],
  ["roodaki", "roodaki"],
  ["babataher", "babataher"],
  ["vahshi", "vahshi"],
];

function poetOfEvent(event: string, metaPoet?: unknown): string | null {
  if (typeof metaPoet === "string" && metaPoet) return metaPoet;
  if (event.startsWith("gp_")) {
    const author = event.split(":")[1];
    return author || null;
  }
  for (const [prefix, poet] of LEGACY_POET_PREFIXES) {
    if (event.startsWith(prefix)) return poet;
  }
  return null;
}

/** Pure aggregation helper (unit-tested): grouped event rows -> per-poet views. */
function aggregatePoetViews(
  rows: { event: string; poet?: unknown; n: number }[]
): { author: string; labelFa: string; views: number }[] {
  const byAuthor = new Map<string, number>();
  for (const row of rows) {
    // Only count actual poem openings, not menu/list navigation, for legacy
    // events; poem_view is exact going forward.
    const isView =
      row.event === "poem_view" ||
      row.event === "beyt_view" ||
      row.event === "mood_view" ||
      row.event.includes("_poems_select_fa:") ||
      row.event.startsWith("gp_sel:") ||
      row.event === "fal" ||
      row.event === "hafez_get_fal" ||
      row.event === "poem_command";
    if (!isView) continue;
    const poet = poetOfEvent(row.event, row.poet);
    if (!poet) continue;
    byAuthor.set(poet, (byAuthor.get(poet) ?? 0) + row.n);
  }
  return POET_POOL.map((p) => ({
    author: p.author,
    labelFa: p.labelFa,
    views: byAuthor.get(p.author) ?? 0,
  })).sort((a, b) => b.views - a.views);
}

export type AdminStats = {
  totalUsers: number;
  activeUsers: number;
  newToday: number;
  new7d: number;
  deactivated7d: number;
  dailyPoemOn: number;
  dailyFalOn: number;
  groupsEnabled: number;
  groupsTotal: number;
  groupTitles: string[];
  poetsNarrowed: number;
  totalEvents: number;
  eventsToday: number;
  events7d: number;
  poetViews: { author: string; labelFa: string; views: number }[];
  moodViews: { mood: string; labelFa: string; views: number }[];
};

async function collectAdminStats(now = new Date()): Promise<AdminStats> {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const weekAgo = new Date(now.getTime() - WEEK_MS);
  const reachable = { active: { $ne: false } };

  const [
    totalUsers,
    activeUsers,
    newToday,
    new7d,
    deactivated7d,
    dailyPoemOn,
    dailyFalOn,
    poetsNarrowed,
    totalEvents,
    eventsToday,
    events7d,
  ] = await Promise.all([
    BotUser.countDocuments({}),
    BotUser.countDocuments(reachable),
    BotUser.countDocuments({ createdAt: { $gte: dayAgo } }),
    BotUser.countDocuments({ createdAt: { $gte: weekAgo } }),
    BotUser.countDocuments({ deactivatedAt: { $gte: weekAgo } }),
    BotUser.countDocuments({ dailyDigest: true, ...reachable }),
    BotUser.countDocuments({ dailyFal: true, ...reachable }),
    BotUser.countDocuments({
      dailyDigest: true,
      "dailyPoets.0": { $exists: true },
      ...reachable,
    }),
    AnalyticsEvent.countDocuments({}),
    AnalyticsEvent.countDocuments({ createdAt: { $gte: dayAgo } }),
    AnalyticsEvent.countDocuments({ createdAt: { $gte: weekAgo } }),
  ]);

  const groups = await groupDailyStats().catch(() => ({ enabled: 0, total: 0, titles: [] as string[] }));
  const grouped = (await AnalyticsEvent.aggregate([
    {
      $group: {
        _id: { event: "$event", poet: "$meta.poet" },
        n: { $sum: 1 },
      },
    },
  ])) as { _id: { event: string; poet?: string }; n: number }[];
  const poetViews = aggregatePoetViews(
    grouped.map((g) => ({ event: g._id.event, poet: g._id.poet, n: g.n }))
  );


  const moodGrouped = (await AnalyticsEvent.aggregate([
    { $match: { event: "mood_view" } },
    { $group: { _id: "$meta.mood", n: { $sum: 1 } } },
  ])) as { _id?: string; n: number }[];
  const moodViews = MOODS.map((m) => ({
    mood: m.id,
    labelFa: `${m.emoji} ${m.labelFa}`,
    views: moodGrouped.find((g) => g._id === m.id)?.n ?? 0,
  })).sort((a, b) => b.views - a.views);

  return {
    totalUsers,
    activeUsers,
    newToday,
    new7d,
    deactivated7d,
    dailyPoemOn,
    dailyFalOn,
    groupsEnabled: groups.enabled,
    groupsTotal: groups.total,
    groupTitles: groups.titles,
    poetsNarrowed,
    totalEvents,
    eventsToday,
    events7d,
    poetViews,
    moodViews,
  };
}

/** Rich dashboard HTML: user table + per-poet views table + top actions. */
function buildAdminStatsRichHtml(stats: AdminStats, unreadContacts = 0): string {
  const pct = (n: number, d: number) =>
    d > 0 ? ` (${faNumber(Math.round((n / d) * 100))}٪)` : "";
  const users = buildTableRichHtml({
    title: "🛠 پنل مدیریت — آمار کاربران",
    headers: ["شاخص", "مقدار"],
    rows: [
      ["کل کاربران", faNumber(stats.totalUsers)],
      ["کاربران قابل‌دسترس", faNumber(stats.activeUsers)],
      ["کاربر جدید (۲۴ ساعت)", faNumber(stats.newToday)],
      ["کاربر جدید (۷ روز)", faNumber(stats.new7d)],
      ["غیرفعال‌شده / بلاک (۷ روز)", faNumber(stats.deactivated7d)],
      [
        "شعر روزانه روشن",
        `${faNumber(stats.dailyPoemOn)}${pct(stats.dailyPoemOn, stats.activeUsers)}`,
      ],
      ["— با شاعر انتخابی", faNumber(stats.poetsNarrowed)],
      [
        "فال روزانه روشن",
        `${faNumber(stats.dailyFalOn)}${pct(stats.dailyFalOn, stats.activeUsers)}`,
      ],
      ["پیام تماس خوانده‌نشده", faNumber(unreadContacts)],
      [
        "گروه‌های شعر صبحگاهی",
        `${faNumber(stats.groupsEnabled)} از ${faNumber(stats.groupsTotal)}` +
          (stats.groupTitles.length ? ` — ${stats.groupTitles.join("، ")}` : ""),
      ],
    ],
  });
  const events = buildTableRichHtml({
    title: "رویدادها",
    headers: ["بازه", "تعداد"],
    rows: [
      ["کل رویدادها", faNumber(stats.totalEvents)],
      ["۲۴ ساعت اخیر", faNumber(stats.eventsToday)],
      ["۷ روز اخیر", faNumber(stats.events7d)],
    ],
  });
  const totalViews = stats.poetViews.reduce((a, p) => a + p.views, 0);
  const poets = buildTableRichHtml({
    title: "بازدید شعرها به تفکیک شاعر",
    intro: `مجموع بازدید شعر: ${faNumber(totalViews)}`,
    headers: ["ردیف", "شاعر", "بازدید", "درصد از کل"],
    rows: stats.poetViews.map((p, i) => [
      faNumber(i + 1),
      p.labelFa,
      faNumber(p.views),
      totalViews > 0
        ? `${faNumber(Math.round((p.views / totalViews) * 100))}٪`
        : "—",
    ]),
  });
  const moods = buildTableRichHtml({
    title: "💭 حال‌وهوا",
    headers: ["حال", "بازدید"],
    rows: stats.moodViews.map((m) => [m.labelFa, faNumber(m.views)]),
  });
  return users + events + poets + moods;
}

/** Plain-text operator snapshot (fallback / legacy /stats). */
async function buildStatsReport(): Promise<string> {
  const s = await collectAdminStats();
  const lines = [
    "📊 آمار بات",
    `کاربران: ${s.totalUsers} کل، ${s.activeUsers} قابل‌دسترس، ${s.newToday} جدید امروز، ${s.new7d} جدید در ۷ روز`,
    `شعر روزانه روشن: ${s.dailyPoemOn} — فال روزانه روشن: ${s.dailyFalOn} — گروه صبحگاهی: ${s.groupsEnabled}/${s.groupsTotal}`,
    `رویدادها: ${s.totalEvents} کل، ${s.eventsToday} امروز، ${s.events7d} در ۷ روز`,
    "",
    "بازدید شعر به تفکیک شاعر:",
    ...s.poetViews.map((p) => `• ${p.labelFa}: ${p.views}`),
    "",
    "حال‌وهوا:",
    ...s.moodViews.map((m) => `• ${m.labelFa}: ${m.views}`),
  ];
  return lines.join("\n");
}

export {
  aggregatePoetViews,
  buildAdminStatsRichHtml,
  buildStatsReport,
  collectAdminStats,
  poetOfEvent,
};
