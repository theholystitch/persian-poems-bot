import mongoose from "mongoose";
import PoemNavTokenSchema from "./schema";

const PoemNavToken =
  mongoose.models.PoemNavToken ??
  mongoose.model("PoemNavToken", PoemNavTokenSchema);

export type PoemNavTokenPayload = {
  author: string;
  indexPath: string;
  listIndex: number;
  backCallback: string;
  poetLabel: string;
};

async function createPoemNavToken(
  payload: PoemNavTokenPayload
): Promise<string> {
  const doc = await PoemNavToken.create(payload);
  return String(doc._id);
}

export type PoemPageTokenPayload = {
  /** Ganjoor path, e.g. `/nezami/5ganj/leyli-majnoon/sh24`. */
  link: string;
  title: string;
  poetLabel: string;
  heading?: string;
  /** Base inline-keyboard rows (without the pagination row), re-attached per page. */
  keyboard?: unknown[][];
};

/** Token behind «ادامهٔ شعر» / «خواندن کامل شعر» buttons (callback `pg:`/`full:`). */
async function createPoemPageToken(
  payload: PoemPageTokenPayload
): Promise<string> {
  const doc = await PoemNavToken.create(payload);
  return String(doc._id);
}

export { PoemNavToken, createPoemNavToken, createPoemPageToken };

export type PoemActionTokenPayload = {
  actionType: "poem" | "beyt" | "fal";
  link: string;
  title: string;
  poetLabel: string;
  beytIndex?: number;
  snippet?: string;
};

/** Token behind ❤️/🖼 buttons (callbacks `fav:<id>` / `card:<id>`). */
async function createPoemActionToken(
  payload: PoemActionTokenPayload
): Promise<string> {
  const doc = await PoemNavToken.create(payload);
  return String(doc._id);
}

export { createPoemActionToken };
