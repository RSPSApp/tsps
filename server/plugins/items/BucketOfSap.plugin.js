/**
 * Bucket of sap (Wiki: Bucket of sap, Tree, Tree (Prifddinas)): a knife used on a sap tree with an
 * empty bucket in the inventory fills the bucket after 2 ticks. No quest stage is needed: the Wiki
 * lists sap as a supply brought to Icthlarin's Little Helper and The Eyes of Glouphrie.
 *
 * The sap trees (the Wiki's Creation list):
 *   Evergreen trees                       every loc named "Evergreen tree"
 *   Common trees, only the pointy ones    "A commonly found tree." (single canopy and pine); the
 *                                         double canopy "One of the most common trees..." gives none
 *   Tirannwn trees                        "A tree native to Tirannwn."
 *   Prifddinas trees, both variants       "A common tree." (36677, 36679)
 *   Young trees in the Ardougne Zoo       the pointy variant only (1280; 1277 is the round one)
 *     unicorn pen
 *   Snowy trees                           "It's thick with snow."
 *
 * Message: the Wiki transcript's "You cut the tree and allow some sap to drip into your bucket."
 * Sound: collect_sap (1159), per the Wiki's item page. No recording of the action exists, so:
 * Ours: no animation is played (none is listed), and the knife on a sap tree without a bucket falls
 * through to the default response.
 */
const MESSAGE = "You cut the tree and allow some sap to drip into your bucket.";
const COLLECT_SAP_SOUND = 1159; // collect_sap
const COLLECT_TICKS = 2;
const EVERGREEN = "Evergreen tree";

let core;
let BUCKET_ID, BUCKET_OF_SAP_ID, KNIFE_ID;
/** "Tree"-named locs that give sap (the Wiki's kinds above). */
let SAP_TREES;
const pending = new WeakSet();

function initialize(coreApi) {
  core = coreApi;
  const I = core.ItemIdentifiers;
  const O = core.ObjectIdentifiers;
  BUCKET_ID = I.BUCKET;
  BUCKET_OF_SAP_ID = I.BUCKET_OF_SAP;
  KNIFE_ID = I.KNIFE;
  SAP_TREES = new Set([
    // Common trees, pointy: "A commonly found tree."
    O.TREE_3, O.TREE_4, O.TREE_12, O.TREE_60, O.TREE_156, O.TREE_167, O.TREE_171,
    // Young tree, pointy (Ardougne Zoo unicorn pen)
    O.TREE_5,
    // Snowy trees: "It's thick with snow."
    O.TREE_9, O.TREE_10, O.TREE_11,
    // Tirannwn trees: "A tree native to Tirannwn."
    O.TREE_15, O.TREE_16, O.TREE_17, O.TREE_18,
    // Prifddinas trees: "A common tree."
    O.TREE_135, O.TREE_136,
  ]);
}

function isSapTree(objectId, name) {
  return name === EVERGREEN || SAP_TREES.has(objectId);
}

function slotOf(player, itemId) {
  const items = player.getInventory().getItems?.() ?? [];
  for (let slot = 0; slot < items.length; slot++) {
    if (items[slot]?.getId?.() === itemId) return slot;
  }
  return -1;
}

/** Fills the first empty bucket, where it lies in the inventory. */
function fillBucket(player) {
  pending.delete(player);
  if (player.isRegistered?.() === false) return;
  if (!player.getInventory().contains(KNIFE_ID)) return;
  const slot = slotOf(player, BUCKET_ID);
  if (slot < 0) return;
  const inventory = player.getInventory();
  inventory.set(slot, new core.Item(BUCKET_OF_SAP_ID, 1));
  inventory.refreshItems();
  player.getPacketSender().sendSound(COLLECT_SAP_SOUND, 1, 0);
  player.sendMessage(MESSAGE);
}

function knifeOnTree(event) {
  const { player, objectId } = event;
  if (event.itemId !== KNIFE_ID) return false;
  const name = event.definition?.getName?.() ?? core.ObjectDefinition.forPlayer(objectId, player)?.getName();
  if (!isSapTree(objectId, name)) return false;
  if (!player.getInventory().contains(BUCKET_ID)) return false;
  if (pending.has(player)) return true;
  pending.add(player);
  core.TaskManager.submit(new core.CountdownTask(player, COLLECT_TICKS, () => fillBucket(player)));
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
  },
};
