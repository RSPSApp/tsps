const { HttpError, readJson, send } = require("./Http.WorldAdmin");
const { originAllowed } = require("./Access.WorldAdmin");

/** Live poll notices end with `|p` (Open) and newspost notices with `|4` (Check). */
const BROADCAST_POLL_SUFFIX = "|p";
const BROADCAST_NEWS_SUFFIX = "|4";
const MAX_BROADCAST_LENGTH = 200;
const KINDS = new Set(["plain", "poll", "news"]);

function withSuffix(message, suffix) {
  return message.endsWith(suffix) ? message : `${message}${suffix}`;
}

function broadcastText(body) {
  if (typeof body.message !== "string") throw new HttpError(400, "Broadcast message must be a string.");
  const message = body.message.trim();
  if (!message) throw new HttpError(400, "Enter a broadcast message.");
  if (message.length > MAX_BROADCAST_LENGTH) {
    throw new HttpError(400, `Broadcast message must be ${MAX_BROADCAST_LENGTH} characters or fewer.`);
  }
  const kind = body.kind === undefined ? "plain" : body.kind;
  if (!KINDS.has(kind)) throw new HttpError(400, "Broadcast kind must be plain, poll or news.");
  if (kind === "poll") return withSuffix(message, BROADCAST_POLL_SUFFIX);
  if (kind === "news") return withSuffix(message, BROADCAST_NEWS_SUFFIX);
  return message;
}

function onlinePlayers(core) {
  const list = core?.World?.getPlayers?.();
  const players = [];
  if (typeof list?.forEach === "function") {
    list.forEach((player) => { if (player) players.push(player); });
    return players;
  }
  if (typeof list?.stream === "function") {
    for (const player of list.stream()) if (player) players.push(player);
  }
  return players;
}

async function broadcastRoutes(request, response, url, api) {
  if (url.pathname !== "/api/broadcast") return false;
  if (request.method !== "POST") throw new HttpError(405, "Method not allowed");
  if (!originAllowed(request)) throw new HttpError(403, "Cross-origin request refused");
  const core = api?.core;
  if (!core?.World || !core.ChatType || core.Server?.isShuttingDown?.()) {
    throw new HttpError(409, "Start the server before sending a broadcast.");
  }
  const message = broadcastText(await readJson(request));
  let sent = 0;
  for (const player of onlinePlayers(core)) {
    player.getPacketSender().sendTypedMessage(core.ChatType.BROADCAST, message);
    sent += 1;
  }
  send(response, 200, { ok: true, sent, message });
  return true;
}

module.exports = { broadcastRoutes, MAX_BROADCAST_LENGTH };
