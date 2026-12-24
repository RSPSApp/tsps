"use strict";

/**
 * Enchanted lyres (https://oldschool.runescape.wiki/w/Enchanted_lyre rev 15361207,
 * https://oldschool.runescape.wiki/w/Enchanted_lyre(i) rev 15370507): Play, or the places on its submenu and on the worn
 * lyre, teleports to Rellekka; to Waterbirth Island after the hard Fremennik Diary, and to Neitiznot and Jatizso after
 * the elite one. Each teleport takes a charge, and the last leaves the uncharged lyre (3690), which Fossegrimen charges
 * again (Altar.FremennikTrials.js). The (i) lyre never runs out.
 *
 * The player strums (viking_lyre_play_once) and casts the standard teleport three ticks later: rsprox 228/2318 t2-t5,
 * 238/4166 t5-t8 and nine more, all seen from beside the player. The "perfectly tuned" jingle (163) is the one the Wiki
 * names for this teleport.
 *
 * Ours: that stepping away, or anything that stops a teleport, ends the strum with the charge kept; the text for a place
 * the diary hasn't opened; no message, as none is known; and that a used-up lyre is 3690. The Wiki lists that one as
 * "Uncharged", but also says the lyre "will revert to its unenchanted form", which could be the plain lyre (3689).
 */

const WILDERNESS_LEVEL = 20;
const SEQ_LYRE_PLAY_ONCE = 1320; // viking_lyre_play_once
const JINGLE_PERFECTLY_TUNED = 163;
const STRUM_TICKS = 3;
const LANDING_TRIES = 16;
/** Any free tile of the square within two tiles of Rellekka's (a tree stump fills one). */
const RELLEKKA = { name: "Rellekka", tile: [2662, 3644, 0], radius: 2 };
/** By the item's own option text; the cache spells Jatizso "Jatiszo". */
const PLACES = {
  Rellekka: RELLEKKA,
  "Waterbirth Island": { name: "Waterbirth Island", tile: [2551, 3755, 0], diary: "hard" },
  Neitiznot: { name: "Neitiznot", tile: [2336, 3802, 0], diary: "elite" },
  Jatiszo: { name: "Jatizso", tile: [2409, 3809, 0], diary: "elite" },
};
const CHARGED_NAMES = [1, 2, 3, 4, 5].map((charges) => `Enchanted lyre(${charges})`);
const UNLIMITED_NAME = "Enchanted lyre(i)";

let api;
let core;
/** What each charged lyre becomes when it is played. */
let nextLyre = new Map();
/** Player -> the strum under way: `until`, the cycle it ends on, in case the player's tasks were cancelled meanwhile. */
const strumming = new WeakMap();

function diaryComplete(player, tier) {
  const request = { player, diary: "fremennik", tier, complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function landingTile({ tile: [x, y, z], radius = 0 }) {
  const offset = () => core.Misc.randomInclusive(-radius, radius);
  for (let tries = 0; tries < LANDING_TRIES && radius > 0; tries++) {
    const tile = new core.Location(x + offset(), y + offset(), z);
    if (!core.RegionManager.blocked(tile, null)) return tile;
  }
  return new core.Location(x, y, z);
}

/** The container and slot holding the lyre: the one clicked, or wherever it has been moved to since. */
function findLyre(player, itemId, worn) {
  const containers = [player.getInventory(), player.getEquipment()];
  for (const container of worn ? containers.reverse() : containers) {
    const slot = container.getItems().findIndex((item) => item?.getId() === itemId);
    if (slot >= 0) return { container, slot };
  }
  return null;
}

function spendCharge(player, itemId, { worn, slot: clicked }) {
  const found = findLyre(player, itemId, worn);
  if (!found) return false;
  if (!nextLyre.has(itemId)) return true;
  const { container } = found;
  const slot = !worn && container === player.getInventory() && container.getItems()[clicked]?.getId() === itemId ? clicked : found.slot;
  container.setItem(slot, new core.Item(nextLyre.get(itemId), 1));
  container.refreshItems();
  if (container === player.getEquipment()) {
    core.BonusManager.update(player);
    player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  }
  return true;
}

/** Strums where the player stands, then runs `cast`; walking off, dying or another teleport ends it. */
function strum(player, cast) {
  const token = { until: core.World.processCycle + STRUM_TICKS };
  strumming.set(player, token);
  const from = player.getLocation().clone();
  player.getMovementQueue().reset();
  player.performAnimation(new core.Animation(SEQ_LYRE_PLAY_ONCE));
  player.getPacketSender().sendJingle(JINGLE_PERFECTLY_TUNED);
  core.TaskManager.submit(new core.CountdownTask(player, STRUM_TICKS, () => {
    if (strumming.get(player) !== token) return;
    strumming.delete(player);
    const stayed = player.isRegistered() && player.getHitpoints() > 0 && !player.isTeleportingReturn()
      && player.getLocation().equals(from) && player.getMovementQueue().size() === 0;
    if (stayed) cast();
  }));
}

function play(player, place, itemId, click) {
  if (strumming.get(player)?.until >= core.World.processCycle) return;
  if (place.diary && !diaryComplete(player, place.diary)) {
    player.sendMessage(`You need to complete the ${place.diary} Fremennik Diary to teleport to ${place.name}.`);
    return;
  }
  const { TeleportHandler, TeleportType } = core;
  const target = landingTile(place);
  if (!TeleportHandler.checkReqs(player, target, WILDERNESS_LEVEL)) return;
  TeleportHandler.confirm(player, target, () => strum(player, () => {
    if (!TeleportHandler.checkReqs(player, target, WILDERNESS_LEVEL) || !spendCharge(player, itemId, click)) return;
    TeleportHandler.teleport(player, target, TeleportType.NORMAL, false);
  }), WILDERNESS_LEVEL, { item: itemId });
}

function clickOf({ interfaceId, slot }) {
  return { worn: interfaceId === core.Equipment.INVENTORY_INTERFACE_ID, slot };
}

/** Play: a submenu entry goes there, the option itself to Rellekka. */
function playOption(event) {
  const place = event.subOption == null ? RELLEKKA : PLACES[event.subOption];
  if (!place) return false;
  play(event.player, place, event.itemId, clickOf(event));
  return true;
}

function placeOption(place) {
  return (event) => {
    play(event.player, place, event.itemId, clickOf(event));
    return true;
  };
}

function describeTeleports({ list }) {
  for (const { name, tile } of Object.values(PLACES)) {
    list.push({ path: ["Items", "Enchanted lyre"], key: name.toLowerCase().replaceAll(" ", "-"), name, tile: [...tile] });
  }
}

module.exports = {
  name: "EnchantedLyre",
  description: "Enchanted lyres: teleports to Rellekka, Waterbirth Island, Neitiznot and Jatizso, for a charge each unless the lyre is imbued.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    const I = core.ItemIdentifiers;
    const lyres = [I.ENCHANTED_LYRE, I.ENCHANTED_LYRE_1_, I.ENCHANTED_LYRE_2_, I.ENCHANTED_LYRE_3_, I.ENCHANTED_LYRE_4_, I.ENCHANTED_LYRE_5_];
    nextLyre = new Map(lyres.slice(1).map((id, index) => [id, lyres[index]]));
    const options = { Play: playOption };
    for (const [option, place] of Object.entries(PLACES)) options[option] = placeOption(place);
    for (const name of [...CHARGED_NAMES, UNLIMITED_NAME]) api.onItemAction(name, options);
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  },
};
