/**
 * Combo boss drops (Wiki: Raging Echoes League and Demonic Pacts League, "Combo boss drops"): a
 * part that needs other regions to become a usable item drops as the finished item instead (the
 * eternal crystal as eternal boots, a vestige as its ring). data/league-combo-drops.json lists the
 * parts, by cache gameval, with the leagues that do it and, where a part also drops elsewhere, the
 * NPCs it is replaced from. The rollers' loot passes through "npc-drops:roll" { player, npc?,
 * npcId?, drops } (NPC kills and the bosses that roll through NpcDrops, Doom of Mokhaiotl) or
 * "drops:rolled" { player, source, drops } (the raids' uniques, the Colosseum's waves, the key
 * chests, a Frozen Cache) before it is kept, and a league character's parts are replaced there in
 * place. A drop is { itemId | id, amount, noted? }; a finished item is one, unnoted, whatever the
 * part's stack.
 *
 * The collection log takes the part, by its own name, as the finished item drops: "collection-log:resolve"
 * (rsprox 227/910506 t2008 a Bonecrusher necklace logs "Hydra tail", 237/1150 t15013 echo boots log "Echo crystal").
 */
const Common = require("./Common.LeagueMode");
const DATA = require("../data/league-combo-drops.json");

let core = null;
let swaps = null;

/** Part id to its swaps: [{ finished, leagues, npcs }], from the cache's gamevals. */
function table() {
  if (swaps) return swaps;
  swaps = new Map();
  for (const { part, finished, leagues, npcs } of DATA.items) {
    const from = core.CacheDefinitions.getObjId(part);
    const to = core.CacheDefinitions.getObjId(finished);
    if (!(Number.isInteger(from) && from >= 0 && Number.isInteger(to) && to >= 0)) continue;
    const list = swaps.get(from) ?? [];
    list.push({ finished: to, leagues: new Set(leagues.map(Number)), npcs: npcs ? new Set(npcs.map((name) => name.toLowerCase())) : null });
    swaps.set(from, list);
  }
  return swaps;
}

/** The name of the NPC whose kill this is, lower-cased, or null when the roll names none. */
function npcName(event) {
  const name = (event.npc?.getCurrentDefinition?.() ?? event.npc?.getDefinition?.())?.getName?.()
    ?? (Number.isInteger(event.npcId) ? core.CacheDefinitions.getNpc?.(event.npcId)?.name : null);
  return name ? String(name).toLowerCase() : null;
}

/** A boss's own Soulreaper piece becomes one of the four the character holds none of (worn, carried or banked), or any when all are held. */
function anyPiece(player, league, itemId) {
  const { parts, leagues } = DATA.pieces;
  if (!leagues.includes(league)) return itemId;
  const ids = parts.map((part) => core.CacheDefinitions.getObjId(part));
  if (!ids.includes(itemId)) return itemId;
  const held = (id) => player.getInventory().getAmount(id) > 0 || player.getEquipment().getAmount(id) > 0 || player.getBank(core.Bank.getTabForItem(player, id)).getAmount(id) > 0;
  const missing = ids.filter((id) => !held(id));
  const from = missing.length ? missing : ids;
  return from[Math.floor(Math.random() * from.length)];
}

/** "npc-drops:roll" / "drops:rolled": a league character's parts become their finished items. */
function finishDrops(event) {
  if (!Array.isArray(event?.drops)) return;
  const league = Common.leagueOf(event.player);
  if (league === null) return;
  const all = table();
  let npc;
  for (const drop of event.drops) {
    const key = Number.isInteger(drop?.itemId) ? "itemId" : Number.isInteger(drop?.id) ? "id" : null;
    if (key) drop[key] = anyPiece(event.player, league, drop[key]);
    const candidates = key ? all.get(drop[key]) : null;
    if (!candidates) continue;
    if (npc === undefined) npc = npcName(event);
    const swap = candidates.find((entry) => entry.leagues.has(league) && (!entry.npcs || (npc !== null && entry.npcs.has(npc))));
    if (!swap) continue;
    drop[key] = swap.finished;
    drop.amount = 1;
    if (drop.noted) drop.noted = false;
  }
}

/**
 * "collection-log:resolve": a finished item of this league fills its part's slot. The raids' voucher stands for
 * three weapons, so each raid names its own as its loot is claimed.
 */
function logPart(request) {
  const league = Common.leagueOf(request.player);
  if (league === null || request.loggedId != null) return;
  const parts = DATA.items.filter(({ finished, leagues }) => leagues.includes(league)
    && core.CacheDefinitions.getObjId(finished) === request.itemId);
  if (new Set(parts.map(({ part }) => part)).size !== 1) return;
  request.loggedId = core.CacheDefinitions.getObjId(parts[0].part);
  if (parts[0].logName === "finished") request.shownId = request.itemId;
}

/** "quest:equipment-waived": a finished item whose training sits in a region its league does not ask for (`noTraining`). */
function waiveTraining(request) {
  const league = Common.leagueOf(request.player);
  if (league !== null && DATA.items.some(({ finished, leagues, noTraining }) => noTraining && leagues.includes(league)
    && core.CacheDefinitions.getObjId(finished) === request.itemId)) request.waived = true;
}

module.exports = function attach(api) {
  core = api.core;
  api.onCustomEvent("npc-drops:roll", finishDrops);
  api.onCustomEvent("drops:rolled", finishDrops);
  api.onCustomEvent("collection-log:resolve", logPart);
  api.onCustomEvent("quest:equipment-waived", waiveTraining);
};

module.exports.finishDrops = finishDrops;
