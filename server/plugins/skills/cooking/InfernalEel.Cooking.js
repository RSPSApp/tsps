/**
 * Breaking open a hardened infernal eel with a hammer (rsprox recording 543, ticks 1032-1149, 113 eels; Wiki:
 * Infernal eel):
 * - the eel gives TokKul, an onyx bolt tip or lava scale shards, with a spam line for each. No level, XP or sound;
 * - whichever eel is used, the first one carried breaks, on the click's own tick;
 * - every use breaks one, so two uses in a tick break two;
 * - left alone, the rest follow every 3 ticks (recording 1437, ticks 3889-3949).
 * A walk under way carries on (Wiki, 6 August 2020); a new click stops the rest, as for any food preparation.
 */
const Common = require("./Common.Cooking");
const Hammers = require("../../items/Hammers");

const EEL_NAME = "Infernal eel";
const AUTO_BREAK_TICKS = 3;

/** Out of 35 eels (Wiki), with the amounts each gives. */
const LOOT = [
  { weight: 29, item: "tzhaar_token", min: 14, max: 20, line: "some TokKul" },
  { weight: 4, item: "lava_shard", min: 1, max: 5, line: "some Lava scale shards" },
  { weight: 2, item: "xbows_bolt_tips_onyx", min: 1, max: 1, line: "an Onyx bolt tip" },
];
const TOTAL_WEIGHT = LOOT.reduce((sum, row) => sum + row.weight, 0);

/** Wiki: Eat's line. */
const EAT_LINE = "Removing the eel from the lava has caused it to harden. You don't want to test your teeth against one of these.";

const eelId = () => Common.gameval("obj", "infernal_eel");

/** The hammer in this pair when the other item is an infernal eel, or null. */
function hammerFor({ usedItemId, usedWithItemId }) {
  const eel = eelId();
  if (usedItemId !== eel && usedWithItemId !== eel) return null;
  const other = usedItemId === eel ? usedWithItemId : usedItemId;
  return Hammers.hammerIds(Common.core).includes(other) ? other : null;
}

function rollLoot(random = Math.random) {
  let roll = random() * TOTAL_WEIGHT;
  const row = LOOT.find(({ weight }) => (roll -= weight) < 0) ?? LOOT[0];
  return { ...row, amount: row.min + Math.floor(random() * (row.max - row.min + 1)) };
}

/** Breaks the first eel carried; false once there is no eel or no hammer. */
function breakOne(player, hammerId) {
  const { Animation, Item } = Common.core;
  const inventory = player.getInventory();
  if (!inventory.contains(eelId()) || !Hammers.holdsHammer(Common.core, player)) return false;
  const imcando = hammerId !== Common.core.ItemIdentifiers.HAMMER;
  player.performAnimation(new Animation(Common.gameval("seq", imcando ? "infernaleel_break_imcando" : "infernaleel_break")));
  inventory.deleteNumber(eelId(), 1);
  const loot = rollLoot();
  inventory.forceAdd(player, new Item(Common.gameval("obj", loot.item), loot.amount));
  Common.spam(player, `You break open the infernal eel and extract ${loot.line}.`);
  return true;
}

function useHammer(event) {
  const hammerId = hammerFor(event);
  if (hammerId === null || !Common.core.WorldDefinition.isMembersWorld()) return;
  event.handled = true;
  const { player } = event;
  Common.core.TaskManager.cancelTasks(player.getIndex());
  if (breakOne(player, hammerId)) Common.repeat(player, AUTO_BREAK_TICKS, () => breakOne(player, hammerId));
}

module.exports = Object.assign(function attachInfernalEel(api) {
  api.onItemOnItem(useHammer, { noted: false });
  api.onItemAction(EEL_NAME, { Eat: ({ player }) => player.sendMessage(EAT_LINE) });
}, { _test: { rollLoot, LOOT, TOTAL_WEIGHT } });
