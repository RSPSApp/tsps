/**
 * Cutting raw fish into offcuts with a knife (Wiki: Fish offcuts, Fine fish offcuts):
 * - each fish gives one offcut and 2 Cooking XP at any level: plain offcuts, or fine ones from the higher-level fish;
 * - one fish every 3 ticks, going on with the same kind. Unlike leaping fish, using the knife again does not speed
 *   it up, so a use before the 3 ticks are over only waits for them;
 * - a raw haddock, yellowfin or marlin can also give a Herblore secondary, on its Wiki success chart (50 at level 1
 *   to 255 at 99), and a squid a squid beak. That item takes the fish's place, so with a full pack the offcuts drop
 *   (Wiki: Squid beak).
 * The fish are in cooking.json ("fishOffcuts"). The animation is inferred: players seen cutting raw fish make two
 * strokes in 1.8 seconds (videos QWWRnVCkE3Q, 22 May 2026, 1072 s, and _sWbT4kc-DU, 12 May 2026, 223 s), as
 * human_cut_food does in its 91 client cycles, while the cache's knife cut for barbarian fish has three. No line or
 * sound is known, so none is sent. Stopping works as for leaping fish.
 */
const { scheduledTicks } = require("../SkillActions");
const Common = require("./Common.Cooking");
const DATA = require("../data/cooking.json").fishOffcuts;

/** The game tick from which the player can cut their next raw fish. */
const NEXT_CUT_TICK_ATTRIBUTE = "cooking:raw-fish-next-cut-tick";
const CUT_ANIMATION = "human_cut_food";

let fishById = null;

/** Every raw fish that can be cut, by its item ({ fishId, offcutsId, extra }); none before Common's init. */
function fishTable() {
  if (!Common.core) return new Map();
  if (fishById) return fishById;
  const obj = (name) => Common.gameval("obj", name);
  fishById = new Map(DATA.kinds.flatMap(({ offcuts, fish }) => fish.map((name) => {
    const extra = DATA.extras[name];
    return [obj(name), { fishId: obj(name), offcutsId: obj(offcuts), extra: extra && { ...extra, itemId: obj(extra.item) } }];
  })));
  return fishById;
}

/** The plain knives and, since 11 March 2026 (Wiki: Fletching knife), the fletching knife. */
function knives() {
  return new Set([...Common.knives(), Common.core.ItemIdentifiers.FLETCHING_KNIFE]);
}

/** The raw fish this knife use is on, or null. */
function fishFor({ usedItemId, usedWithItemId }) {
  const fish = fishTable();
  if (knives().has(usedItemId)) return fish.get(usedWithItemId) ?? null;
  if (knives().has(usedWithItemId)) return fish.get(usedItemId) ?? null;
  return null;
}

/** The chance of a fish's extra item: a flat one in `oneIn`, or its success chart at this Cooking level. */
function extraChance(extra, level) {
  return extra.oneIn ? 1 / extra.oneIn : Common.successChance(extra.chart[0], extra.chart[1], level);
}

/** Turns `count` of a fish the player carries into offcuts and XP; one roll for the extra item pays for them all. */
function cutUp(player, fish, count) {
  const { Item, Skill } = Common.core;
  const inventory = player.getInventory();
  inventory.deleteNumber(fish.fishId, count);
  if (fish.extra && Math.random() < extraChance(fish.extra, Common.level(player))) {
    inventory.forceAdd(player, new Item(fish.extra.itemId, fish.extra.amount * count));
  }
  inventory.forceAdd(player, new Item(fish.offcutsId, count));
  const xp = DATA.xp * count;
  Common.addXp(player, xp);
  Common.api.emitCustomEvent("skills:produced", {
    player, skill: Skill.COOKING, itemId: fish.offcutsId, amount: count, xp, kind: "fish-offcuts",
  });
}

/** Cuts one fish; false once there is no such fish or no knife. */
function cutOne(player, fish) {
  const inventory = player.getInventory();
  if (!inventory.contains(fish.fishId) || ![...knives()].some((id) => inventory.contains(id))) return false;
  player.performAnimation(new Common.core.Animation(Common.gameval("seq", CUT_ANIMATION)));
  cutUp(player, fish, 1);
  return true;
}

function useKnife(event) {
  const fish = fishFor(event);
  if (!fish || !Common.core.WorldDefinition.isMembersWorld()) return;
  event.handled = true;
  const { player } = event;
  const { Skill, TaskManager, World } = Common.core;
  const cutNow = () => {
    if (!cutOne(player, fish)) return false;
    player.setAttribute(NEXT_CUT_TICK_ATTRIBUTE,
      World.getProcessCycle() + scheduledTicks(Common.api, player, Skill.COOKING, DATA.ticks));
    return true;
  };
  TaskManager.cancelTasks(player.getIndex());
  const wait = (player.getAttribute(NEXT_CUT_TICK_ATTRIBUTE) ?? 0) - World.getProcessCycle();
  if (wait > 0 || cutNow()) Common.repeat(player, DATA.ticks, cutNow, wait > 0 ? wait : undefined);
}

module.exports = Object.assign(function attachRawFish(api) {
  api.onItemOnItem(useKnife, { noted: false });
}, { fishTable, cutUp, _test: { fishTable, extraChance } });
