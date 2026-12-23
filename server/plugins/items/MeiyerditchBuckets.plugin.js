/**
 * The buckets standing about Meiyerditch, empty (9660) and with water (9659), are never taken
 * (docs/meiyerditch-buckets.md). They are not the ordinary buckets 1925 and 1929.
 */
const TAKE_REFUSAL = "You really do not want to go anywhere near that! It stinks!";
/** The Wiki's line: no recording of the spell. */
const TELEGRAB_REFUSAL = "I really don't want to waste runes grabbing this item";

let bucketIds;

const isBucket = (groundItem) => groundItem?.isStaticSpawn?.() === true && bucketIds.has(groundItem.getItem().getId());

/** The line comes on arrival, with no animation or sound (rsprox.net rec 395 tick 5322). */
function refuseTake(event) {
  if (event.handled || !isBucket(event.groundItem)) return;
  event.handled = true;
  event.player.sendMessage(TAKE_REFUSAL);
}

function refuseTelegrab(request) {
  if (request.allow === false || !isBucket(request.groundItem)) return;
  request.allow = false;
  request.player.sendMessage(TELEGRAB_REFUSAL);
}

module.exports = {
  name: "MeiyerditchBuckets",
  description: "The stinking buckets around Meiyerditch can't be taken by hand or with Telekinetic Grab.",
  members: true,
  register(api) {
    const { BUCKET_4, BUCKET_OF_WATER_4 } = api.core.ItemIdentifiers;
    bucketIds = new Set([BUCKET_4, BUCKET_OF_WATER_4]);
    api.onGroundItemPickup(refuseTake);
    api.onCustomEvent("magic:can-telekinetic-grab", refuseTelegrab);
  },
};
