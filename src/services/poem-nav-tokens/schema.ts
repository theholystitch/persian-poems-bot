import mongoose from "mongoose";

const { Schema } = mongoose;

/**
 * Short-lived button context, two kinds:
 * - list nav (◀ / ▶ within one Ganjoor index): author/indexPath/listIndex/…
 * - poem page («ادامهٔ شعر» pagination + «خواندن کامل شعر» from بیت تصادفی):
 *   link/title/poetLabel/heading + the base keyboard rows to re-attach.
 * - poem action (❤️ علاقه‌مندی / 🖼 کارت تصویری buttons):
 *   actionType (poem|beyt|fal) + beytIndex + snippet.
 */
const PoemNavTokenSchema = new Schema(
  {
    author: { type: String },
    indexPath: { type: String },
    listIndex: { type: Number },
    backCallback: { type: String },
    poetLabel: { type: String },
    link: { type: String },
    title: { type: String },
    heading: { type: String },
    keyboard: { type: Schema.Types.Mixed },
    actionType: { type: String, enum: ["poem", "beyt", "fal"] },
    beytIndex: { type: Number },
    snippet: { type: String },
    // Daily-broadcast ادامه buttons should survive a few days.
    createdAt: { type: Date, default: Date.now, expires: 7 * 24 * 3600 },
  },
  { collection: "poem_nav_tokens" }
);

export default PoemNavTokenSchema;
