/**
 * Vorkath's Combat Achievements (plugins/achievements/combatachievements/) that her fight decides. A fight is
 * timed from her waking (the speed tasks); her specials' damage (acid pools, rapid fire, the
 * zombified spawn's explosion) and the player's prayer are watched through it; kills in a row
 * without leaving her area count for Extended Encounter and, with no special damage, Dodging the
 * Dragon; and an acid phase's hits on her count for The Walk. Her kill count goes by her NPC's
 * death; the melee, fists and zombified spawn tasks are fight rules (combatachievements/tasks/).
 * The same timing gives the "Fight duration" line after the kill count, against the player's best.
 */
const Shared = require("./Shared.Vorkath");

const SPEED = [["Vorkath Speed-Chaser", 75], ["Vorkath Speed-Runner", 54]];
// Ticks from her death animation to the NPC death that calls `killed` (the awake form).
const DEATH_TICKS = 6;
const EXTENDED_ENCOUNTER_KILLS = 10;
const DODGING_KILLS = 5;
const THE_WALK_HITS = 12;

/** player -> { fight, kills, cleanKills, walk } while they are in her area. */
const states = new WeakMap();
let api = null;
let core = null;

const tick = () => core.World.getProcessCycle();
const prayerOf = (player) => player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const complete = (player, task) => api.emitCustomEvent("combat-achievements:complete", { player, task });

function stateOf(player) {
  if (!states.has(player)) states.set(player, { fight: null, kills: 0, cleanKills: 0, walk: null });
  return states.get(player);
}

/** She wakes for this player: the fight starts. */
function woke(player) {
  stateOf(player).fight = { startTick: tick(), specialDamage: 0, prayer: prayerOf(player), prayerLost: false };
}

/**
 * One of her specials hit for `amount`, 0 if Block on Dinh's bulwark took it all: Dodging the Dragon forbids the damage.
 * `acid` for the acid phase's pools and rapid fire: The Walk forbids being hit by those, whatever it took.
 */
function specialDamage(player, amount, { acid = false } = {}) {
  const state = states.get(player);
  if (!state) return;
  if (state.fight) state.fight.specialDamage += amount;
  if (acid && state.walk) state.walk.spoiled = true;
}

/** An acid phase starts against this player. */
function acidStarted(player) {
  stateOf(player).walk = { hits: 0, spoiled: false };
}

function acidEnded(player) {
  const state = states.get(player);
  if (state) state.walk = null;
}

/** onPlayerDealtDamage: hits on her during the acid phase. */
function dealt({ player, target }) {
  const walk = states.get(player)?.walk;
  if (!walk || walk.spoiled || !Shared.isAwakeNpc(target)) return;
  walk.hits++;
  if (walk.hits >= THE_WALK_HITS) {
    walk.spoiled = true;
    complete(player, "The Walk");
  }
}

/** Each tick in her area: has a prayer point gone? */
function tickPlayer(player) {
  const fight = states.get(player)?.fight;
  if (!fight) return;
  const prayer = prayerOf(player);
  if (prayer < fight.prayer) fight.prayerLost = true;
  fight.prayer = prayer;
}

/** She died; `player` killed her. */
function killed(player) {
  const state = states.get(player);
  const fight = state?.fight;
  if (!fight) return;
  state.fight = null;
  const seconds = (tick() - fight.startTick) * 0.6;
  // Leagues' timed kills ("Defeat Vorkath on Ungael in 2:00 or less"). Live's "Fight duration" runs from her awake
  // form (WAKE_TICKS after the rise `woke` marks) to her death animation (DEATH_TICKS before `killed`): rsprox rec 1851.
  const ticks = Math.max(0, tick() - fight.startTick - Shared.WAKE_TICKS - DEATH_TICKS);
  api.emitCustomEvent("boss:timed", { player, boss: "Vorkath", ticks });
  tellDuration(player, ticks);
  for (const [task, limit] of SPEED) if (seconds < limit) complete(player, task);
  if (!fight.prayerLost) complete(player, "Faithless Encounter");
  state.kills++;
  state.cleanKills = fight.specialDamage === 0 ? state.cleanKills + 1 : 0;
  if (state.kills >= EXTENDED_ENCOUNTER_KILLS) complete(player, "Extended Encounter");
  if (state.cleanKills >= DODGING_KILLS) complete(player, "Dodging the Dragon");
}

/**
 * "Fight duration: <time>. Personal best: <time>" (or "(new personal best)") right after the kill
 * count line, as live shows it (three kills: 187, 155 and 224 ticks from her awake form to her
 * death animation read 1:52, 1:33 and 2:14). KillCountMessages tells the count first: plugins load
 * in path order.
 */
function tellDuration(player, ticks) {
  if (ticks <= 0) return;
  const best = Number(player.getAttribute(Shared.ATTR_BEST_TICKS)) || 0;
  const precise = Shared.preciseTiming(core, player);
  const time = Shared.formatTicks(ticks, precise);
  if (best <= 0 || ticks < best) {
    player.setAttribute(Shared.ATTR_BEST_TICKS, ticks);
    api.emitCustomEvent("boss:personal-best", { player, boss: "Vorkath", ticks });
    player.sendMessage(`Fight duration: <col=ff0000>${time}</col> (new personal best)`);
    return;
  }
  player.sendMessage(`Fight duration: <col=ff0000>${time}</col>. Personal best: ${Shared.formatTicks(best, precise)}`);
}

/** Leaving her area ends the run of kills. */
function left(player) {
  states.delete(player);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.onPlayerDealtDamage(dealt);
  pluginApi.persistAttribute(Shared.ATTR_BEST_TICKS, 0);
}

module.exports = { attach, woke, specialDamage, acidStarted, acidEnded, dealt, tick: tickPlayer, killed, left };
