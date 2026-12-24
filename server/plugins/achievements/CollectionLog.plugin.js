/**
 * The collection log (https://oldschool.runescape.wiki/w/Collection_log): what a player has
 * obtained, the log and overview interfaces, and the new-item message and popup. The contents come
 * from the cache (Data.CollectionLog); see docs/collection-log.md for the captured packets.
 *
 * Loot counts the moment it drops: every "npc-drops:roll" (NPC drops, and the rewards of the
 * Gauntlet, Wintertodt, the Colosseum, the Inferno and ToA) is read once its handlers have
 * finished editing it. A roll that is not the kill itself - a boss's pet re-roll, or loot whose
 * kill its plugin counts through "collection-log:count" - passes `countKill: false` so it logs
 * items without tallying a second kill. A roll, or one of its drops, whose popup live opens on the
 * line's tick passes `popupLater: false`; every other roll's popup comes a tick later. A roll that
 * its plugin logs at another moment passes `collectionLog: false` (the Doom logs its loot on claiming). Other sources and plugins use events:
 *   api.emitCustomEvent("collection-log:obtain", { player, itemId, amount?, category?, ensure?, silent?, popupLater? })
 *     (`popupLater`: the popup a tick after the line, as loot gets; see docs/collection-log.md)
 *   api.emitCustomEvent("collection-log:count", { player, category: "Zulrah", amount? })
 *   answer "collection-log:category-count" { player, category, struct, count, extraCounts? } with kept counts
 *   hear "collection-log:category-shown" { player, category, struct } when a page is drawn, for its own varbits
 *   ask "collection-log:slots" { player, category? } -> count: the category's slots filled (all, with none)
 *   ask "collection-log:obtained" { player, itemId } -> count: how many of a logged item the player has obtained
 *   ask "collection-log:kill-count" { player, category } -> count: a category's kill count (0 for none)
 *   ask "collection-log:stored-count" { player, category } -> count: the log's own fallback tally (migration)
 *   hear "collection-log:slot-filled" { player, itemId }: any slot filled, silent and ensured ones too
 *   hear "collection-log:item-obtained" { player, itemId, amount }: every obtain, repeats included
 *   hear "collection-log:reset" { player }: the log was cleared; page and item flags go back to 0
 *   hear "collection-log:new-item" { player, itemId }: an item newly earned and announced, from any source
 *   api.emitCustomEvent("collection-log:open", { player, category? })  open it, at a category by name
 *
 *   ::clog <item name|id> [amount]   obtain through the real path
 *   ::clog count <category> <n>      set a category's count
 *   ::clog reset                     clear the log
 */
const Data = require("./collectionlog/Data.CollectionLog");
const Progress = require("./collectionlog/Progress.CollectionLog");
const Interface = require("./collectionlog/Interface.CollectionLog");
const REWARD_SHOPS = new Set(require("./collectionlog/data/reward-shops.json"));
/** Combat Achievements' boss records: the NPCs whose kills open a differently named category. */
const MONSTERS = require("./combatachievements/data/monsters.json");

const USAGE = "Usage: ::clog <item name|id> [amount] | ::clog count <category> <n> | ::clog reset";

/**
 * The categories a kill tallies: an NPC's own name, or the category its combined page uses
 * ("Dagannoth Kings", "Callisto and Artio"...). The aliases and category names already live in
 * Combat Achievements' data/monsters.json; the small wilderness bosses it does not key are added
 * with their shared categories.
 */
const CATEGORY_BY_NPC = { ...MONSTERS.collectionLog };
for (const [monster, npcs] of Object.entries(MONSTERS.npcs ?? {})) {
  for (const npc of npcs) {
    if (!(npc in CATEGORY_BY_NPC)) CATEGORY_BY_NPC[npc] = MONSTERS.collectionLog[monster] ?? monster;
  }
}
Object.assign(CATEGORY_BY_NPC, {
  Artio: "Callisto and Artio",
  Spindel: "Venenatis and Spindel",
  "Calvar'ion": "Vet'ion and Calvar'ion",
});

function categoriesNamed(name) {
  const wanted = String(name ?? "").toLowerCase();
  return Data.tabs().flatMap((tab) => tab.categories).filter((category) => category.name.toLowerCase() === wanted);
}

function categoriesForNpc(name) {
  return categoriesNamed(CATEGORY_BY_NPC[name] ?? name);
}

/** "collection-log:slots" { player, category } -> count: the category's slots filled ("Hard Treasure Trails"). */
function slotsQuery(query) {
  if (!query?.player) return;
  // No category: every slot filled, as the log's own total counts them.
  if (query.category == null) {
    query.count = Progress.uniqueCount(query.player);
    return;
  }
  const category = categoriesNamed(query.category)[0];
  if (!category) return;
  query.count = category.items.filter((itemId) => Progress.obtained(query.player, itemId) > 0).length;
}

/** "collection-log:obtained" { player, itemId } -> count, for a logged item only (the Lost Property shop's "obtained before"). */
function obtainedQuery(query) {
  const itemId = Data.logItemId(Number(query?.itemId));
  if (query?.player && itemId != null) query.count = Progress.obtained(query.player, itemId);
}

/** A loot roll, read once every handler has finished with it. */
function onLoot(event) {
  if (!event?.player || !Array.isArray(event.drops)) return;
  queueMicrotask(() => {
    const { player, drops, npc } = event;
    const name = npc?.getDefinition?.()?.getName?.();
    // An Echo boss (Leagues VI) is the normal boss NPC: its loot is logged, its kill is not the boss's.
    if (name && event.countKill !== false && !npc?.getAttribute?.("echo-boss:encounter")) {
      for (const category of categoriesForNpc(name)) Progress.addCategoryCount(player, category);
    }
    // A roll logged later by its own plugin (the Doom's loot, on claiming) passes `collectionLog: false`.
    if (event.collectionLog === false) return;
    for (const drop of drops) {
      const itemId = Number(drop?.itemId ?? drop?.id);
      const amount = Number(drop?.amount ?? 1);
      // Loot's popup comes a tick after its line unless the roll or the drop opts out with
      // `popupLater: false` (champion scrolls; docs/collection-log.md).
      const popupLater = drop?.popupLater ?? event.popupLater ?? true;
      // A drop with `logAnnounceAfter` is logged now but told that many ticks later (Nex's uniques, after their notification).
      if (Number.isInteger(itemId)) Progress.obtain(player, itemId, amount, { popupLater: popupLater !== false, announceAfter: Number(drop?.logAnnounceAfter) || 0 });
    }
  });
}

function onObtain(request) {
  if (!request?.player) return;
  const { itemId } = Progress.slotFor(request.player, request.itemId);
  if (itemId == null) return;
  if (request.category && !Data.categoriesOf(itemId).some((category) => category.name === request.category)) return;
  request.added = Progress.obtain(request.player, request.itemId, Number(request.amount ?? 1), request);
}

function isLoggedItem(request) {
  request.logged = Data.logItemId(Number(request.itemId)) != null;
}

function onCount(request) {
  if (!request?.player) return;
  for (const category of categoriesNamed(request.category)) Progress.addCategoryCount(request.player, category, Number(request.amount ?? 1));
}

/** "collection-log:stored-count" { player, category }: the log's own fallback tally, for migrations. */
function storedCountQuery(request) {
  if (!request?.player) return;
  const category = categoriesNamed(request.category)[0];
  if (category) request.count = Progress.storedCategoryCount(request.player, category);
}

/** "collection-log:kill-count" { player, category }: the category's count, as the log shows it. */
function killCountQuery(request) {
  if (!request?.player) return;
  request.count = categoriesNamed(request.category)
    .reduce((sum, category) => sum + Progress.categoryCount(request.player, category), 0);
}

function onPurchase(event) {
  if (!REWARD_SHOPS.has(event.shopName) || !event.originalStock) return;
  Progress.obtain(event.player, event.itemId, event.amount);
}

function findItem(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const wanted = text.toLowerCase();
  for (const tab of Data.tabs()) {
    for (const category of tab.categories) {
      const match = category.items.find((id) => String(Data.itemName(id) ?? "").toLowerCase() === wanted);
      if (match !== undefined) return match;
    }
  }
  return null;
}

function clogCommand({ player, parts }) {
  const args = parts.slice(1);
  if (args[0]?.toLowerCase() === "reset") {
    Progress.reset(player);
    player.sendMessage("Your collection log has been cleared.");
    return true;
  }
  if (args[0]?.toLowerCase() === "count" && args.length >= 3 && /^\d+$/.test(args.at(-1))) {
    const matches = categoriesNamed(args.slice(1, -1).join(" "));
    if (matches.length === 0) player.sendMessage(`No collection log category is called "${args.slice(1, -1).join(" ")}".`);
    for (const category of matches) Progress.setCategoryCount(player, category, Number(args.at(-1)));
    if (matches.length) player.sendMessage(`${matches[0].name}: ${args.at(-1)}.`);
    return true;
  }
  const amount = args.length > 1 && /^\d+$/.test(args.at(-1)) ? Number(args.pop()) : 1;
  const itemId = args.length ? findItem(args.join(" ")) : null;
  if (itemId === null || !Data.isLogged(itemId)) {
    player.sendMessage(args.length ? `"${args.join(" ")}" is not in the collection log.` : USAGE);
    return true;
  }
  Progress.obtain(player, itemId, amount);
  player.sendMessage(`${Data.itemName(itemId)}: ${Progress.obtained(player, itemId)} obtained.`);
  return true;
}

module.exports = {
  name: "CollectionLog",
  description: "Collection log: records items obtained from drops and other sources, with the log and overview interfaces, new-item popups and a ::clog command.",
  register(api) {
    Data(api);
    Progress(api);
    require("./collectionlog/ItemVarbits.CollectionLog")(api);
    Interface(api);
    require("./collectionlog/Collector.CollectionLog")(api);
    api.onCustomEvent("npc-drops:roll", onLoot);
    api.onCustomEvent("collection-log:obtain", onObtain);
    api.onCustomEvent("collection-log:slots", slotsQuery);
    api.onCustomEvent("collection-log:obtained", obtainedQuery);
    api.onCustomEvent("collection-log:is-item", isLoggedItem);
    api.onCustomEvent("collection-log:count", onCount);
    api.onCustomEvent("collection-log:kill-count", killCountQuery);
    api.onCustomEvent("collection-log:stored-count", storedCountQuery);
    api.onCustomEvent("shop:purchase", onPurchase);
    api.registerCommand("clog", clogCommand, api.core.PlayerRights.ADMINISTRATOR, "Collection log: ::clog <item> [amount] | count <category> <n> | reset");
  },
  _test: { onLoot, onObtain, onCount, onPurchase, clogCommand, findItem },
};
