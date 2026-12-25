"use strict";

/**
 * A pick of the black mushrooms (loc 6311, one kind for The Golem's ruins and Land of the Goblins' cave): the mushroom, the
 * pick's animation and sound, and an item box. With a full pack it falls at the player's feet, with the same animation, sound
 * and box and no other message, for them alone and for 200 ticks; one lying there does not stop the next pick (rsprox.net 1694,
 * a normal world, revision 226.1, ticks 918-925).
 */
const PICK_SEQUENCE = "human_pickuptable"; // 832
const PICK_SOUND = 2581; // pick
const FLOOR_TICKS = 200;
const PICKED = "You pick a mushroom.";

function pickBlackMushroom(api, player) {
  const { Animation, CacheDefinitions, DialogueChainBuilder, Item, ItemIdentifiers, ItemStatementDialogue } = api.core;
  const itemId = ItemIdentifiers.BLACK_MUSHROOM; // 4620
  const inventory = player.getInventory();
  if (inventory.isFull?.() === true) {
    api.getItemOnGroundManager().registerLocation(player, new Item(itemId, 1), player.getLocation().clone(), player.getPrivateArea(),
      { goesGlobal: false, despawnDelay: FLOOR_TICKS });
  } else {
    inventory.adds(itemId, 1);
  }
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(PICK_SEQUENCE)));
  player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, PICKED)));
}

module.exports = { pickBlackMushroom };
