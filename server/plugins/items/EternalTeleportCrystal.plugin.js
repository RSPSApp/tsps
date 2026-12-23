"use strict";

/**
 * The elven teleport crystals: https://oldschool.runescape.wiki/w/Eternal_teleport_crystal and
 * https://oldschool.runescape.wiki/w/Teleport_crystal
 *
 * The eternal one teleports to Lletya or Prifddinas with infinite charges. Teleport crystals (5) to (1) do the same
 * for a charge each, the last leaving a crystal teleport seed, and reach Prifddinas only once Song of the Elves is
 * complete. Toggle, shared by them all, swaps which of the two places is the left-click. The toggle is the player's elven teleport crystal setting
 * (`mourning_teleport_destination_toggle`): at 0 the first option goes to Lletya and the second to
 * Prifddinas, as the cache labels them; at 1 the first goes to Prifddinas and the second to Lletya.
 * The teleport is the standard one (714, spotanim 111, three ticks), and the eternal crystal sends no message.
 *
 * Ours: the toggle back to Lletya sends no message, as live's line for it is not known. So is the refusal before Song
 * of the Elves. The charged crystals' arrival line in Lletya was here before; no recording or Wiki page has it, so
 * Prifddinas sends none.
 */
const ITEM_NAME = "Eternal teleport crystal";
const CHARGED_NAME = "Teleport crystal";
const CHARGED_NAMES = [5, 4, 3, 2, 1].map((charges) => `${CHARGED_NAME} (${charges})`);
const SONG_OF_THE_ELVES = "song_of_the_elves";
const PRIFDDINAS_LOCKED = "You need to complete Song of the Elves to teleport to Prifddinas.";
const LLETYA_ARRIVAL = "You activate the teleport crystal and arrive in Lletya.";
const TOGGLE_VARBIT_NAME = "mourning_teleport_destination_toggle";
const TOGGLE_ATTRIBUTE = "elven-teleport-crystal:prifddinas-default";
const TELEPORTED_EVENT = "elven-teleport-crystal:teleported";
const PRIFDDINAS_DEFAULT_MESSAGE = "Your enchanted teleport crystals will now default to Prifddinas.";
const WILDERNESS_LEVEL_LIMIT = 20;

const LLETYA = { x: 2328, y: 3170, z: 0 };
/** Any tile of the square within two tiles of this one. */
const PRIFDDINAS = { x: 3264, y: 6066, z: 0 };
const PRIFDDINAS_RADIUS = 2;

let api = null;
let core = null;
/** What each charged crystal becomes when it is used. */
let nextCrystal = new Map();

function prifddinasDefault(player) {
  return player.getAttribute(TOGGLE_ATTRIBUTE) === true;
}

function sendToggle(player) {
  const id = core.CacheDefinitions.getVarbitId(TOGGLE_VARBIT_NAME);
  const sender = player.getPacketSender();
  const value = prifddinasDefault(player) ? 1 : 0;
  if (id != null && id >= 0 && sender.getVarbit(id) !== value) sender.sendVarbit(id, value);
}

/** The first option (click 1) is the default destination, the second the other one. */
function destinationFor(player, clickType) {
  return (clickType === 1) === prifddinasDefault(player) ? "prifddinas" : "lletya";
}

function tileFor(destination) {
  if (destination === "lletya") return new core.Location(LLETYA.x, LLETYA.y, LLETYA.z);
  const offset = () => core.Misc.randomInclusive(-PRIFDDINAS_RADIUS, PRIFDDINAS_RADIUS);
  return new core.Location(PRIFDDINAS.x + offset(), PRIFDDINAS.y + offset(), PRIFDDINAS.z);
}

function songOfTheElvesComplete(player) {
  const request = { player, key: SONG_OF_THE_ELVES, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Whether the crystal gives this player Prifddinas: the eternal one is only made after Song of the Elves. */
function reachesPrifddinas(player, itemId) {
  if (!nextCrystal.has(itemId) || songOfTheElvesComplete(player)) return true;
  player.sendMessage(PRIFDDINAS_LOCKED);
  return false;
}

/** Uses one charge of a charged crystal, in its own slot; false if the player no longer has it. */
function spendCharge(player, itemId, clickedSlot) {
  const inventory = player.getInventory();
  const slot = inventory.getItems()[clickedSlot]?.getId() === itemId ? clickedSlot : inventory.getSlotForItemId(itemId);
  if (slot < 0) return false;
  inventory.setItem(slot, new core.Item(nextCrystal.get(itemId), 1));
  inventory.refreshItems();
  return true;
}

function teleport(event) {
  const { player, itemId, clickType, slot } = event;
  const destination = destinationFor(player, clickType);
  if (destination === "prifddinas" && !reachesPrifddinas(player, itemId)) return true;
  const charged = nextCrystal.has(itemId);
  const tile = tileFor(destination);
  const { TeleportHandler, TeleportType } = core;
  if (!TeleportHandler.checkReqs(player, tile, WILDERNESS_LEVEL_LIMIT)) return true;
  TeleportHandler.confirm(player, tile, () => {
    if (charged && !spendCharge(player, itemId, slot)) return;
    TeleportHandler.teleport(player, tile, TeleportType.NORMAL, false, () => {
      if (charged && destination === "lletya") player.sendMessage(LLETYA_ARRIVAL);
      api.emitCustomEvent(TELEPORTED_EVENT, { player, itemId, destination });
    });
  }, WILDERNESS_LEVEL_LIMIT, { item: itemId });
  return true;
}

function toggle({ player, itemId }) {
  const toPrifddinas = !prifddinasDefault(player);
  if (toPrifddinas && !reachesPrifddinas(player, itemId)) return true;
  player.setAttribute(TOGGLE_ATTRIBUTE, toPrifddinas);
  sendToggle(player);
  if (toPrifddinas) player.sendMessage(PRIFDDINAS_DEFAULT_MESSAGE);
  return true;
}

function login({ player }) {
  if (player) sendToggle(player);
}

function describeTeleports({ list }) {
  for (const name of [ITEM_NAME, CHARGED_NAME]) {
    list.push({ path: ["Items", name], key: "lletya", name: "Lletya", tile: [LLETYA.x, LLETYA.y, LLETYA.z] },
      { path: ["Items", name], key: "prifddinas", name: "Prifddinas (landing area centre)", tile: [PRIFDDINAS.x, PRIFDDINAS.y, PRIFDDINAS.z] });
  }
}

/** Crystal (5), Eluned's after the hard Western Provinces Diary, then (4) to (1), then the empty seed. */
function chargeSteps({ ItemIdentifiers: Ids }) {
  const crystals = [Ids.TELEPORT_CRYSTAL_5_, Ids.TELEPORT_CRYSTAL_4_, Ids.TELEPORT_CRYSTAL_3_, Ids.TELEPORT_CRYSTAL_2_,
    Ids.TELEPORT_CRYSTAL_1_, Ids.CRYSTAL_TELEPORT_SEED];
  return new Map(crystals.slice(0, -1).map((id, index) => [id, crystals[index + 1]]));
}

module.exports = {
  name: "EternalTeleportCrystal",
  description: "Eternal and charged teleport crystals: Lletya and Prifddinas teleports, with Toggle swapping the left-click destination.",
  members: true,
  _test: { TOGGLE_ATTRIBUTE, TELEPORTED_EVENT, PRIFDDINAS_DEFAULT_MESSAGE, LLETYA, PRIFDDINAS, PRIFDDINAS_RADIUS, PRIFDDINAS_LOCKED, LLETYA_ARRIVAL, destinationFor },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(TOGGLE_ATTRIBUTE, false);
    nextCrystal = chargeSteps(core);
    for (const name of [ITEM_NAME, ...CHARGED_NAMES]) api.onItemAction(name, { Lletya: teleport, Prifddinas: teleport, Toggle: toggle });
    api.onPlayerLogin(login);
    pluginApi.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  },
};
