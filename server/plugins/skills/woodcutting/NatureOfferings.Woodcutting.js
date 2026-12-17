/**
 * Ritual mulch and nature offerings (https://oldschool.runescape.wiki/w/Nature_offerings):
 * a ritual mulch with any clean or grimy avantoe, kwuarm, snapdragon, cadantine, lantadyme,
 * dwarf weed or torstol makes 40 offerings (Farming 50, Woodcutting 68, 3 ticks, no XP).
 * A carried offering is consumed on a successful log; it then has a 60% chance of a second log,
 * +2% for each other chopper at the tree, capped at 80%. The second log gives no XP and needs
 * two free inventory slots; the offering is spent even when it fails.
 *
 * The creation is the Wiki's; no recording shows its animation or line, so it uses the Herblore
 * mixing animation and no invented chat line.
 */
const PendingCraft = require("../PendingCraft");

let core = null;
let api = null;
let ids = null;

const HERBS = [
  "Avantoe", "Grimy avantoe", "Kwuarm", "Grimy kwuarm", "Snapdragon", "Grimy snapdragon",
  "Cadantine", "Grimy cadantine", "Lantadyme", "Grimy lantadyme", "Dwarf weed", "Grimy dwarf weed",
  "Torstol", "Grimy torstol",
];
const CREATIONS_PER_ACTION = 40;
const CREATION_TICKS = 3;
const FARMING_LEVEL = 50;
const WOODCUTTING_LEVEL = 68;
const BASE_CHANCE = 0.6;
const PER_OTHER_CHOPPER = 0.02;
const MAX_CHANCE = 0.8;
const SKIP_TREES = new Set(["sulliuscep", "bruma root", "bruma roots"]);

function itemId(name) {
  if (!ids) ids = new Map();
  if (ids.has(name)) return ids.get(name);
  const count = core.CacheDefinitions.getCounts().items;
  for (let id = 0; id < count; id++) {
    const item = core.CacheDefinitions.getItem(id);
    if (!item || item.noteTemplate >= 0 || item.placeholderTemplate >= 0 || item.name !== name) continue;
    ids.set(name, id);
    return id;
  }
  ids.set(name, -1);
  return -1;
}


function animation() {
  const sequence = core.CacheDefinitions.getSeqId("human_herbing_vial");
  return sequence == null ? null : new core.Animation(sequence);
}

function create(event) {
  const mulch = core.ItemIdentifiers.RITUAL_MULCH;
  const pair = [event.usedItemId, event.usedWithItemId];
  if (!pair.includes(mulch)) return;
  const herb = pair.find((id) => id !== mulch && HERBS.some((name) => itemId(name) === id));
  if (herb === undefined) return;
  event.handled = true;
  const { player } = event;
  if (!core.WorldDefinition.isMembersWorld()) {
    player.sendMessage("You need to be on a members' world to make that.");
    return;
  }
  const skills = player.getSkillManager();
  if (skills.getCurrentLevel(core.Skill.FARMING) < FARMING_LEVEL) {
    player.sendMessage(`You need a Farming level of ${FARMING_LEVEL} to make that.`);
    return;
  }
  if (skills.getCurrentLevel(core.Skill.WOODCUTTING) < WOODCUTTING_LEVEL) {
    player.sendMessage(`You need a Woodcutting level of ${WOODCUTTING_LEVEL} to make that.`);
    return;
  }
  const inventory = player.getInventory();
  if (!inventory.contains(mulch) || !inventory.contains(herb)) return;
  if (!PendingCraft.start(api, player, CREATION_TICKS, () => {
    if (!player.isRegistered?.() || !inventory.contains(mulch) || !inventory.contains(herb)) return;
    inventory.deleteNumber(mulch, 1);
    inventory.deleteNumber(herb, 1);
    inventory.adds(core.ItemIdentifiers.NATURE_OFFERINGS, CREATIONS_PER_ACTION);
  })) return;
  const sequence = animation();
  if (sequence) player.performAnimation(sequence);
}

/** Takes one carried offering; true when one was available. */
function takeOffering(player) {
  const offering = core.ItemIdentifiers.NATURE_OFFERINGS;
  const inventory = player.getInventory();
  if (inventory.contains(offering)) {
    inventory.deleteNumber(offering, 1);
    return true;
  }
  const held = { player, itemId: offering, amount: 0 };
  api.emitCustomEvent("storage:amount", held);
  if (held.amount < 1) return false;
  const take = { player, itemId: offering, amount: 1, taken: 0 };
  api.emitCustomEvent("storage:take", take);
  return take.taken > 0;
}

/** After a normal log: spend one offering and maybe give a second log. `otherChoppers` excludes the player. */
function extraLog(player, treeName, logId, otherChoppers, freeSlots = player.getInventory().getFreeSlots()) {
  if (logId < 0 || SKIP_TREES.has(String(treeName).toLowerCase())) return false;
  if (!takeOffering(player)) return false;
  const chance = Math.min(MAX_CHANCE, BASE_CHANCE + PER_OTHER_CHOPPER * Math.max(0, otherChoppers));
  if (Math.random() >= chance) return false;
  // The main log has already been delivered; count the pack as it was before that log, so a
  // player with two free slots gets both the base and the extra log.
  if (freeSlots < 2) return false;
  const inventory = player.getInventory();
  inventory.add(new core.Item(logId, 1), true);
  return true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  for (const herb of HERBS) api.onItemOnItem("Ritual mulch", herb, create, { noted: false });
  api.onPlayerLogout(({ player }) => PendingCraft.clear(player));
}

module.exports = { attach, create, extraLog, takeOffering, CREATIONS_PER_ACTION, BASE_CHANCE, MAX_CHANCE };
