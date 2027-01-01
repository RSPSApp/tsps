/**
 * Slayer Master (https://oldschool.runescape.wiki/w/Slayer_Master_(Raging_Echoes_League)), Raging
 * Echoes' tier 5 relic:
 * - Every Slayer monster counts as on task (its Slayer XP, its superior, the slayer helmet's
 *   bonus and every "on task" check), without counting down the real task. A task requirement's
 *   door or shortcut (`slayer:task-waived`: Araxxor's tunnel, the Dagannoth Kings' Slayer
 *   entrance, the Wilderness bosses' lairs, a Slayer-task shortcut) is waived too.
 * - The Slayer reward shop's unlocks and extensions, cancelling and blocking, and its rune pouch,
 *   herb sack and looting bag cost no points (the unlocks still take a click: ours).
 * - The 100th kill of each Slayer monster gives 1,000 to 15,000 bonus Slayer XP by its Slayer
 *   requirement (ours: in a straight line from level 1 to 99), with the usual multipliers.
 * - A kill may drop a Brimstone key with Great Kourend unlocked and a Larran's key with the Wilderness unlocked, in
 *   any area (Wiki; Keys.Slayer.js rolls them, on "slayer:keys-anywhere").
 */
const Common = require("./Common.LeagueRelics");

const KILLS_ATTRIBUTE = "league:slayer-kills";

let api;
let core;
let effect;
let freeItems;

function active(player) {
  return Common.effectActive(player, effect);
}

function alwaysOnTask(request) {
  if (active(request.player)) request.onTask = true;
}

/** "slayer:task-waived" { player, waived }: a boss door or shortcut that asks for a Slayer task lets the player through. */
function taskWaived(request) {
  if (request?.player && active(request.player)) request.waived = true;
}

function rewardCost(request) {
  if (!active(request.player)) return;
  if (request.kind === "buy" ? freeItems.has(request.itemId) : effect.freeKinds.includes(request.kind)) request.cost = 0;
}

function bonusXp(level) {
  const [low, high] = effect.bonusXp;
  const share = (Math.max(1, Math.min(99, level)) - 1) / 98;
  return Math.round(low + (high - low) * share);
}

/** Counts each Slayer monster's kills; the 100th brings the bonus. */
function taskKill({ player, npc }) {
  if (!player || !npc || !active(player)) return;
  const definition = npc.getCurrentDefinition?.() ?? npc.getDefinition?.();
  const name = String(definition?.getName?.() ?? "");
  if (!name) return;
  const kills = { ...(player.getAttribute(KILLS_ATTRIBUTE) ?? {}) };
  kills[name] = (kills[name] ?? 0) + 1;
  player.setAttribute(KILLS_ATTRIBUTE, kills);
  if (kills[name] !== effect.bonusKill) return;
  const xp = bonusXp(definition?.getSlayerLevel?.() ?? 1);
  player.getSkillManager().addExperiences(core.Skill.SLAYER, xp);
  player.sendMessage(Common.message("slayerBonusXp", { xp: xp.toLocaleString("en-US") }));
}

const KONAR = 8;
const KRYSTILIA = 7;

function keysAnywhere(query) {
  if (!active(query.player)) return;
  const areas = { player: query.player };
  api.emitCustomEvent("league:areas", areas);
  const has = (id) => Array.isArray(areas.unlocked) && areas.unlocked.includes(id);
  if (has(effect.keyAreas.kourend)) query.masters.push(KONAR);
  if (has(effect.keyAreas.wilderness)) query.masters.push(KRYSTILIA);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.slayerMaster;
  freeItems = new Set(effect.freeItems.map((name) => core.ItemIdentifiers[name]));
  api.persistAttribute(KILLS_ATTRIBUTE, {});
  api.onCustomEvent("slayer:always-on-task", alwaysOnTask);
  api.onCustomEvent("slayer:task-waived", taskWaived);
  api.onCustomEvent("slayer:reward-cost", rewardCost);
  api.onCustomEvent("slayer:task-kill", taskKill);
  api.onCustomEvent("slayer:keys-anywhere", keysAnywhere);
};

module.exports.KILLS_ATTRIBUTE = KILLS_ATTRIBUTE;
