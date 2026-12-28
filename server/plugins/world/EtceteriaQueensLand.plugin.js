"use strict";

/**
 * Queen Sigrid's land on Etceteria, closed until Royal Trouble is complete.
 *
 * The farm: raking the weedy patch, watering the dry patch or composting the barren one brings Farmer Fromund's
 * "Hey! This is the Queen's farm. ..." (rsprox 227/910508 tick 1863, Leagues V, during Throne of Miscellania: the
 * rake, chathead 615, the player turned to him; the OSRS Wiki's transcript has all three, "before completing Royal
 * Trouble"). The forest: its teak and mahogany can only be cut after Royal Trouble (Wiki: Teak tree, Mahogany tree),
 * and Carpenter Kjallak's talk until then is "Hey! This is the Queen's forest. ..." (his Wiki transcript).
 *
 * Ours: Kjallak says his line when a tree is clicked, as Fromund does at his patches. No recording shows that click.
 *
 * Everything else on the island stays open. Before the quest the bush and spirit tree patches are planted in rsprox
 * 227/910369 and the bush is picked in 910508. No source closes the stalls or the evergreens.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Etceteria
 */

const Kingdom = require("./managingmiscellania/Common.ManagingMiscellania");

const FARMER = { name: "Farmer Fromund", line: "Hey! This is the Queen's farm. You'll need her approval to make use of it." };
const CARPENTER = { name: "Carpenter Kjallak", line: "Hey! This is the Queen's forest. You'll need her approval to make use of it." };
const KJALLAK_BEFORE = { page: "Carpenter Kjallak", variant: "standard-dialogue-before-royal-trouble" };
const CROSS = 615;

/** Teak and mahogany share their locs with other places, so the trees count only here. */
const ISLAND = { minX: 2560, maxX: 2623, minY: 3840, maxY: 3903 };
const TREES = new Set(["teaktree", "mahoganytree", "misc_dummy_teaktree"]);

/** Each patch by its cache name, and the items that work it (Wiki: Weedy patch, Dry patch, Barren patch). */
const PATCHES = [
  { loc: /^misc_weedingpatch_/, tool: /^Rake$/ },
  { loc: /^misc_wateringpatch_/, tool: /^(Watering can ?\([1-8]\)|Gricoller's can)$/ },
  { loc: /^misc_compostpatch_/, tool: /^(Compost|Supercompost)$/ },
];

let api;
let core;

const locName = (id) => core.CacheDefinitions.getLocNames().get(id) ?? "";

function refuse(player, who) {
  const { DialogueChainBuilder, NpcDialogue, NpcIdentifiers } = core;
  const npcId = who === FARMER ? NpcIdentifiers.FARMER_FROMUND : NpcIdentifiers.CARPENTER_KJALLAK;
  const npc = player.getLocalNpcs().find((entry) => entry.getId() === npcId);
  if (npc) player.setPositionToFace(npc.getLocation());
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, who.line, undefined, CROSS)));
}

/** False leaves the click to Managing Miscellania, which rakes the patch after the quest. */
function rakePatch(event) {
  if (!PATCHES[0].loc.test(locName(event.objectId)) || Kingdom.royalTrouble(event.player)) return false;
  event.handled = true;
  refuse(event.player, FARMER);
}

function useOnPatch(event) {
  const patch = PATCHES.find(({ loc }) => loc.test(locName(event.objectId)));
  if (!patch || !patch.tool.test(core.CacheDefinitions.getItem(event.itemId)?.name ?? "")) return;
  if (Kingdom.royalTrouble(event.player)) return;
  event.handled = true;
  refuse(event.player, FARMER);
}

function inForest(object) {
  const at = object.getLocation();
  return TREES.has(locName(object.getId())) && at.getX() >= ISLAND.minX && at.getX() <= ISLAND.maxX
    && at.getY() >= ISLAND.minY && at.getY() <= ISLAND.maxY;
}

/** "woodcutting:validate-tree": asked before an axe, a level or room is. */
function guardTree(request) {
  if (!request.allow || !request.object || !inForest(request.object) || Kingdom.royalTrouble(request.player)) return;
  request.allow = false;
  refuse(request.player, CARPENTER);
}

module.exports = {
  name: "EtceteriaQueensLand",
  description: "Etceteria's farm patches and its teak and mahogany trees stay closed until Royal Trouble is complete.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    Kingdom.bind(api);
    api.onObjectInteraction("Weedy patch", { Rake: rakePatch });
    api.onItemOnObject(useOnPatch, { noted: false });
    api.onCustomEvent("woodcutting:validate-tree", guardTree);
    api.onNpcDialogueVariant(({ player, npcId }) => (player && npcId === core.NpcIdentifiers.CARPENTER_KJALLAK
      && !Kingdom.royalTrouble(player) ? KJALLAK_BEFORE : null));
  },
};
