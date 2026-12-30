const MOULAVI_INDEX_PATHS = [
  "shams/ghazalsh",
  "shams/mostadrakat",
  "shams/tarjeeat",
  "shams/robaeesh",
  "masnavi/daftar1",
  "masnavi/daftar2",
  "masnavi/daftar3",
  "masnavi/daftar4",
  "masnavi/daftar5",
  "masnavi/daftar6",
] as const;

type PoetPoolEntry = {
  author: string;
  labelFa: string;
  /** Full display name for attribution lines («شاعر: «سعدی شیرازی»»). */
  fullNameFa: string;
  /** One path chosen at random per roll (first level under author on Ganjoor). */
  indexPaths: readonly string[];
  useChunkSplit: boolean;
};

const POET_POOL: PoetPoolEntry[] = [
  { author: "hafez", labelFa: "حافظ", fullNameFa: "حافظ شیرازی", indexPaths: ["ghazal"], useChunkSplit: false },
  { author: "khayyam", labelFa: "خیام", fullNameFa: "خیام", indexPaths: ["robaee"], useChunkSplit: false },
  {
    author: "moulavi",
    labelFa: "مولانا",
    fullNameFa: "مولانا جلال‌الدین",
    indexPaths: MOULAVI_INDEX_PATHS,
    useChunkSplit: true,
  },
  {
    author: "saadi",
    labelFa: "سعدی",
    fullNameFa: "سعدی شیرازی",
    indexPaths: ["divan/ghazals", "divan/robaees", "divan/ghetes"],
    useChunkSplit: false,
  },
  {
    author: "ferdousi",
    labelFa: "فردوسی",
    fullNameFa: "فردوسی",
    indexPaths: [
      "shahname/aghaz",
      "shahname/sohrab",
      "shahname/kkhosro",
      "shahname/qmars",
    ],
    /** Shahname sections can exceed Telegram's 4096-char limit; line-split then char-split. */
    useChunkSplit: true,
  },
  {
    author: "nezami",
    labelFa: "نظامی",
    fullNameFa: "نظامی گنجوی",
    indexPaths: [
      "5ganj/makhzanolasrar",
      "5ganj/khosro-shirin",
      "5ganj/leyli-majnoon",
      "5ganj/7peykar",
    ],
    useChunkSplit: false,
  },
  // Verified against ganjoor.net on 2026-12-29 (HTTP 200 + poem-excerpt
  // list entries counted): attar/divana/ghazal-attar (853), ghasidea (31);
  // roodaki/robaeer (39), baghimande (130), parakande (178);
  // babataher/2beytiha (367; ghazal/ghaside are single pages, no list);
  // vahshi/divanv/ghazalv (398), robaee-vahshi (67), farhad-shirin (45).
  {
    author: "attar",
    labelFa: "عطار",
    fullNameFa: "عطار نیشابوری",
    indexPaths: ["divana/ghazal-attar", "divana/ghasidea"],
    useChunkSplit: false,
  },
  {
    author: "roodaki",
    labelFa: "رودکی",
    fullNameFa: "رودکی",
    indexPaths: ["robaeer", "baghimande", "parakande"],
    useChunkSplit: false,
  },
  {
    author: "babataher",
    labelFa: "باباطاهر",
    fullNameFa: "باباطاهر",
    indexPaths: ["2beytiha"],
    useChunkSplit: false,
  },
  {
    author: "vahshi",
    labelFa: "وحشی بافقی",
    fullNameFa: "وحشی بافقی",
    indexPaths: ["divanv/ghazalv", "divanv/robaee-vahshi", "farhad-shirin"],
    useChunkSplit: false,
  },
];

/**
 * Full poet name from a Ganjoor author slug («saadi»), a short label
 * («سعدی») or an already-full name; unknown values pass through unchanged.
 */
function fullPoetName(value: string): string {
  const aliases: Record<string, string> = { molana: "moulavi" };
  const entry = POET_POOL.find(
    (p) =>
      p.author === (aliases[value] ?? value) ||
      p.labelFa === value ||
      p.fullNameFa === value
  );
  return entry?.fullNameFa ?? value;
}

export { fullPoetName, MOULAVI_INDEX_PATHS, POET_POOL, type PoetPoolEntry };
