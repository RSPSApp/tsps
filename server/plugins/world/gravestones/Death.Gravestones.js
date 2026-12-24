"use strict";

/**
 * Which deaths make a grave, and what goes in it (Wiki: Grave, Death):
 * - a PvM death puts every lost item in the grave, untradeables included, but for one its plugin leaves with its owner
 *   (`gravestones:pvm-stays`: a broken Dizana's quiver up to level 20 Wilderness);
 * - a death to a player drops the tradeable items for the killer, and the untradeable ones that neither break nor come
 *   apart go "in a grave where the victim died", below and above level 20 Wilderness (Wiki: Items Kept on Death, "Player
 *   versus Player death"; a recording at revision 242 marks a Saradomin staff for the grave with both toggles on). It is
 *   a grave as any other. What a death leaves with its owner stays there (`gravestones:pvp-stays`);
 * - a death to no player in the Revenant Caves, where "there are no graves", counts as PvP and makes none, and Ultimate
 *   Ironmen drop everything on the floor;
 * - what a PvM death drops on the floor of an instance lies where a grave would stand, not in an
 *   instance that is about to go (Wiki: Ultimate Ironman Mode, "Inside instances and the God Wars
 *   Dungeon items will still be put outside"; Items Kept on Death, "the tile other players would
 *   find their gravestone");
 * - with "Food/Potions can form supply piles on death" on (gravestone_supplypiles_disabled 0),
 *   lost food and potions are dropped where the player died instead: "Some supplies have been
 *   dropped where you died."; not in a private area (an instance: the Colosseum, Doom), which goes
 *   with its run, so there they go to the grave with the rest (Wiki: Fortis Colosseum, "All
 *   unprotected items are moved to the grave"; rsprox 238/04127, a Colosseum death holding an
 *   anglerfish, makes no pile and no message);
 * - in the Wilderness "food, potions, and phoenix necklaces cannot be sent to a grave or dropped,
 *   and are instead deleted", but for a looting bag's ("all of its contents will go to the player's
 *   gravestone, including food and potions"), and an existing grave moves to the new death.
 * World config `Gravestones:enabled` (default true) turns graves off: lost items fall to the
 * floor as they did before.
 */
const Common = require("./Common.Gravestones");
const Grave = require("./Grave.Gravestones");
const Timer = require("./Timer.Gravestones");

const ENABLED_CONFIG = "Gravestones:enabled";
const PHOENIX_NECKLACE = "Phoenix necklace";
const SUPPLY_PILE_MESSAGE = "Some supplies have been dropped where you died.";

function isPhoenixNecklace(item) {
  return item.getDefinition().getName() === PHOENIX_NECKLACE;
}

function makesGrave(player, killer) {
  if (killer && killer !== player) return false;
  if (!Common.api().getPluginConfig(ENABLED_CONFIG, true)) return false;
  return Common.ironmanMode(player) !== "ultimate";
}

/** Optional item scopes the preview to an unprotected copy; the owner gates PvP exceptions.
 * `gravestones:pvp-item` { player, item, makesGrave }: read-only content decision, no item mutation.
 * `byPlayer` false: ground where a death to no player costs what a player's kill does, without a grave.
 * Answers a mode's rules too, for a death that makes a grave: `tradeablesToFloor`, only untradeables go there, and
 * `everyUntradeable`, all of them do, so none stays with its owner (`pvm-stays`).
 */
function queryMakesGrave(query) {
  query.makesGrave = !query.playerKill && makesGrave(query.player, null);
  if (query.makesGrave) {
    const rules = rulesFor(query.player, null);
    query.tradeablesToFloor = rules.tradeablesToFloor === true;
    query.everyUntradeable = rules.untradeablesToGrave === true;
  }
  if (!query.playerKill || !query.item || !makesGrave(query.player, null)) return;
  const { player, item } = query;
  if (item.isPlayerTradeable() || item.isLostOnDeath()) return;
  const { untradeablesToGrave } = rulesFor(player, null);
  if (untradeablesToGrave === true) {
    query.makesGrave = true;
    return;
  }
  if (untradeablesToGrave !== false && query.byPlayer !== false) {
    query.makesGrave = !Common.core().Barrows.isBarrowsItem(item.getId()) && !staysOnPvpDeath(player, null, item, true);
    return;
  }
  if (!player.getEquipment().getItems().includes(item)) return;
  // Read-only preview of an unprotected item. The mutating death nomination is never emitted here.
  const policy = { player, item, makesGrave: false };
  Common.api().emitCustomEvent("gravestones:pvp-item", policy);
  query.makesGrave = policy.makesGrave === true;
}

/**
 * `gravestones:pvp-stays` { player, killer, item, preview, stays }: an untradeable that a death to a player leaves with
 * its owner instead of the grave (a broken one). `preview`: the Items Kept on Death screen asks, with the item as it is.
 */
function staysOnPvpDeath(player, killer, item, preview = false) {
  const query = { player, killer, item, preview, stays: false };
  Common.api().emitCustomEvent("gravestones:pvp-stays", query);
  return query.stays === true;
}

/** Content may nominate victim-owned exceptions to the usual PvP routing.
 * `gravestones:pvp-items` { player, killer, eligible, items }: eligible is only
 * this death's lost, originally worn untradeables; items receives exact references.
 * The grave owner rechecks against its own set, never accepting other PvP loot.
 * Returns the accepted items and the layout that goes with them.
 */
function nominatePvpItems(event) {
  const { player, killer } = event;
  const worn = player.getEquipment().getItems();
  const eligible = new Set(event.untradeables.filter(item => !item.isTradeable() && worn.includes(item)));
  if (eligible.size === 0) return { selected: [], layout: event.layout };
  const originalSlots = new Map([...eligible].map(item => [item, { slot: worn.indexOf(item), id: item.getId() }]));
  const layout = event.layout ? {
    ...event.layout, inventory: event.layout.inventory?.slice(), equipment: event.layout.equipment?.slice(),
  } : undefined;
  const request = { player, killer, eligible: [...eligible], items: [] };
  Common.api().emitCustomEvent("gravestones:pvp-items", request);
  const selected = event.untradeables.filter(item => eligible.has(item) && request.items.includes(item) && !item.isTradeable());
  // A nominee may change form. Preserve its original worn slot using our private
  // pre-query snapshot, without accepting layout or slot assignments from content.
  for (const item of selected) {
    const { slot, id } = originalSlots.get(item);
    if (layout?.equipment?.[slot] === id) layout.equipment[slot] = item.getId();
  }
  return { selected, layout };
}

/** A PvP death without a grave of its own (the Revenant Caves, Bounty Hunter) still makes one for a nominated item. */
function takePvpExceptions(event) {
  const { player, killer, location } = event;
  if (!Common.core().PlayerDeathTask.costsAsPvp(player, killer)) return;
  if (!Common.api().getPluginConfig(ENABLED_CONFIG, true) || Common.ironmanMode(player) === "ultimate") return;
  const { selected, layout } = nominatePvpItems(event);
  if (selected.length === 0) return;
  const taken = new Set(selected);
  for (let i = event.untradeables.length - 1; i >= 0; i--) {
    if (taken.has(event.untradeables[i])) event.untradeables.splice(i, 1);
  }
  Grave.store(player, location, selected.map(Common.record), layout, Common.core().Wilderness.isIn(player));
  Timer.track(player);
}

/** `gravestones:survives-wilderness` { player, item, survives }: whether the grave takes this supply all the same. */
function survivesWilderness(player, item) {
  const query = { player, item, survives: false };
  Common.api().emitCustomEvent("gravestones:survives-wilderness", query);
  return query.survives;
}

/**
 * `gravestones:rules` { player, killer, tradeablesToFloor, untradeablesToGrave }: a mode's grave routing
 * (nothing listens on an ordinary world). `tradeablesToFloor`: a death with no killer leaves tradeable items on the
 * floor, food and potions in the Wilderness too, and only the rest go to the grave: what was untradeable as the player
 * carried it (an imbued ring, which the death unimbues, and its coins). `untradeablesToGrave`: a PvP death's
 * untradeable items. Unanswered (null), a death to a player puts them in the grave, but for those that stay
 * (`gravestones:pvp-stays`); true puts all of them there, whoever killed the player; false makes no grave.
 */
function rulesFor(player, killer) {
  const rules = { player, killer: killer ?? null, tradeablesToFloor: false, untradeablesToGrave: null };
  Common.api().emitCustomEvent("gravestones:rules", rules);
  return rules;
}

/** What goes to the grave of a death to a player: its untradeables, but for those that stay with their owner. */
function takePvpUntradeables(event) {
  const { player, killer, untradeables } = event;
  const { selected, layout } = nominatePvpItems(event);
  const lost = untradeables.filter((item) => selected.includes(item) || !staysOnPvpDeath(player, killer, item));
  const stays = untradeables.filter((item) => !lost.includes(item));
  untradeables.splice(0, untradeables.length, ...stays);
  return { lost, layout };
}

/**
 * What goes to the grave of a death to no player: its untradeables, but for those `gravestones:pvm-stays` { player, item,
 * wildernessLevel, stays } leaves with their owner. The Items Kept on Death screen asks it too, with the item still whole.
 */
function takePvmUntradeables({ player, untradeables }, rules) {
  const wildernessLevel = Common.core().PlayerDeathTask.deathWildernessLevel(player, false);
  const stays = rules.untradeablesToGrave === true ? [] : untradeables.filter((item) => {
    const query = { player, item, wildernessLevel, stays: false };
    Common.api().emitCustomEvent("gravestones:pvm-stays", query);
    return query.stays === true;
  });
  return untradeables.splice(0, untradeables.length, ...stays).filter((item) => !stays.includes(item));
}

function takeDeathDrops(event) {
  const { player, killer, location } = event;
  const rules = rulesFor(player, killer);
  const playerKill = Common.core().PlayerDeathTask.costsAsPvp(player, killer);
  const usualPvp = playerKill && rules.untradeablesToGrave == null && Boolean(killer) && killer !== player;
  const graves = playerKill ? (usualPvp || rules.untradeablesToGrave === true) && makesGrave(player, null) : makesGrave(player, killer);
  if (!graves) {
    takePvpExceptions(event);
    return;
  }
  const wilderness = Common.core().Wilderness.isIn(player);
  const floorTradeables = playerKill || rules.tradeablesToFloor === true;
  const piles = !floorTradeables && !wilderness && !player.getPrivateArea?.() && Common.getVarbit(player, "supplyPilesDisabled") !== 1;
  const falls = (item) => playerKill || (item.isPlayerTradeable() && !event.fromUntradeables?.includes(item));
  const toFloor = floorTradeables ? event.items.filter(falls) : [];
  let layout = event.layout;
  let lost;
  if (usualPvp) ({ lost, layout } = takePvpUntradeables(event));
  else lost = [...event.items.filter((item) => !toFloor.includes(item)), ...takePvmUntradeables(event, rules)];
  const toGrave = [];
  for (const item of lost) {
    const supply = Common.isSupply(item.getId());
    if (wilderness && (supply || isPhoenixNecklace(item)) && !survivesWilderness(player, item)) continue;
    if (piles && supply) toFloor.push(item);
    else toGrave.push(item);
  }
  event.items.length = 0;
  event.items.push(...toFloor);
  if (toFloor.length > 0 && !floorTradeables) player.sendMessage(SUPPLY_PILE_MESSAGE);
  Grave.store(player, location, toGrave.map(Common.record), layout, wilderness);
  Timer.track(player);
}

/**
 * `player-death:floor-location` { player, location, tile }: where a PvM death's floor drops go, for a death without a
 * grave (an Ultimate Ironman's, or any with graves off). A private area always puts them outside. In a shared room they
 * move only if the room's graves do (a God Wars boss room), and a grave's owner leaves their supplies inside.
 */
function dropOutside(request) {
  const { player, location } = request;
  const area = player.getPrivateArea?.();
  const instanced = Boolean(area) && !area.countsAsMainWorld?.();
  if (!instanced && (area || makesGrave(player, null) || Common.core().Wilderness.isIn(player))) return;
  const { tile } = Grave.graveSpot(player, location);
  if (tile) request.tile = Grave.graveTile(new (Common.core().Location)(tile.x, tile.y, tile.z));
}

function attach(api) {
  Common.bind(api);
  api.onCustomEvent("player-death:floor-location", dropOutside);
  api.onPlayerDeathDrops(takeDeathDrops);
  api.onCustomEvent("gravestones:makes-grave", queryMakesGrave);
}

module.exports = { attach, makesGrave };
