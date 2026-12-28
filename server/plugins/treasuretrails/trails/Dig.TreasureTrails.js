"use strict";

// A clue step dug with a spade: the same human_dig and dig sound as the spade's own Dig, on the
// same tick. The clue hooks claim the click before the spade's handler runs, so they play it here.
// A pet that digs (the Bloodhound) asks the same hooks.
const HUMAN_DIG = 830;
const DIG_SOUND = 1470;

/** The Bloodhound's Dig, "in place of a spade" (Wiki): { player, pet: true, allow }; the clue hook that has a step here clears `allow`. */
const PET_DIG_EVENT = "treasure-trails:pet-dig";

/** Whether a click digs: a spade's Dig, carried when it asks `held`, or a pet's. */
function isDig(core, event, held = () => true) {
  if (event.allow === false) return false;
  if (event.pet) return true;
  const { SPADE, EASTFLOOR_SPADE } = core.ItemIdentifiers;
  return /\bdig\b/i.test(String(event.option)) && [SPADE, EASTFLOOR_SPADE].includes(event.itemId) && held(event.itemId);
}

/** Every hook that digs up a step answers both. */
function attachDig(api, dig) {
  api.onCanUseItem(dig);
  api.onCustomEvent(PET_DIG_EVENT, dig);
}

/** A pet's dig leaves the player still (they hold no spade); the dog's own dig is Pets.plugin's. The sound is ours. */
function playDig(core, { player, pet }) {
  if (!pet) player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_dig") ?? HUMAN_DIG));
  core.Sounds.sendSound(player, new core.Sound(DIG_SOUND, 1, 0, 0));
}

module.exports = { PET_DIG_EVENT, isDig, attachDig, playDig, HUMAN_DIG, DIG_SOUND };
