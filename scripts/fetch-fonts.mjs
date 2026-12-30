#!/usr/bin/env node
/**
 * Download the Vazirmatn weights used by the fal image card.
 *
 * The .ttf files are not committed to git; this script fetches the four
 * weights the card needs from the official rastikerdar/vazirmatn
 * repository at the pinned v33.003 tag and verifies each file's
 * SHA-256 before writing it to assets/fonts/.
 *
 * Vazirmatn is licensed under the SIL Open Font License 1.1
 * (see assets/fonts/OFL.txt).
 *
 * Usage: npm run fetch-fonts   (or: node scripts/fetch-fonts.mjs)
 * Set FONT_DIR to download into a different directory.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "v33.003";
const BASE = `https://raw.githubusercontent.com/rastikerdar/vazirmatn/${TAG}/fonts/ttf`;

/** file name -> expected SHA-256 of the official v33.003 TTF */
const FONTS = {
  "Vazirmatn-ExtraBold.ttf":
    "5181c2e436cf1d5cf1c5631821b43d81881dca040a12c9a442ef5dc0007001cf",
  "Vazirmatn-SemiBold.ttf":
    "3f239d8364c14ee32c46b6839fa197c28958358b82a9673d2c6acc8506d78bc5",
  "Vazirmatn-Regular.ttf":
    "b69fd4c680b8f3f225feabcc655a2c585d97627b8f5f5c0f9985e894069f3a56",
  "Vazirmatn-Light.ttf":
    "9ab4f094b861b7d4e318f01953b9771ddeb189d7c79bbb3989d5a95a4b07ff60",
};

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fontDir = process.env.FONT_DIR?.trim()
  ? path.resolve(process.env.FONT_DIR.trim())
  : path.join(repoRoot, "assets", "fonts");

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function fetchFont(name, expected) {
  const dest = path.join(fontDir, name);
  if (existsSync(dest) && sha256(readFileSync(dest)) === expected) {
    console.log(`✓ ${name} (already present)`);
    return;
  }
  const url = `${BASE}/${name}`;
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`download failed for ${name}: HTTP ${res.status} (${url})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== expected) {
    throw new Error(
      `SHA-256 mismatch for ${name}: expected ${expected}, got ${actual}. ` +
        `Refusing to write it.`
    );
  }
  const tmp = `${dest}.tmp-${process.pid}`;
  writeFileSync(tmp, buf);
  renameSync(tmp, dest);
  console.log(`✓ ${name} (${(buf.length / 1024).toFixed(0)} KB)`);
}

mkdirSync(fontDir, { recursive: true });
console.log(`Fetching Vazirmatn ${TAG} into ${fontDir} …`);
for (const [name, expected] of Object.entries(FONTS)) {
  await fetchFont(name, expected);
}
console.log("Fonts ready. / فونت‌ها آماده‌اند.");
