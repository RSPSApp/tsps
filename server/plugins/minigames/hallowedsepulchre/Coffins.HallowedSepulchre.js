/**
 * The coffins and the floor 5 Grand Hallowed Coffin. The opening is recorded (rsprox 1862, three
 * coffins): +2 the picklock, +5 the trap disarmed with the push and the Thieving XP, +6 the lid
 * pushed aside, +8 the loot with one "received a drop" line per item and the coffin's looted varbit.
 * Floor 5's two extra coffins, past its grapple pillars and its portal, open the same way with their
 * own looted varbits (local 1000598, rev 227).
 * The loot (Hallowed marks by floor, a low/mid/high tier, the strange old lockpick), the Thieving
 * requirements and the success chart are the Wiki's; the recorded loot is a Leagues world's.
 */
const Common = require("./Common.HallowedSepulchre");
const Obstacles = require("./Obstacles.HallowedSepulchre");

const TIERS = ["low", "mid", "high"];
const GRAND_AGILITY_REQUIREMENT = 92;

function successChance(player) {
  const { base, max, lockpick, strangeLockpick } = Common.data.thieving;
  const level = Math.min(max[0], Common.level(player, "THIEVING"));
  let chance = base[1] + ((level - base[0]) * (max[1] - base[1])) / (max[0] - base[0]);
  const inventory = player.getInventory();
  if (inventory.contains(Common.data.items.strangeLockpick)) chance += strangeLockpick;
  else if (inventory.contains(Common.data.items.lockpick)) chance += lockpick;
  return chance / 100;
}

/** "minigame:chance" for one of the coffins' rare finds: how many times as likely, never rarer than the Wiki's. */
function findMultiplier(player, kind) {
  const request = { player, minigame: "hallowed-sepulchre", kind, multiplier: 1 };
  Common.api.emitCustomEvent("minigame:chance", request);
  return Math.max(1, Number(request.multiplier) || 1);
}

function rollEntry(table) {
  const [id, min, max] = Common.randomOf(Common.data.loot[table]);
  return [id, Common.randomInt(min, max)];
}

/** The Wiki's coffin loot for `floor`: marks, one tier roll, and the lockpick by chance. */
function coffinLoot(floor, lockpickMultiplier = 1) {
  const { loot } = Common.data;
  const [min, max] = loot.marks[String(floor)];
  const drops = [[Common.data.items.mark, Common.randomInt(min, max)]];
  const tier = Common.weighted(loot.tiers[String(floor)].map((weight, index) => [TIERS[index], weight]));
  drops.push(rollEntry(tier));
  if (Math.random() < lockpickMultiplier / loot.lockpick[String(floor)]) drops.push([Common.data.items.strangeLockpick, 1]);
  return drops;
}

/** The loot's Hallowed marks after "minigame:points" (a league's tier passive multiplies them). */
function boostMarks(player, loot) {
  return loot.map(([id, amount]) => {
    if (id !== Common.data.items.mark) return [id, amount];
    const award = { player, minigame: "hallowed-sepulchre", points: amount };
    Common.api.emitCustomEvent("minigame:points", award);
    return [id, award.points];
  });
}

/** The Grand Hallowed Coffin (Wiki): 8-10 marks, the high table, the ring at 1/200. */
function grandLoot(ringMultiplier = 1) {
  const { grand } = Common.data.loot;
  const drops = [[Common.data.items.mark, Common.randomInt(...grand.marks)], rollEntry("high")];
  if (Math.random() < ringMultiplier / grand.ringChance) drops.push([grand.ring, 1]);
  return drops;
}

function give(player, drops) {
  const { CacheDefinitions, Item, ItemOnGroundManager } = Common.core;
  for (const [id, amount] of drops) {
    // Wiki (Rune pouch), 25 February 2026: coffin runes go into the pouch when it already holds them and has room.
    const pouch = { player, itemId: id, amount, stored: 0 };
    Common.api.emitCustomEvent("rune-pouch:gather", pouch);
    const rest = amount - pouch.stored;
    if (rest > 0) {
      const item = new Item(id, rest);
      if (player.getInventory().getAddableAmount(item) < rest) ItemOnGroundManager.registers(player, item);
      else player.getInventory().adds(id, rest);
    }
    Common.api.emitCustomEvent("collection-log:obtain", { player, itemId: id, amount });
    const name = CacheDefinitions.getItem(id)?.name ?? "item";
    const text = amount > 1 ? `${amount} x ${name}` : name;
    player.sendMessage(Common.message("drop", { name: player.getDisplayName(), item: text }));
  }
}

function open(event) {
  const found = Obstacles.runAt(event);
  if (!found) return false;
  const { run } = found;
  const { player } = run;
  const which = Common.data.coffins[String(event.objectId)];
  const grand = event.objectId === Common.data.finalChest;
  if (!which && !grand) return false;
  if (run.expired) {
    player.sendMessage(Common.message(grand ? "cantReach" : "coffinSealed"));
    return true;
  }
  const slot = grand ? "grand" : which;
  if (run.looted.has(slot)) {
    player.sendMessage(Common.message("coffinLooted"));
    return true;
  }
  const required = grand ? Common.data.requirements.grandThieving : Common.data.requirements.thieving;
  const thieving = Common.level(player, "THIEVING");
  // Wiki (Grand Hallowed Coffin): "Thieving 84, or Thieving 66 with Agility 92", all boostable.
  const agilityAlternative = grand && Common.level(player, "AGILITY") >= GRAND_AGILITY_REQUIREMENT
    && thieving >= Common.data.requirements.thieving;
  if (thieving < required && !agilityAlternative) {
    player.sendMessage(Common.message("skillLevel", { skill: "Thieving", level: required }));
    return true;
  }
  if (!run.act(8)) return true;
  player.getMovementQueue().reset();
  run.schedule(2, () => Common.animate(player, "picklock"));
  run.schedule(5, () => {
    const rolled = { player, success: Math.random() < successChance(player) };
    Common.api.emitCustomEvent("thieving:roll", rolled);
    if (!rolled.success) {
      player.performAnimation(new Common.core.Animation(-1));
      player.sendMessage(Common.message("coffinFail"));
      Common.core.CombatFactory.poisonEntity(player, Common.data.thieving.poison);
      return;
    }
    Common.spam(player, Common.message("coffinDisarm"));
    Common.animate(player, "pushLid");
    Common.xp(player, "THIEVING", Common.data.xp.coffinThieving);
    run.schedule(1, () => {
      Common.spam(player, Common.message("coffinLid"));
      Common.animate(player, "coffinOpen");
    });
    run.schedule(3, () => {
      if (run.looted.has(slot)) return;
      run.looted.add(slot);
      const drops = grand
        ? grandLoot(findMultiplier(player, "ring-of-endurance"))
        : coffinLoot(run.floorNumber, findMultiplier(player, "strange-lockpick"));
      give(player, boostMarks(player, drops));
      if (which) Common.varbit(player, which, 1);
      if (grand) Common.varbit(player, "hallowed_final_chest_looted", 1);
      const attribute = grand ? Common.data.attributes.grandChests : Common.data.attributes.chests;
      const count = (player.getAttribute(attribute) ?? 0) + 1;
      player.setAttribute(attribute, count);
      Common.varbit(player, grand ? "hallowed_final_chest_count" : "hallowed_normal_chest_count", count);
    });
  });
  return true;
}

/** The collection log's Hallowed Sepulchre page counts grand coffins opened (cache script 2735). */
function collectionLogCount(request) {
  if (!request?.player || request.category !== "Hallowed Sepulchre" || request.count != null) return;
  request.count = Math.max(0, Number(request.player.getAttribute(Common.data.attributes.grandChests)) || 0);
}

function attachCoffins(api) {
  api.onObjectClick([...Object.keys(Common.data.coffins).map(Number), Common.data.finalChest], 1, open);
  api.onCustomEvent("collection-log:category-count", collectionLogCount);
}

module.exports = { attachCoffins, coffinLoot, grandLoot, successChance, give, collectionLogCount };
