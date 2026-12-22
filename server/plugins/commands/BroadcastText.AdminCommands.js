/** Live poll notices end with `|p` (Open) and newspost notices with `|4` (Check). */
const BROADCAST_POLL_SUFFIX = "|p";
const BROADCAST_NEWS_SUFFIX = "|4";
/** Cache enum 63 keys the client treats as a broadcast link suffix. */
const BROADCAST_LINK_SUFFIX = /\|[0-7p]$/;
const BROADCAST_TEXT_ERROR =
  "Broadcast text must use plain quotes and dashes, and a | only as a final link suffix such as |p or |4.";

function flattenBroadcastPunctuation(text) {
  return String(text ?? "")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-");
}

function normalizeBroadcastMessage(raw) {
  return flattenBroadcastPunctuation(raw).trim();
}

function withBroadcastSuffix(message, suffix) {
  return message.endsWith(suffix) ? message : `${message}${suffix}`;
}

function isControlCharacter(code) {
  return code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f);
}

function broadcastMessageError(message) {
  if (!message) return "Enter a broadcast message.";
  for (const character of message) {
    const code = character.codePointAt(0);
    if (isControlCharacter(code) || code > 0xff) return BROADCAST_TEXT_ERROR;
  }
  const body = BROADCAST_LINK_SUFFIX.test(message) ? message.slice(0, -2) : message;
  if (!body || body.includes("|")) return BROADCAST_TEXT_ERROR;
  return null;
}

function prepareBroadcastMessage(raw, suffix) {
  const normalized = normalizeBroadcastMessage(raw);
  if (!normalized) return { message: "", error: "Enter a broadcast message." };
  const message = suffix ? withBroadcastSuffix(normalized, suffix) : normalized;
  return { message, error: broadcastMessageError(message) };
}

module.exports = {
  BROADCAST_POLL_SUFFIX,
  BROADCAST_NEWS_SUFFIX,
  BROADCAST_TEXT_ERROR,
  flattenBroadcastPunctuation,
  normalizeBroadcastMessage,
  withBroadcastSuffix,
  broadcastMessageError,
  prepareBroadcastMessage,
};
