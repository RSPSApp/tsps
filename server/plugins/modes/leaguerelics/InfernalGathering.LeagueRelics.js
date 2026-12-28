/**
 * Infernal Gathering (https://oldschool.runescape.wiki/w/Infernal_Gathering), Trailblazer Reloaded's
 * tier 5 relic: the Trailblazer axe, pickaxe and harpoon (custom items 50003-50005 over the Echo
 * tools; the tools' rows are in Woodcutting's, Mining's and Fishing's tables, with no requirement).
 * Held, carried or wielded, the axe burns what it chops (the Firemaking XP at any level, no fire), the
 * pickaxe smelts what it mines (the Smithing XP at any level, no coal: iron comes as steel) and the
 * harpoon cooks what it catches (the Cooking XP at any level, and it fishes at any spot when wielded).
 * The axe and pickaxe work a tick quicker, the harpoon two. Toggle on any of the three switches all
 * three effects.
 *
 * With Endless Harvest the burnt logs are doubled (two sets burnt, XP for both), and the bars and
 * cooked fish the doubling banks are the processed items (Wiki). It hears `storage:gather` before
 * Endless Harvest does: a log is consumed, ore and fish swap to their product as Hotfoot's do. A
 * product with nowhere to go (a full inventory, no container or relic room for it) is not made: the
 * gather stays raw; what the inventory can't hold at delivery goes on the floor (ours, as Hotfoot's).
 */
const Common = require("./Common.LeagueRelics");

const OFF_ATTRIBUTE = "league:infernal-gathering-off";

let api;
let core;
let effect;
let smeltBars;
/** Gathers being processed: request -> the raw item it replaced and the amount made (delivered late if nobody stored it). */
const processing = new WeakMap();

function active(player) {
  return Common.effectActive(player, effect);
}

function holds(player, id) {
  return player.getInventory().contains(id) || player.getEquipment().contains(id);
}

/** Whether the league has the Toggle option (Wiki: the 2020 tools had none, the effect always on). */
function togglable(player) {
  return effect.toggleLeagues.includes(Common.effectLeague(player));
}

/** The effect needs its tool in hand (carried or wielded) and the toggle on (where there is one). */
function withTool(player, id) {
  return active(player) && !(togglable(player) && player.getAttribute(OFF_ATTRIBUTE)) && holds(player, id);
}

/** The ticks the tools are quicker by in the character's league (Reloaded's, not 2020's). */
function ticksFaster(player) {
  return effect.ticksFaster[Common.effectLeague(player)] ?? { woodcutting: 0, fishing: 0 };
}

/** Whether the harpoon is the tool doing the fishing: wielded, or the one the spot's tool matched (a carried one at a net spot isn't). */
function harpooning(player, tool) {
  return player.getEquipment().contains(effect.harpoon) || tool?.variants?.some((variant) => variant.ids.includes(effect.harpoon)) === true;
}

function toggle({ player }) {
  if (!togglable(player)) {
    player.sendMessage(Common.message("infernalNoToggle"));
    return;
  }
  const off = !player.getAttribute(OFF_ATTRIBUTE);
  player.setAttribute(OFF_ATTRIBUTE, off);
  player.sendMessage(Common.message("infernalToggle", { mode: off ? "leave what you gather as it is" : "burn, smelt and cook what you gather" }));
}

/** A tick quicker chops (the pickaxe's is Mining's table row), two quicker fishing rolls. */
function interval(request) {
  if (request.skill === core.Skill.WOODCUTTING && request.kind === "chop" && active(request.player) && holds(request.player, effect.axe)) {
    request.ticks -= ticksFaster(request.player).woodcutting;
  }
}

/**
 * 2020's pickaxe is a crystal pickaxe (Wiki), not Reloaded's always-2-tick one: where Mining picks the pickaxe, a league 2
 * holder gets Mining's own crystal row under the Trailblazer pickaxe's id and level, so every mining loop paces 3 (1 in 4 a tick less).
 */
function pickaxeRow(request) {
  if (request.pickaxe?.id !== effect.pickaxe || !active(request.player) || !effect.crystalMining.leagues.includes(Common.effectLeague(request.player))) return;
  const crystal = { itemId: core.ItemIdentifiers.CRYSTAL_PICKAXE, pickaxe: null };
  api.emitCustomEvent("mining:pickaxe", crystal);
  if (crystal.pickaxe) request.pickaxe = { ...crystal.pickaxe, id: effect.pickaxe, requiredLevel: 1, requiredAgility: undefined };
}

function fishingInterval(request) {
  if (active(request.player) && holds(request.player, effect.harpoon) && harpooning(request.player, request.tool)) request.ticks -= ticksFaster(request.player).fishing;
}

/** Wielded, the harpoon fishes at any spot (Wiki: "if equipped"; bait still needed). */
function tool(request) {
  if (request.variant || !active(request.player) || !request.player.getEquipment().contains(effect.harpoon)) return;
  request.variant = { ids: [effect.harpoon], level: 1, bonus: 135 };
}

/** The cooked fish or the bar with its skill and XP; null when the item has none. */
function processed(player, skill, itemId) {
  if (skill === core.Skill.FISHING) {
    const cooked = { rawId: itemId, cookedId: null, xp: null };
    api.emitCustomEvent("cooking:cooked", cooked);
    return cooked.cookedId ? { itemId: cooked.cookedId, skill: core.Skill.COOKING, xp: cooked.xp } : null;
  }
  // In Trailblazer (2020) tin ore becomes the bronze bar (Wiki), which the recipe lists copper first for.
  const ore = itemId === core.ItemIdentifiers.TIN_ORE && effect.tinBronzeLeagues.includes(Common.effectLeague(player)) ? core.ItemIdentifiers.COPPER_ORE : itemId;
  const bar = { oreId: ore, outputId: smeltBars.get(ore) ?? null, barId: null, xp: null };
  api.emitCustomEvent("smithing:bar-for-ore", bar);
  return bar.barId ? { itemId: bar.barId, skill: core.Skill.SMITHING, xp: bar.xp } : null;
}

function gather(request) {
  const { player, amount, skill } = request;
  if (request.stored >= amount) return;
  const left = amount - request.stored;
  if (skill === core.Skill.WOODCUTTING) {
    if (!withTool(player, effect.axe)) return;
    const fire = { logId: request.itemId, xp: null };
    api.emitCustomEvent("firemaking:log-xp", fire);
    if (!(fire.xp > 0)) return;
    // Endless Harvest's second set is burnt too, and pays its XP.
    const sets = Common.effectActive(player, Common.data.effects.endlessHarvest) ? Common.data.effects.endlessHarvest.multiplier : 1;
    player.getSkillManager().addExperiences(core.Skill.FIREMAKING, fire.xp * left * sets);
    // A burnt log is a lit log to the Burn tasks (Update:Revenant_Cave_Tweaks_and_Leagues_II_Fixes, 5 November 2020: tasks track the
    // Trailblazer axe, as the 2020 relic page says; Reloaded carries it over, ours), as Woodsman's are.
    api.emitCustomEvent("league:log-burnt", { player, itemId: request.itemId, amount: left * sets, tasks: true });
    request.stored = amount;
    request.consumed = true;
    return;
  }
  const id = skill === core.Skill.MINING ? effect.pickaxe : skill === core.Skill.FISHING ? effect.harpoon : null;
  if (id === null || !withTool(player, id) || (skill === core.Skill.FISHING && !harpooning(player, request.tool))) return;
  const result = processed(player, skill, request.itemId);
  if (!result || !Common.processedHasRoom(player, skill, result.itemId, left)) return;
  processing.set(request, { raw: request.itemId, made: left });
  request.itemId = result.itemId;
  request.product = { skill: result.skill, xp: result.xp };
  if (result.xp > 0) player.getSkillManager().addExperiences(result.skill, result.xp * left);
}

/** Burnt logs need no room; smelted and cooked items are the bank's to take as the product. */
function room(request) {
  const { player, skill } = request;
  if (request.room || skill !== core.Skill.WOODCUTTING || !withTool(player, effect.axe)) return;
  const fire = { logId: request.itemId, xp: null };
  api.emitCustomEvent("firemaking:log-xp", fire);
  if (fire.xp > 0) request.room = true;
}

/** What nobody stored goes to the inventory as the product, in the raw item's place (the floor for what it can't hold). */
function deliver(request) {
  const product = processing.get(request);
  if (!product) return;
  processing.delete(request);
  const left = request.amount - request.stored;
  if (left > 0) {
    Common.deliverProcessed(request.player, request.itemId, left);
    request.stored = request.amount;
  }
  // The cooked fish or bar counts as made for the tasks that name it (the 5 November 2020 update and the 2020 relic page; Reloaded
  // carries it over, ours; Raging Echoes' harpoon counts the same, rsprox 227/910440 and 227/910486): the
  // catch's own, and Endless Harvest's extras when it placed them. Raw storage before the swap never counts.
  const made = product.made + (request.bonusAmount ?? 0);
  if (made > 0) api.emitCustomEvent("items:made", { player: request.player, itemId: request.itemId, amount: made });
}

/** 2020's tools were destroyed on death (Wiki, Trailblazer pickaxe, Past appearances); the Leagues Tutor gives them back (the keep rule is Unlock's `keepRelicItem`). */
function destroyed(player, itemId) {
  return Common.destroyedOnDeath(Common.effectLeague(player), itemId);
}

function deathDrop(event) {
  if (!destroyed(event.player, event.item.getId())) return;
  event.suppressDefaultDrop = true;
  event.handled = true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.infernalGathering;
  const powerMiner = Common.data.effects.powerMiner.smeltBars;
  smeltBars = new Map(Object.entries(powerMiner).map(([ore, bar]) => [core.ItemIdentifiers[ore], core.ItemIdentifiers[bar]]));
  api.persistAttribute(OFF_ATTRIBUTE, false);
  for (const name of effect.toolNames) api.onItemAction(name, { Toggle: toggle });
  api.onCustomEvent("skills:action-interval", interval);
  api.onCustomEvent("fishing:interval", fishingInterval);
  api.onCustomEvent("mining:pickaxe-row", pickaxeRow);
  api.onCustomEvent("fishing:tool", tool);
  api.onCustomEvent("storage:gather", gather);
  api.onCustomEvent("storage:room", room);
  api.onPlayerDeathItemDrop(deathDrop);
};

/** The last `storage:gather` listener, after the banking relics and the containers. */
module.exports.late = function attachLate(pluginApi) {
  pluginApi.onCustomEvent("storage:gather", deliver);
};
