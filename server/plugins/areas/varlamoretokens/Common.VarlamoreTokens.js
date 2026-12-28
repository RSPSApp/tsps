/**
 * The seven red tokens of Varlamore (Wiki, Token (Varlamore)): which source gives one today, and what a player carries.
 *
 * Each day one source has a token for a player, by the length of their name and the day of the week; the name is the one
 * others see, spaces counted. Live days turn at midnight UTC. A source gives no second token while the first is in the
 * inventory, but does when it is in the bank.
 *
 * Ours: the cache holds twenty identical tokens (varlamore_nice_token_1 to _20) and nothing says which source gives which,
 * so the seven take the first seven in the Wiki's order; and every source that has a token gives it for certain (the Wiki
 * names conditions, never a chance).
 */
const { randomUUID } = require("node:crypto");
const { VARLAMORE_NICE_TOKENS: RED, NASTY_TOKENS: NASTY, FINAL_TOKENS: PURPLE } = require("../data/varlamore-tokens.json");

/** The Wiki's table: a one-letter name's sources from Monday on; each letter more has them a day later. */
const SOURCES = ["colosseum", "buffalo", "digging", "mining", "pickpocketing", "fishing", "bones"];

/** Each token found gets a value of its own here: the bank stacks only what is alike, and these never stack (Wiki). */
const COPY_META = "varlamore-tokens:copy";

let api = null;

function init(pluginApi) {
  api = pluginApi;
}

/** The source that has a token for a name of this length on this UTC day. */
function sourceFor(nameLength, now = Date.now()) {
  const monday = (new Date(now).getUTCDay() + 6) % 7;
  return SOURCES[(((monday - nameLength + 1) % 7) + 7) % 7];
}

const tokenOf = (source) => RED[SOURCES.indexOf(source)];

const carries = (player, itemId) => player.getInventory().contains(itemId);

/** Whether this source has a token for the player now. */
function hasToken(player, source) {
  return sourceFor(player.getDisplayName().length) === source && !carries(player, tokenOf(source));
}

const newCopy = () => ({ [COPY_META]: randomUUID() });

/** Hands over the source's token with its line; with no room it lands at the player's feet (ours). */
function find(player, source, message) {
  if (!hasToken(player, source)) return false;
  player.getInventory().forceAdd(player, new api.core.Item(tokenOf(source), 1, newCopy()));
  if (message) player.sendMessage(message);
  return true;
}

/** How many different ones of these tokens the player carries. */
const different = (player, tokens) => tokens.filter((id) => carries(player, id)).length;

module.exports = {
  RED, NASTY, PURPLE, init, api: () => api, core: () => api.core, sourceFor, tokenOf, newCopy, hasToken, find, different,
};
