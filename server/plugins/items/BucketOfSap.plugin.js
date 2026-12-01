/**
 * Bucket of sap (Wiki: Bucket of sap, Tree, Tree (Prifddinas)): a knife used on a sap tree with an
 * empty bucket in the inventory fills the bucket after 2 ticks. No quest stage is needed: the Wiki
 * lists sap as a supply brought to Icthlarin's Little Helper and The Eyes of Glouphrie.
 *
 * The sap trees (the Wiki's Creation list), whether or not the loc has a Chop option:
 *   Evergreen trees                       every loc named "Evergreen tree"
 *   Common trees, only the pointy ones    "A commonly found tree." (single canopy and pine); the
 *                                         double canopy "One of the most common trees..." gives none
 *   Tirannwn trees                        "A tree native to Tirannwn."
 *   Prifddinas trees, both variants       "A common tree." (36677, 36679)
 *   Young trees in the Ardougne Zoo       the pointy variant only (1280; 1277 is the round one)
 *     unicorn pen
 *   Snowy trees                           "It's thick with snow."
 *
 * As rsprox captures play it (local 1002310, knife on tree 1278 at the Grand Exchange, t192-t203):
 *   arrival + 1 tick (t199)  busy (12393) 1, seq human_collect_sap (2009, delay 15) and synth_sound
 *                            collect_sap (1159)
 *   arrival + 2 ticks (t200) the bucket becomes the sap in its slot, and an item box (objectbox 193,
 *                            the sap) with "You cut the tree and allow some sap to drip into your
 *                            bucket.", which is also the chat's mesbox line
 *   Continue (t203)          the box closes and busy goes back to 0
 * The Wiki's Bucket of sap page agrees: 2 ticks, sound collect_sap. Ours: busy also clears when the
 * box closes any other way, or when the bucket or knife is gone at the fill (not recorded).
 * Ours: a knife on a sap tree without a bucket falls through to the default response (not recorded).
 */
const MESSAGE = "You cut the tree and allow some sap to drip into your bucket.";
const COLLECT_SAP_SOUND = 1159; // collect_sap
const COLLECT_SAP_ANIMATION = 2009; // human_collect_sap
const COLLECT_SAP_ANIMATION_DELAY = 15; // client cycles (t199)
const BUSY_VARBIT = 12393; // busy
const ITEM_BOX_INTERFACE = 193; // objectbox
const EVERGREEN = "Evergreen tree";

const SAP_TREE_EXAMINES = new Set([
  "A commonly found tree.", // common trees, pointy (single canopy and pine)
  "It's thick with snow.", // snowy trees
  "A tree native to Tirannwn.", // Tirannwn trees
  "A common tree.", // Prifddinas trees, both variants
]);

let core;
let BUCKET_ID, BUCKET_OF_SAP_ID, KNIFE_ID;
/** The pointy young tree in the Ardougne Zoo unicorn pen, which shares its examine with the round one. */
let YOUNG_POINTY_TREE;
let examines = null;
const pending = new WeakSet();
/** Players whose cut set busy, until their item box closes. */
const busy = new WeakSet();

function initialize(coreApi) {
  core = coreApi;
  const I = core.ItemIdentifiers;
  BUCKET_ID = I.BUCKET;
  BUCKET_OF_SAP_ID = I.BUCKET_OF_SAP;
  KNIFE_ID = I.KNIFE;
  YOUNG_POINTY_TREE = core.ObjectIdentifiers.TREE_5;
}

/** Evergreens by name; "Tree" locs by the Wiki's examines, choppable or scenery alike. */
function isSapTree(objectId, name) {
  if (name === EVERGREEN) return true;
  if (objectId === YOUNG_POINTY_TREE) return true;
  examines ??= require("../../data/definitions/object-examines.json");
  return SAP_TREE_EXAMINES.has(examines[String(objectId)]);
}

function slotOf(player, itemId) {
  const items = player.getInventory().getItems?.() ?? [];
  for (let slot = 0; slot < items.length; slot++) {
    if (items[slot]?.getId?.() === itemId) return slot;
  }
  return -1;
}

/** Its own task key: a cancelTasks(player) elsewhere must not drop the callback and leave `pending` set. */
function after(player, fn) {
  core.TaskManager.submit(new core.CountdownTask({ player, unit: "bucket-of-sap" }, 1, () => fn(player)));
}

const canCut = (player) => player.isRegistered?.() !== false
  && player.getInventory().contains(KNIFE_ID) && slotOf(player, BUCKET_ID) >= 0;

function clearBusy(player) {
  if (!busy.delete(player)) return;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

/** The tick after arriving: busy, the cut's animation and sound (t199). */
function cut(player) {
  if (!canCut(player)) {
    pending.delete(player);
    return;
  }
  busy.add(player);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  player.performAnimation(new core.Animation(COLLECT_SAP_ANIMATION, COLLECT_SAP_ANIMATION_DELAY));
  player.getPacketSender().sendSound(COLLECT_SAP_SOUND, 1, 0);
  after(player, fillBucket);
}

/** The tick after the cut: the first empty bucket filled where it lies, and the item box (t200). */
function fillBucket(player) {
  pending.delete(player);
  if (!canCut(player)) {
    clearBusy(player);
    return;
  }
  const inventory = player.getInventory();
  inventory.set(slotOf(player, BUCKET_ID), new core.Item(BUCKET_OF_SAP_ID, 1));
  inventory.refreshItems();
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.ItemStatementDialogue(0, BUCKET_OF_SAP_ID, MESSAGE));
  chain.add(new core.EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

/** The item box closed, by Continue or any other route (t203): busy back to 0. */
function boxClosed({ player, interfaceId }) {
  if (interfaceId === ITEM_BOX_INTERFACE) clearBusy(player);
}

function knifeOnTree(event) {
  const { player, objectId } = event;
  if (event.itemId !== KNIFE_ID) return false;
  const name = event.definition?.getName?.() ?? core.ObjectDefinition.forPlayer(objectId, player)?.getName();
  if (!isSapTree(objectId, name)) return false;
  if (!player.getInventory().contains(BUCKET_ID)) return false;
  if (pending.has(player)) return true;
  pending.add(player);
  after(player, cut);
  return true;
}

module.exports = {
  name: "BucketOfSap",
  description: "A knife on an evergreen, pointy, snowy, Tirannwn or Prifddinas tree fills a held bucket with sap.",
  members: true,
  isSapTree,
  register(api) {
    api.onServerStartup(initialize.bind(null, api.core));
    api.onItemOnObject("Knife", "Tree", knifeOnTree);
    api.onItemOnObject("Knife", EVERGREEN, knifeOnTree);
    api.onCustomEvent("interface:closed", boxClosed);
  },
};
