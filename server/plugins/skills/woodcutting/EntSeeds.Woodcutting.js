/**
 * Ent seeds (OSRS Wiki, Ent seed): "a rare item that can be obtained while chopping certain types of
 * trees throughout Varlamore". Each log of an oak, willow, maple, teak, mahogany, yew or magic tree, or of
 * a camphor, ironwood or rosewood (the Locus Oasis hardwood patch), rolls 1/400; "Regular and dead trees
 * do not provide ent seeds."
 *
 * rsprox 1108 (rev 237, Leagues VI, magic trees in Auburnvale) tick 12064: on a chop roll that would have
 * given a log (logs at 12044 and 12068, every 4 ticks), the seed comes instead: no log, log line, XP or
 * logs-chopped count; `varlamore_ent_seed_lifetime` goes 0 to 1, the spam line "An ent seed falls out of
 * the tree!" and the seed lands straight in the inventory. They are used on the Vale Totems ents
 * (minigames/valetotems/Trails.ValeTotems.js).
 */
const ENT_SEED_CHANCE = 400;
const ENT_SEED = 31018;
const LIFETIME_VARP = "varlamore_ent_seed_lifetime";
const LIFETIME_ATTRIBUTE = "woodcutting:ent-seeds";
const MESSAGE = "An ent seed falls out of the tree!";
// TREES rows by name. Regular, dead, achey and the rest give none (Wiki).
const SEED_TREES = new Set(["oak", "willow", "maple", "teak", "mahogany", "yew", "magic", "camphor", "ironwood", "rosewood"]);
// Varlamore as the league areas map it (modes/data/league-areas.json "varlamore": map squares x 17-29,
// y 44-52): Auburnvale, the Tlati Rainforest, Aldarin, the Avium Savannah and the Custodia Mountains all
// lie in it, and so do the Locus Oasis and Nemus Retreat patches.
const VARLAMORE = { minX: 17 << 6, maxX: (30 << 6) - 1, minY: 44 << 6, maxY: (53 << 6) - 1 };

let pluginApi = null;

function inVarlamore(location) {
  if (!location) return false;
  const x = location.getX(), y = location.getY();
  return x >= VARLAMORE.minX && x <= VARLAMORE.maxX && y >= VARLAMORE.minY && y <= VARLAMORE.maxY;
}

function canDrop(tree, location) {
  return SEED_TREES.has(tree?.name) && inVarlamore(location);
}

/** On a winning chop of a seed tree in Varlamore, 1/400 gives the seed in place of the log; true when it did. */
function maybeGiveEntSeed(player, tree, location) {
  if (!player || !canDrop(tree, location) || Math.random() * ENT_SEED_CHANCE >= 1) return false;
  const { Item, ItemOnGroundManager, CacheDefinitions } = pluginApi.core;
  const lifetime = (player.getAttribute(LIFETIME_ATTRIBUTE) ?? 0) + 1;
  player.setAttribute(LIFETIME_ATTRIBUTE, lifetime);
  const varp = CacheDefinitions.getVarpId(LIFETIME_VARP);
  if (varp != null) player.getPacketSender().sendConfig(varp, lifetime);
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, MESSAGE);
  const seed = new Item(ENT_SEED, 1);
  // Ours: no recording with a full inventory (a log basket or banking relic keeps chopping going); the seed
  // falls to the ground, as an unstored log does.
  if (player.getInventory().getAddableAmount(seed) > 0) player.getInventory().add(seed, true);
  else ItemOnGroundManager.registers(player, seed);
  // "woodcutting:ent-seed" { player }: an ent seed from a chop.
  pluginApi.emitCustomEvent?.("woodcutting:ent-seed", { player });
  return true;
}

function sendLifetime({ player }) {
  const lifetime = player.getAttribute(LIFETIME_ATTRIBUTE);
  const varp = pluginApi.core.CacheDefinitions.getVarpId(LIFETIME_VARP);
  if (lifetime > 0 && varp != null) player.getPacketSender().sendConfig(varp, lifetime);
}

function attach(api) {
  pluginApi = api;
  api.persistAttribute(LIFETIME_ATTRIBUTE, 0);
  api.onPlayerLogin(sendLifetime);
}

module.exports = { attach, maybeGiveEntSeed, canDrop, ENT_SEED, ENT_SEED_CHANCE, MESSAGE, LIFETIME_ATTRIBUTE };
