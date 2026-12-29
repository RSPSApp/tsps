/**
 * Places a follower goes into unseen (Wiki, Pet, "Hidden follower"): it is hidden with a red line, can't be called or
 * picked up, and is beside its owner again once they leave, by any way out. An area says so with
 * `hidesFollowers(player, petNpcId)` and `followerRefusal` (what dropping a pet there says, in a message box with
 * `followerRefusalBox`); ZONES are the places without an area of their own.
 *
 * Update of 16 September 2026: one-off pets no longer have to be banked for a minigame, cats and dogs still do. So an
 * entrance asks `refuses(api, player)`, which is true for those alone. Only the entrance asks: a player who is already
 * inside with a cat or dog (an old save) stays, and it is hidden like any other pet.
 */
const HIDDEN_LINE = "<col=ff0000>Your pet has been hidden as you enter this area.</col>";
const NOT_HERE = "You can't have that follower here.";

/** Shown under water (Wiki, Pet: updates of 16 and 23 September 2026). */
const SEA_PETS = new Set(["Kraken", "Chaos Elemental Jr.", "Soup", "Tiny Tempor", "Lil'viathan"]);

/** [minX, maxX, minY, maxY, z]. `instances`: also in a private area there, as the drift net cavern is. Fossil Island's line is the Coral Nurseries'; the Wiki gives it none of its own. */
const ZONES = [
  { name: "Coral Nurseries", box: [3264, 3327, 8832, 8895, 1], sea: true, refusal: NOT_HERE },
  { name: "Fossil Island underwater", box: [3712, 3839, 10240, 10367, 1], sea: true, instances: true, refusal: NOT_HERE },
  { name: "Sorceress's Garden", box: [2880, 2943, 5440, 5503, 0], refusal: "Your pet stays in your pack, frightened by something." },
  { name: "Trouble Brewing, red waiting room", box: [3803, 3812, 3010, 3019, 0] },
  { name: "Trouble Brewing, blue waiting room", box: [3813, 3822, 3010, 3019, 0] },
];

let api, services;
/** Followers this file hid, so one that something else hid is left alone. */
const hidden = new WeakSet();

const isSeaPet = (npcId) => SEA_PETS.has(api.core.CacheDefinitions.getNpc(npcId)?.name);

function zoneAt(player) {
  const at = player.getLocation(), x = at.getX(), y = at.getY(), instanced = Boolean(player.getPrivateArea());
  return ZONES.find(({ box, instances }) => (!instanced || instances) && x >= box[0] && x <= box[1] && y >= box[2] && y <= box[3] && at.getZ() === box[4]) ?? null;
}

/** Whether that pet is out of sight where the player is. */
function hides(player, npcId) {
  if (player.getArea()?.hidesFollowers?.(player, npcId) === true) return true;
  const zone = zoneAt(player);
  return zone !== null && !(zone.sea && isSeaPet(npcId));
}

/** Says why a pet can't be dropped here; false where there is nothing to say. */
function refuseDrop(player) {
  const area = player.getArea(), line = area?.followerRefusal ?? zoneAt(player)?.refusal;
  if (!line) return false;
  if (area?.followerRefusalBox) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, line)));
  } else player.sendMessage(line);
  return true;
}

function show(npc, player) {
  hidden.delete(npc);
  if (npc.getPrivateArea() === player.getPrivateArea()) npc.moveTo(services.chooseSpawnLocation(player));
  npc.setVisible(true);
}

/** "movement:pet-follow" { entity, following, held }: each tick, before a pet moves after its owner. */
function onFollow(event) {
  const { entity: npc, following: player } = event;
  if (player.getAttribute(services.currentAttribute) !== npc || !services.getPetByNpcId(npc.getId())) return;
  if (!hides(player, npc.getId())) {
    if (hidden.has(npc)) show(npc, player);
    return;
  }
  event.held = true;
  if (hidden.has(npc) || !npc.isVisible()) return;
  hidden.add(npc);
  npc.setVisible(false);
  player.sendMessage(HIDDEN_LINE);
}

/** Whether an entrance that takes no followers turns the player's away: a cat or dog, never a one-off pet. */
function refuses(pluginApi, player) {
  const request = { player, pet: null, oneOff: false };
  pluginApi.emitCustomEvent("pets:current", request);
  return Boolean(request.pet) && !request.oneOff;
}

const isCat = (pet) => services.catInfoOf(pet) !== null;

/** Whether the player's follower is a cat, for an entrance with a line of its own for them. */
function catFollows(player) {
  return isCat(services.getPetByNpcId(player.getAttribute(services.currentAttribute)?.getId()));
}

/** The pets the player carries as items. */
function carriedPets(pluginApi, player) {
  const request = { pets: [] };
  pluginApi.emitCustomEvent("pets:definitions", request);
  const held = new Set((player.getInventory().getValidItems?.() ?? []).map((item) => item.getId()));
  return request.pets.filter((pet) => held.has(pet.itemId));
}

/** Whether the player carries a pet as an item: the update of 16 September 2026 let in followers only. */
const carried = (pluginApi, player) => carriedPets(pluginApi, player).length > 0;

/** Whether the player carries a cat. */
const catCarried = (pluginApi, player) => carriedPets(pluginApi, player).some(isCat);

function attach(pluginApi, helpers) {
  api = pluginApi;
  services = helpers;
  api.onCustomEvent("movement:pet-follow", onFollow);
}

module.exports = { attach, hides, refuseDrop, refuses, catFollows, carried, catCarried, HIDDEN_LINE, ZONES };
