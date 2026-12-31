"use strict";

/**
 * The nine lost dogs that wander Gielinor after A Ruff Situation (Wiki: Samoyed (wandering), Husky (wandering),
 * Chihuahua (wandering), Dog Shelter): Rescue sends the dog to the Dog Shelter, and it is gone for that player.
 *
 * Each dog is spawned as its cache multinpc (`<breed>_wander_multi`), whose transform varbit (`dog_unlock_1`..`_9`,
 * varp 5734) shows the dog at 0 and hides it at 1, so a rescued dog disappears for the rescuer only.
 *
 * - Before the quest is complete: rsprox capture (local 1002282 tick 3026-3028) shows Rescue on the Samoyed answers
 *   with only the game message "@mes_hl_red@You have nowhere to send this lost dog..." and the dog stays.
 * - After: the breed's transcript (npc-dialogues.json "<Breed> (wandering)", untouched) plays, ending with
 *   "The <Breed> heads to the dog shelter."; that message sets the breed's unlock varbit. Ours: the varbit is set when
 *   the message shows (no capture of a successful rescue).
 *
 * The unlock bits are the varp 5734 bits Chase's adoption reads (quests/ruff/Puppies.Quests.js), so a rescue unlocks
 * that breed there. At the Dog Shelter each dog has a second multinpc on the same varbit, shown at 1: the rescuer finds
 * the dog there under its name (Leo, Victor, Loot...). Those are plain spawns (data/definitions/npc-spawns.json).
 */
const RESCUED_ATTRIBUTE = "wandering-dogs:rescued";
const QUEST_KEY = "a_ruff_situation";
const RESCUE_OPTION = "Rescue";
const NOWHERE_MESSAGE = "@mes_hl_red@You have nowhere to send this lost dog...</col>";
/** The spawned multinpcs, in cache order (their transform varbits are dog_unlock_1..9 out of order). */
const MULTI_GAMEVALS = [
  "chihuahua_wander_multi", "collie_wander_multi", "corgi_wander_multi", "greyhound_wander_multi",
  "samoyed_wander_multi", "shepard_wander_multi", "shiba_wander_multi", "husky_wander_multi", "yorkie_wander_multi",
];

/** The dogs' cache names, which their Rescue is hooked on. */
const BREEDS = [
  "Chihuahua", "Border Collie", "Corgi", "Greyhound", "Samoyed", "Bernese Mountain Dog", "Shiba", "Husky", "Yorkie",
];

let api = null;
/** visible dog npc id -> { multiId, varbit, bit, name }, read from the cache on first use. */
let dogs = null;

function dogTable() {
  if (!dogs) dogs = loadDogs();
  return dogs;
}

function loadDogs() {
  const { CacheDefinitions } = api.core;
  const found = new Map();
  for (const gameval of MULTI_GAMEVALS) {
    const multiId = CacheDefinitions.getNpcId(gameval);
    const type = multiId == null ? null : CacheDefinitions.getNpc(multiId);
    const visibleId = type?.transforms?.[0];
    const varbit = type?.transformVarbit;
    if (!Number.isInteger(visibleId) || visibleId < 0 || !Number.isInteger(varbit) || varbit < 0) {
      throw new Error(`WanderingDogs: ${gameval} is not a varbit multinpc in this cache`);
    }
    // The saved mask uses the varbit's own bit, so it equals varp 5734's dog bits and doesn't depend on this list's order.
    const bit = CacheDefinitions.getVarbit(varbit)?.startBit;
    if (!Number.isInteger(bit)) throw new Error(`WanderingDogs: ${gameval}'s varbit ${varbit} has no start bit`);
    found.set(visibleId, { multiId, varbit, bit, name: CacheDefinitions.getNpc(visibleId)?.name });
  }
  return found;
}

function rescuedMask(player) {
  const value = Number(player.getAttribute(RESCUED_ATTRIBUTE));
  return Number.isInteger(value) ? value : 0;
}

function isRescued(player, dog) {
  return (rescuedMask(player) & (1 << dog.bit)) !== 0;
}

function questComplete(player) {
  const request = { player, key: QUEST_KEY, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function sendNowhere(player) {
  const { CacheDefinitions, resolveChatHighlights } = api.core;
  const transparent = player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId("chatbox_transparency")) === 1;
  player.sendMessage(resolveChatHighlights(NOWHERE_MESSAGE, transparent));
}

function rescue({ player, npc, npcId }) {
  const dog = dogTable().get(npcId);
  if (!dog) return false;
  if (isRescued(player, dog)) return true;
  if (!questComplete(player)) {
    sendNowhere(player);
    return true;
  }
  const request = { player, npc, npcId, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return true;
}

/** "The <Breed> heads to the dog shelter.": the dog is rescued, and its multinpc hides for this player. */
function shelterMessage(event) {
  if (event?.kind !== "message" || !event.player) return;
  const dog = dogTable().get(event.npcId);
  if (!dog || isRescued(event.player, dog)) return;
  if (!/heads to the dog shelter/i.test(String(event.text ?? ""))) return;
  event.player.setAttribute(RESCUED_ATTRIBUTE, rescuedMask(event.player) | (1 << dog.bit));
  event.player.getPacketSender().sendVarbit(dog.varbit, 1);
}

function syncVarbits({ player }) {
  const mask = rescuedMask(player);
  if (!mask) return;
  for (const dog of dogTable().values()) if (mask & (1 << dog.bit)) player.getPacketSender().sendVarbit(dog.varbit, 1);
}

module.exports = {
  members: true,
  register(registry) {
    api = registry;
    api.persistAttribute(RESCUED_ATTRIBUTE, 0);
    api.onNpcsInteraction(BREEDS, { [RESCUE_OPTION]: rescue });
    api.onCustomEvent("npc-dialogue:action", shelterMessage);
    api.onPlayerLogin(syncVarbits);
  },
  _test: { RESCUED_ATTRIBUTE, NOWHERE_MESSAGE, BREEDS, dogTable },
};
