/**
 * Hotfoot (https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Relics), Demonic Pacts' tier 2
 * relic. With the Searing boots (from the cache's relic struct) worn, caught fish come cooked and
 * mined ore comes smelted into its own bar, with the Cooking or Smithing XP (ours: the Wiki gives
 * none; anything with no recipe of its own stays as it is). Iron ore comes as a steel bar with a
 * steel bar's 17.5 XP (`oreBars`; 234/03285: 133 iron mined banked 133 steel bars, Smithing drops
 * of 262/263 at 15x, mithril ore gave mithril bars and coal stayed coal). Whether coal is used up
 * for the steel can't be seen there; we take none. Whatever the footwear,
 * Agility and Cooking never fail, a lap counts twice and pays 25% more experience, a mark of grace
 * on a rooftop course is a 33% chance a lap (`agility:mark-chance`, in place of the course's own
 * and its overlevel cut; the 3-minute mark cooldown still runs: ours), and a course mark picked up
 * finishes a lap of its course, paid as one, with 10,000 coins (`agility:mark-taken`), and so do the
 * Colossal Wyrm courses' termites scooped up (`agility:course-find-taken`, Wiki: "Picking up some
 * termites or a mark of grace"). Prifddinas's portal shards come tenfold and the Wyrm courses'
 * termites twofold (`agility:course-item`), and the Brimhaven Agility Arena's tickets and
 * vouchers twofold (`minigame:points`, after the tier passive's: the Wiki's 16 a pillar at 8x).
 *
 * The processing hears `storage:gather` twice: first (attached before the other gathering
 * relics) it swaps the request's item for the cooked fish or bar, so a relic that banks or
 * doubles the harvest (Endless Harvest) handles the processed item; last, it hands what nobody
 * stored to the inventory in place of the raw item. A processed item with nowhere to go (a full
 * inventory, no container or relic room for it) is not made: the gather stays raw.
 * Running in the boots pays Agility XP (Wiki, Searing boots): 10 + floor(Agility level x 2/3) for
 * every 10 ticks in which the player moved 2 tiles (a run step; a diagonal pair around an object
 * nets less and doesn't count), before the league's rates; the base level, and the count kept
 * across stops, are ours ("roughly every 10 ticks"). A tick task per owner, from login or the
 * unlock, watches the tile.
 */
const Common = require("./Common.LeagueRelics");

let api;
let core;
let effect;
/** Ores smelted into a bar other than their own (iron into steel): ore id -> bar id. */
let oreBars;

/** Gathers being processed, with the cooked output held before any storage/doubling listeners. */
const processing = new WeakMap();

function active(player) {
  return Common.effectActive(player, effect);
}

function wearsBoots(player) {
  return active(player) && player.getEquipment().contains(core.ItemIdentifiers[effect.tool]);
}

/** The cooked fish or the bar, with its skill and XP; null when the item has none. */
function processed(skill, itemId) {
  if (skill === core.Skill.FISHING) {
    const cooked = { rawId: itemId, cookedId: null, xp: null };
    api.emitCustomEvent("cooking:cooked", cooked);
    return cooked.cookedId ? { itemId: cooked.cookedId, skill: core.Skill.COOKING, xp: cooked.xp } : null;
  }
  if (skill === core.Skill.MINING) {
    const bar = { oreId: itemId, outputId: oreBars.get(itemId) ?? null, barId: null, xp: null };
    api.emitCustomEvent("smithing:bar-for-ore", bar);
    return bar.barId ? { itemId: bar.barId, skill: core.Skill.SMITHING, xp: bar.xp } : null;
  }
  return null;
}

function process(request) {
  const { player, amount } = request;
  if (request.stored >= amount || !wearsBoots(player)) return;
  const result = processed(request.skill, request.itemId);
  if (!result || !roomFor(player, request.skill, result.itemId, amount - request.stored)) return;
  const inventory = player.getInventory();
  const bank = player.getBank(core.Bank.getTabForItem(player, result.itemId));
  processing.set(request, { ...result, inventory, bank, stored: request.stored, bankBefore: bank.getAmount(result.itemId), before: inventory.getAmount(result.itemId) + bank.getAmount(result.itemId) });
  request.itemId = result.itemId;
  if (result.xp > 0) player.getSkillManager().addExperiences(result.skill, result.xp * (amount - request.stored));
}

/**
 * Whether `amount` of the processed item has somewhere to go: the inventory takes it all, or an open
 * container or banking relic answers `storage:room` for it. Otherwise the gather stays raw, and its
 * gatherer and containers handle it as they would without the boots (an open fish barrel takes raw
 * fish only: cooking a catch it had room for lost it to a full inventory; ours).
 */
function roomFor(player, skill, itemId, amount) {
  if (player.getInventory().getAddableAmount(new core.Item(itemId, amount)) >= amount) return true;
  const request = { player, itemId, skill, room: false };
  api.emitCustomEvent("storage:room", request);
  return request.room === true;
}

/**
 * What nobody stored goes to the inventory as the processed item, in the raw item's place; what the
 * inventory can't hold goes on the floor under the player rather than being lost (ours).
 */
function deliver(request) {
  const product = processing.get(request);
  if (!product) return;
  processing.delete(request);
  const stored = Math.max(0, request.stored - product.stored);
  const left = request.amount - request.stored;
  let dropped = 0;
  if (left > 0) {
    const accepted = Math.min(left, product.inventory.getAddableAmount(new core.Item(request.itemId, left)));
    if (accepted > 0) product.inventory.adds(request.itemId, accepted);
    dropped = left - accepted;
    if (dropped > 0) core.ItemOnGroundManager.registers(request.player, new core.Item(request.itemId, dropped));
    request.stored = request.amount;
  }
  // stored counts accepted base output (including a Knapsack), before our inventory add.
  // Endless Harvest either banks all remaining base + extras, or none: subtract that
  // bank delta from stored so its base is not counted twice; its extras still count.
  // Pre-conversion raw storage and rejected inventory adds never count.
  const banked = product.bank.getAmount(product.itemId) - product.bankBefore;
  const amount = product.inventory.getAmount(product.itemId) + product.bank.getAmount(product.itemId) - product.before
    + Math.max(0, stored - banked) + dropped;
  if (amount > 0) {
    api.emitCustomEvent("skills:produced", { player: request.player, skill: product.skill, itemId: product.itemId, amount, xp: product.xp, kind: "hotfoot" });
  }
}

function succeeds(request) {
  if (active(request.player)) request.success = true;
}

function neverBurns(request) {
  if (active(request.player)) request.burn = false;
}

function lapReward(request) {
  if (!active(request.player)) return;
  request.count = Math.max(request.count, effect.lapCount);
  request.xp *= effect.lapXpMultiplier;
}

function markChance(request) {
  if (active(request.player) && effect.markCourses.includes(request.course)) request.chance = effect.markChance;
}

function markTaken(request) {
  if (!active(request.player)) return;
  request.completesLap = true;
  request.items.push([core.ItemIdentifiers.COINS, effect.markLapCoins]);
}

/** Prifddinas's portal shards, tenfold. */
function courseItem(request) {
  const items = effect.courseItems[request.course];
  const name = items && Object.keys(items).find((key) => core.ItemIdentifiers[key] === request.itemId);
  if (name && active(request.player)) request.amount *= items[name];
}

/** The Brimhaven Agility Arena's tickets and vouchers, twofold. */
function minigamePoints(request) {
  const multiplier = effect.minigamePoints?.[request.minigame];
  if (multiplier && active(request.player)) request.points *= multiplier;
}

/**
 * Agility XP for running in a relic's boots (Wiki, Searing boots; Corner Cutter's Sage's greaves
 * too): a tick counts when the player moved `step` squares in it, and every `ticks`th one pays
 * `xp(level)`. Returns { watch(player), tick(player) }; `watch` starts one tick task per owner.
 */
function runWatch(rules) {
  const { owns, wears, xp } = rules;
  /** Owners whose run is being watched: their last tile and the run ticks counted. */
  const runners = new WeakMap();

  function tick(player) {
    const watch = runners.get(player);
    const here = player.getLocation();
    const moved = watch.last && watch.last.getZ() === here.getZ()
      && Math.max(Math.abs(here.getX() - watch.last.getX()), Math.abs(here.getY() - watch.last.getY())) === rules.step;
    watch.last = here.clone();
    if (!moved || !wears(player)) return;
    if (++watch.ticks < rules.ticks) return;
    watch.ticks = 0;
    player.getSkillManager().addExperiences(core.Skill.AGILITY, xp(player, player.getSkillManager().getMaxLevel(core.Skill.AGILITY)));
  }

  function watch(player) {
    if (runners.has(player) || !owns(player)) return;
    runners.set(player, { last: null, ticks: 0 });
    const next = () => core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
      if (!player.isRegistered?.() || !owns(player)) {
        runners.delete(player);
        return;
      }
      tick(player);
      next();
    }));
    next();
  }

  return { watch, tick, runners };
}

const runs = runWatch({
  owns: (player) => active(player),
  wears: (player) => wearsBoots(player),
  get ticks() { return effect.runXpTicks; },
  get step() { return effect.runStepTiles; },
  xp: (player, level) => effect.runXpBase + Math.floor((level * effect.runXpLevelFraction[0]) / effect.runXpLevelFraction[1]),
});

function watchRuns(player) {
  runs.watch(player);
}

function runTick(player) {
  runs.tick(player);
}

function watchFromEvent({ player }) {
  watchRuns(player);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.hotfoot;
  oreBars = new Map(Object.entries(effect.oreBars).map(([ore, bar]) => [core.ItemIdentifiers[ore], core.ItemIdentifiers[bar]]));
  api.onCustomEvent("storage:gather", process);
  api.onCustomEvent("agility:roll", succeeds);
  api.onCustomEvent("cooking:burn", neverBurns);
  api.onCustomEvent("agility:lap-reward", lapReward);
  api.onCustomEvent("agility:mark-chance", markChance);
  api.onCustomEvent("agility:mark-taken", markTaken);
  api.onCustomEvent("agility:course-item", courseItem);
  api.onCustomEvent("minigame:points", minigamePoints);
  api.onCustomEvent("league:login", watchFromEvent);
  api.onCustomEvent("league:relic-unlocked", watchFromEvent);
};

/**
 * What a gather of `itemId` by `skill` will arrive as: the cooked fish or bar while the boots are
 * worn, otherwise null. No side effects: a container answering `storage:room` asks it, so its room
 * is judged on the item it will actually be handed (Knapsack.StorageItems).
 */
module.exports.product = (player, skill, itemId) => (wearsBoots(player) ? processed(skill, itemId)?.itemId ?? null : null);
module.exports.runTick = runTick;
module.exports.watchRuns = watchRuns;
module.exports.runWatch = runWatch;
module.exports.runners = runs.runners;

/** The last `storage:gather` listener: attached after every other gathering relic. */
module.exports.late = function attachLate(pluginApi) {
  pluginApi.onCustomEvent("storage:gather", deliver);
};
