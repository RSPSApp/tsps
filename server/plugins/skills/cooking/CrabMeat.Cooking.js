/**
 * Cutting a trapped crab into raw meat with a knife (Wiki: Raw red crab meat, Raw blue crab meat, Raw rainbow crab meat):
 * - red at Cooking 21, blue at 48, rainbow at 77, boosts included, for 5, 8 and 12 XP;
 * - the knife use cuts at once and the rest follow every 3 ticks. Using the knife again cuts at once, one crab a tick at
 *   most, as with leaping fish.
 * The crabs are in cooking.json ("crabMeat"). No recording has a crab cut, so three things are ours: the animation (raw
 * fish's), the level message, and that a run goes through all three rainbow crabs, as crushing them does (rsprox.net 4100).
 */
const Common = require("./Common.Cooking");
const DATA = require("../data/cooking.json").crabMeat;

/** The game tick of the player's last cut, so repeated knife uses cut one crab per tick. */
const LAST_CUT_TICK_ATTRIBUTE = "cooking:crab-cut-tick";
const CUT_ANIMATION = "human_cut_food";

let crabsById = null;

/** Every trapped crab by its item ({ crabIds, meatId, level, xp }). */
function crabTable() {
  if (crabsById) return crabsById;
  crabsById = new Map(DATA.crabs.flatMap((row) => {
    const crabIds = row.crabs.map((name) => Common.gameval("obj", name));
    const crab = { ...row, crabIds, meatId: Common.gameval("obj", row.meat) };
    return crabIds.map((id) => [id, crab]);
  }));
  return crabsById;
}

/** The plain knives and the fletching knife, as for raw fish. */
function knives() {
  return new Set([...Common.knives(), Common.core.ItemIdentifiers.FLETCHING_KNIFE]);
}

function hasLevel(player, crab) {
  if (Common.level(player) >= crab.level) return true;
  const name = Common.core.ItemDefinition.forId(crab.crabIds[0]).getName().toLowerCase();
  Common.mesbox(player, `You need a Cooking level of ${crab.level} to cut ${Common.withArticle(name)}.`);
  return false;
}

/** Cuts one crab, `firstId` before the others of its kind; false once there is none, no knife, or the level is gone. */
function cutOne(player, crab, firstId) {
  const { Animation, Item, Skill, World } = Common.core;
  const inventory = player.getInventory();
  const crabId = [firstId, ...crab.crabIds].find((id) => inventory.contains(id));
  if (crabId === undefined || ![...knives()].some((id) => inventory.contains(id)) || !hasLevel(player, crab)) return false;
  player.setAttribute(LAST_CUT_TICK_ATTRIBUTE, World.getProcessCycle());
  player.performAnimation(new Animation(Common.gameval("seq", CUT_ANIMATION)));
  inventory.deleteNumber(crabId, 1);
  inventory.addItem(new Item(crab.meatId, 1));
  Common.addXp(player, crab.xp);
  Common.api.emitCustomEvent("skills:produced", {
    player, skill: Skill.COOKING, itemId: crab.meatId, amount: 1, xp: crab.xp, kind: "crab-meat",
  });
  return true;
}

function cut(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const crabId = knives().has(usedItemId) ? usedWithItemId : knives().has(usedWithItemId) ? usedItemId : null;
  const crab = crabTable().get(crabId);
  if (!crab || !Common.core.WorldDefinition.isMembersWorld()) return;
  event.handled = true;
  if (player.getAttribute(LAST_CUT_TICK_ATTRIBUTE) === Common.core.World.getProcessCycle()) return;
  Common.core.TaskManager.cancelTasks(player.getIndex());
  if (cutOne(player, crab, crabId)) Common.repeat(player, DATA.ticks, () => cutOne(player, crab, crabId));
}

module.exports = function attachCrabMeat(api) {
  api.onItemOnItem(cut, { noted: false });
};
