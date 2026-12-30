/**
 * Scrubs bot tokens / credentials out of error text before it is
 * logged or sent to admins. grammY/network errors can embed the full
 * `https://api.telegram.org/bot<token>/...` URL in their message or stack.
 */
function scrubSecrets(text: string): string {
  let out = text
    .replace(
      /https?:\/\/api\.telegram\.org\/bot[^/\s"'\\]+/g,
      "https://api.telegram.org/bot<redacted>"
    )
    .replace(/\bbot\d{5,}:[A-Za-z0-9_-]{10,}/g, "bot<redacted>");
  for (const name of [
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_BOT_API_TOKEN_DEV",
    "TELEGRAM_BOT_API_TOKEN_PROD",
  ]) {
    const value = process.env[name]?.trim();
    if (value && value.length > 8) {
      out = out.split(value).join("<redacted>");
    }
  }
  return out;
}

/** One-line, secret-free description of an unknown error, safe for logs/DMs. */
function scrubError(e: unknown): string {
  let text: string;
  if (e instanceof Error) text = `${e.name}: ${e.message}`;
  else if (typeof e === "string") text = e;
  else {
    try {
      text = JSON.stringify(e) ?? String(e);
    } catch {
      text = String(e);
    }
  }
  return scrubSecrets(text);
}

export { scrubError, scrubSecrets };
