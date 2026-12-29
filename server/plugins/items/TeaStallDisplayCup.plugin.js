/**
 * The cup of tea standing on Varrock's tea stall is display only: taking it is refused by
 * the Tea Seller, and the cup stays (rsprox 3220, rev 232: opobj3 cup_of_tea (1978) at
 * 3271,3413,0, then a chat_left line from tea_seller (8687), "Hey! Put that back! Those
 * are for display only!", twice). Stealing from the stall itself is Stalls.Thieving's.
 * Scoped to the stall's own static cup at its tile: a cup of tea dropped anywhere else
 * is an ordinary take.
 */
const DISPLAY_CUP = 1978; // cup_of_tea
const TEA_SELLER = 8687; // tea_seller
const DISPLAY_TILE = [3271, 3413, 0];
const REFUSAL = "Hey! Put that back! Those are for display only!";

let core;

function refuseTake(event) {
  if (event.handled) return;
  const groundItem = event.groundItem;
  if (groundItem?.getItem?.()?.getId?.() !== DISPLAY_CUP) return;
  if (groundItem.isStaticSpawn?.() !== true) return;
  const at = groundItem.getPosition?.();
  if (!at || at.getX() !== DISPLAY_TILE[0] || at.getY() !== DISPLAY_TILE[1] || (at.getZ?.() ?? 0) !== DISPLAY_TILE[2]) return;
  event.handled = true;
  event.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.NpcDialogue(0, TEA_SELLER, REFUSAL)));
}

module.exports = {
  name: "TeaStallDisplayCup",
  description: "The tea stall's display cup can't be taken; the Tea Seller refuses it with her line.",
  register(api) {
    core = api.core;
    api.onGroundItemPickup(refuseTake);
  },
};
