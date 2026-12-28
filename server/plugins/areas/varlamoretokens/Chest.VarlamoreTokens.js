/**
 * The chests of Civitas illa Fortis that a nice key may open (Wiki, Chest (Civitas illa Fortis) and A nice key): one of
 * the twelve opens, uses up the key and gives an uncut red topaz; the others don't budge.
 *
 * Ours: the Wiki does not know what decides which chest it is. Here it is drawn for each player the first time they try a
 * key, stays the same until it is found, and is drawn again for the next key. The chest stands open for five ticks.
 */
const Common = require("./Common.VarlamoreTokens");
const LocRevert = require("../../objects/LocRevert");

const CHEST = "varlamore_nice_chest";
const CHEST_OPEN = "varlamore_nice_chest_open";
const OPEN_TICKS = 5;
const RIGHT_CHEST_ATTRIBUTE = "varlamore-tokens:nice-chest";
const STUCK = "You put your nice key into the lock and give it a wiggle, but it just won't quite budge.";
const FOUND = "You find something nice.";
const PLEASED = "Wow, this is really nice.";
/** Where the cache's map has them. */
const CHESTS = ["1623,3162,0", "1637,3110,0", "1665,3082,0", "1694,3121,0", "1740,3089,0", "1775,3072,0",
  "1629,3094,1", "1657,3142,1", "1743,3173,1", "1769,3099,1", "1716,3117,2", "1654,9572,0"];

function rightChest(player, random = Math.random) {
  const known = player.getAttribute(RIGHT_CHEST_ATTRIBUTE);
  if (CHESTS.includes(known)) return known;
  const drawn = CHESTS[Math.floor(random() * CHESTS.length)];
  player.setAttribute(RIGHT_CHEST_ATTRIBUTE, drawn);
  return drawn;
}

function openChest(object) {
  const { GameObject, ObjectManager, CacheDefinitions } = Common.core();
  const id = CacheDefinitions.getLocId(CHEST_OPEN);
  const open = new GameObject(id, object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea());
  ObjectManager.replaceInPlace(object, open);
  LocRevert.swapped(Common.core(), object, open, OPEN_TICKS);
}

/** Returns false for the other things named Chest. */
function useKey({ player, itemId, object }) {
  const { CacheDefinitions, ItemIdentifiers, Item, DialogueChainBuilder, PlayerDialogue, EndDialogue } = Common.core();
  if (object.getId() !== CacheDefinitions.getLocId(CHEST)) return false;
  const at = object.getLocation();
  if (`${at.getX()},${at.getY()},${at.getZ()}` !== rightChest(player)) {
    player.sendMessage(STUCK);
    return true;
  }
  const inventory = player.getInventory();
  if (!inventory.contains(itemId)) return true;
  inventory.deleteNumber(itemId, 1);
  inventory.add(new Item(ItemIdentifiers.UNCUT_RED_TOPAZ, 1), true);
  player.setAttribute(RIGHT_CHEST_ATTRIBUTE, "");
  openChest(object);
  player.sendMessage(FOUND);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, PLEASED)).add(new EndDialogue(1)));
  return true;
}

function attach(api) {
  api.persistAttribute(RIGHT_CHEST_ATTRIBUTE, "");
  api.onItemOnObject("A nice key", "Chest", useKey);
}

module.exports = { attach, CHESTS, RIGHT_CHEST_ATTRIBUTE };
