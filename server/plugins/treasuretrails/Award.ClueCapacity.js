"use strict";

/**
 * A clue a reward roll won, through the shared clue services: `itemId` (a clue scroll) comes back as the tier's
 * scroll box once boxes are unlocked (`treasure-trails:clue-item`), or null, with the tier's warning, when the
 * player can hold no more of the tier (`treasure-trails:can-receive`). Live decides both as the reward is
 * rolled: "You have a sneaking suspicion that you would have received an elite scroll box." comes on the tick the
 * Chambers of Xeric end (rsprox 239/930011 t4032), and the Tombs of Amascut's chest holds the box itself
 * (inventory toa_chests, 234/03280). `missed` runs in place of the warning, for a source that gives it later.
 */
module.exports = function awardClue(api, player, tier, itemId, missed = () => api.emitCustomEvent("treasure-trails:missed-clue", { player, tier })) {
  const receive = { player, tier, allowed: null };
  api?.emitCustomEvent?.("treasure-trails:can-receive", receive);
  if (receive.allowed === false) {
    missed();
    return null;
  }
  const clue = { player, itemId, box: false };
  api?.emitCustomEvent?.("treasure-trails:clue-item", clue);
  return clue.itemId;
};
