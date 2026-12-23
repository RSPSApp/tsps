"use strict";

/**
 * Which deaths make a grave, and what goes in it (Wiki: Grave, Death):
 * - a PvM death puts every lost item in the grave, untradeables included; a PvP death drops
 *   them for the killer as before (or for nobody: a death to no player in the Revenant Caves, where
 *   "there are no graves", counts as one), and Ultimate Ironmen drop everything on the floor;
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
 */
function queryMakesGrave(query) {
  query.makesGrave = !query.playerKill && makesGrave(query.player, null);
  if (!query.playerKill || !query.item || !makesGrave(query.player, null)) return;
  const { player, item } = query;
  if (item.isTradeable() || item.isLostOnDeath()) return;
  if (rulesFor(player, null).untradeablesToGrave === true) {
    query.makesGrave = true;
    return;
  }
  if (!player.getEquipment().getItems().includes(item)) return;
  // Read-only preview of an unprotected item. The mutating death nomination is never emitted here.
  const policy = { player, item, makesGrave: false };
  Common.api().emitCustomEvent("gravestones:pvp-item", policy);
  query.makesGrave = policy.makesGrave === true;
}

/** Content may nominate victim-owned exceptions to the usual PvP routing.
 * `gravestones:pvp-items` { player, killer, eligible, items }: eligible is only
 * this death's lost, originally worn untradeables; items receives exact references.
 * The grave owner rechecks against its own set, never accepting other PvP loot.
 */
function takePvpExceptions(event) {
  const { player, killer, location } = event;
  if (!Common.core().PlayerDeathTask.costsAsPvp(player, killer)) return;
  if (!Common.api().getPluginConfig(ENABLED_CONFIG, true) || Common.ironmanMode(player) === "ultimate") return;
  const worn = player.getEquipment().getItems();
  const eligible = new Set(event.untradeables.filter(item => !item.isTradeable() && worn.includes(item)));
  if (eligible.size === 0) return;
  const originalSlots = new Map([...eligible].map(item => [item, { slot: worn.indexOf(item), id: item.getId() }]));
  const layout = event.layout ? {
    ...event.layout, inventory: event.layout.inventory?.slice(), equipment: event.layout.equipment?.slice(),
  } : undefined;
  const request = { player, killer, eligible: [...eligible], items: [] };
  Common.api().emitCustomEvent("gravestones:pvp-items", request);
  const selected = event.untradeables.filter(item => eligible.has(item) && request.items.includes(item) && !item.isTradeable());
  if (selected.length === 0) return;
  const taken = new Set(selected);
  // A nominee may change form. Preserve its original worn slot using our private
  // pre-query snapshot, without accepting layout or slot assignments from content.
  for (const item of selected) {
    const { slot, id } = originalSlots.get(item);
    if (layout?.equipment?.[slot] === id) layout.equipment[slot] = item.getId();
  }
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
 * (nothing listens on an ordinary world, so both stay false). `tradeablesToFloor`: a death with no killer
 * leaves tradeable items on the floor and only the rest go to the grave. `untradeablesToGrave`: a death to
 * a player drops tradeable items for the killer and puts the untradeable ones in the grave.
 */
function rulesFor(player, killer) {
  const rules = { player, killer: killer ?? null, tradeablesToFloor: false, untradeablesToGrave: false };
  Common.api().emitCustomEvent("gravestones:rules", rules);
  return rules;
}

function takeDeathDrops(event) {
  const { player, killer, location } = event;
  const rules = rulesFor(player, killer);
  const playerKill = Common.core().PlayerDeathTask.costsAsPvp(player, killer);
  const graves = playerKill ? rules.untradeablesToGrave === true && makesGrave(player, null) : makesGrave(player, killer);
  if (!graves) {
    takePvpExceptions(event);
    return;
  }
  const wilderness = Common.core().Wilderness.isIn(player);
  const floorTradeables = playerKill || rules.tradeablesToFloor === true;
  const piles = !floorTradeables && !wilderness && !player.getPrivateArea?.() && Common.getVarbit(player, "supplyPilesDisabled") !== 1;
  const lost = floorTradeables ? [...event.untradeables] : [...event.items, ...event.untradeables];
  const toGrave = [];
  const toFloor = floorTradeables ? [...event.items] : [];
  for (const item of lost) {
    const supply = Common.isSupply(item.getId());
    if (wilderness && (supply || isPhoenixNecklace(item)) && !survivesWilderness(player, item)) continue;
    if (piles && supply) toFloor.push(item);
    else toGrave.push(item);
  }
  if (floorTradeables && wilderness && !playerKill) {
    for (let i = toFloor.length - 1; i >= 0; i--) {
      if (Common.isSupply(toFloor[i].getId()) || isPhoenixNecklace(toFloor[i])) toFloor.splice(i, 1);
    }
  }
  event.items.length = 0;
  event.untradeables.length = 0;
  event.items.push(...toFloor);
  if (toFloor.length > 0 && !floorTradeables) player.sendMessage(SUPPLY_PILE_MESSAGE);
  Grave.store(player, location, toGrave.map(Common.record), event.layout, wilderness);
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
