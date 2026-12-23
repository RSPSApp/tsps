/**
 * Ahab's beer on the bar of the Rusty Anchor (Port Sarim) is never taken: a Take gets Ahab's complaint and the player's
 * apology (rsprox 233/00465 ticks 9766-9773), and Telekinetic Grab the plain refusal (tick 9845). The Wiki's
 * "no casting spells on my beer" line is not what the recording shows.
 */
const { startTranscript } = require("../quests/QuestRuntime");

const BEER = 6561;
const AHAB_NPC_ID = 1337; // sarim_pub_sitting_patron, the head the recording shows
const TILE = { x: 3049, y: 3257, z: 0 };
const TELEGRAB_REFUSAL = "I can't use Telekinetic Grab on this object.";

const isBeer = (groundItem) => {
  const at = groundItem?.getPosition?.();
  return groundItem?.isStaticSpawn?.() === true && groundItem.getItem().getId() === BEER && Boolean(at)
    && at.getX() === TILE.x && at.getY() === TILE.y && at.getZ() === TILE.z;
};

module.exports = {
  name: "AhabsBeer",
  description: "Ahab's beer in the Rusty Anchor can't be taken by hand or with Telekinetic Grab.",
  members: false,
  register(api) {
    api.onGroundItemPickup((event) => {
      if (event.handled || !isBeer(event.groundItem)) return;
      event.handled = true;
      startTranscript(api, event.player, AHAB_NPC_ID, "Ahab", "standard-dialogue-taking-ahab-s-beer");
    });
    api.onCustomEvent("magic:can-telekinetic-grab", (request) => {
      if (request.allow === false || !isBeer(request.groundItem)) return;
      request.allow = false;
      request.player.sendMessage(TELEGRAB_REFUSAL);
    });
  },
};
