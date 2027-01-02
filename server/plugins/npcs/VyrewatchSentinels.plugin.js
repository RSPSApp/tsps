"use strict";

/**
 * Whom Darkmeyer's Vyrewatch Sentinels attack on sight (Wiki: Vyrewatch Sentinel, Vyre noble clothing, Garlic cocktail):
 * - until The Blood Moon Rises is done, anyone not wearing a vyre noble top, legs and shoes, and they never grow
 *   tolerant of such a player; a player in the full disguise is left alone;
 * - once it is done nobody, disguised or not, except a player who carries a garlic cocktail.
 *
 * Recorded: the full disguise is left alone (rsprox 231/3050, 231/3053), a piece taken off is answered on that tick
 * (237/1141 tick 320, a Leagues VI world), and a player out of it is attacked (231/411 tick 685), also after putting
 * it on in the fight (ticks 697-702). After the quest: the Wiki only.
 *
 * Only the sentinels of the open world: one in a private area follows its own scene. The disguise is the one
 * Darkmeyer's bank and shops ask for (Access.SinsOfTheFather.js): an unscented piece does not count.
 */
const NAME = "Vyrewatch Sentinel";
const VYRE_NOBLE = /^vyre noble (?!.*unscented)/i;
const FINAL_QUEST = "the_blood_moon_rises";

/** Sentinels already watched, should one be added twice (a respawn is a new NPC). */
const watched = new WeakSet();

let api;
let core;

function questDone(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function disguised(player) {
  const { Equipment, ItemDefinition } = core;
  return [Equipment.BODY_SLOT, Equipment.LEG_SLOT, Equipment.FEET_SLOT].every((slot) => {
    const id = player.getEquipment().get(slot)?.getId?.() ?? -1;
    return id >= 0 && VYRE_NOBLE.test(ItemDefinition.forId(id)?.getName?.() ?? "");
  });
}

function carriesCocktail(player) {
  const { GARLIC_COCKTAIL, GARLIC_COCKTAIL_2 } = core.ItemIdentifiers;
  return [GARLIC_COCKTAIL, GARLIC_COCKTAIL_2].some((id) => player.getInventory().contains(id));
}

function hunts(player) {
  return questDone(player, FINAL_QUEST) ? carriesCocktail(player) : !disguised(player);
}

const isSentinel = (npc) => npc?.getDefinition?.()?.getName?.() === NAME && !npc.getPrivateArea?.();

/** Its own answer, on top of the combat level every monster looks at. */
function watch({ npc }) {
  if (!isSentinel(npc) || watched.has(npc)) return;
  watched.add(npc);
  const base = npc.isAggressiveTo;
  npc.isAggressiveTo = (player) => (!isSentinel(npc) || hunts(player)) && base.call(npc, player);
}

/** Asked only once the player's ten minutes are up. */
function neverTolerant(event) {
  if (event.override === null && isSentinel(event.npc) && hunts(event.player)) event.override = true;
}

module.exports = {
  name: "VyrewatchSentinels",
  description: "Darkmeyer's Vyrewatch Sentinels leave players in vyre noble clothing alone, and everyone after The Blood Moon Rises unless they carry a garlic cocktail.",
  disguised,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.onCustomEvent("npc:added", watch);
    api.onNpcAggressionTolerance(neverTolerant);
  },
};