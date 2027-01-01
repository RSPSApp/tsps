// Who may open their own replays in the browser, where nobody logs in. ::replays puts a code in the address of the page it opens; the page
// swaps it at once for a key, which the browser keeps. An address ends up in histories and screenshots, so a code works once and for a
// minute only. Keys live until the server stops: after that ::replays gives a new one.
const { createHash, randomBytes } = require("node:crypto");

const CODE_MS = 60_000;
/** Browsers of one player that stay known; the oldest goes first. */
const KEYS_EACH = 5;

/** hash -> { id, name, until } */
const codes = new Map();
/** hash -> { id, name } */
const keys = new Map();

const secret = () => randomBytes(24).toString("base64url");
/** What is kept here opens nothing by itself. */
const hash = (text) => createHash("sha256").update(String(text)).digest("hex");

/** `id` is the account (lower case), `name` how it is shown. A newer code replaces the one before it. */
function newCode({ id, name }, now = Date.now()) {
  for (const [key, code] of codes) if (code.id === id || code.until <= now) codes.delete(key);
  const code = secret();
  codes.set(hash(code), { id, name, until: now + CODE_MS });
  return code;
}

/** The key for a code, once; undefined when it was used or is too old. */
function exchange(code, now = Date.now()) {
  const found = codes.get(hash(code));
  codes.delete(hash(code));
  if (!found || found.until <= now) return undefined;
  const { id, name } = found;
  const others = [...keys].filter(([, account]) => account.id === id);
  for (const [key] of others.slice(0, Math.max(0, others.length - KEYS_EACH + 1))) keys.delete(key);
  const key = secret();
  keys.set(hash(key), { id, name });
  return key;
}

const accountOf = (key) => keys.get(hash(key));

module.exports = { newCode, exchange, accountOf };
