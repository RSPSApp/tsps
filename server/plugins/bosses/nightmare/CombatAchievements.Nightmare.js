/**
 * Combat Achievements of The Nightmare and Phosani's Nightmare (plugins/achievements/combatachievements/). Kills are
 * announced as they happen (Fight.Nightmare); the counts at login and the best times when asked are answered here,
 * and the fight's own tasks are judged here. Phosani's are watched for her one dreamer; The Nightmare's for the whole
 * team, so anyone's mistake loses the task for everyone ("without any player ...", cache).
 *
 * - The speed tasks use the time the kill message prints, first form to death animation. "(Solo)" and "(5-Scale)" are
 *   the team she woke to, one and exactly five: a team of four killed her in 2:22 without a 5-Scale task (rsprox 1875
 *   tick 19669), one of five in 2:37 got all three (555 tick 686).
 * - Perfect Nightmare, and Perfect Phosani's: her own attacks count off prayer, whatever they hit for
 *   (Attacks.judgePrayer). Husks' don't (553 ticks 1776-1778 and 2382: two husks hit a player who had one protection on,
 *   and the kill was perfect). Neither do a parasite's own shots in Perfect Nightmare, which no recording shows. Her
 *   spores fail both when they infect, not at the first slowed attack as the tasks word it (554 tick 16507).
 * - A Long Trip: from the tick she wakes, a point lost before that is free (553 ticks 81-85). A thrall's cost doesn't
 *   count (Wiki, A Long Trip).
 * - Terrible Parent: what the parasites put back on her shield, not what is thrown at a full one.
 * - Explosion! completes as the husks die, in the middle of the fight (1875 tick 14640). Phosani's husks don't count
 *   (Wiki, Explosion!).
 * - Can't Wake Up: five kills in one dream; leaving it any way, death and logout among them, ends the dream.
 *
 * Both team tasks and Perfect Phosani's Nightmare say who lost them, once a fight ("You have failed <task>: <reason>",
 * 552-555 and 1156). The team's lines name the player, Phosani's say "You". No recording has the line for her flowers,
 * her surge or an uncured parasite, so those reasons are ours, and "got infected." is only recorded for Phosani's. Crush
 * Hour, I Would Simply React and Dreamland Express say why they were lost, once a fight too (553, 554 and 1156). None has a
 * line for the other tasks, so none is sent.
 */
const Common = require("./Common.Nightmare");

const MONSTERS = {
  "The Nightmare": [Common.KILLS_ATTRIBUTE, Common.BEST_ATTRIBUTE],
  "Phosani's Nightmare": [Common.PHOSANI_KILLS_ATTRIBUTE, Common.PHOSANI_BEST_ATTRIBUTE],
};
const fights = new WeakMap();

/** The Nightmare's tasks by time, in ticks: under 23, 19 and 16 minutes alone; 5:00, 4:00 and 3:30 with five. */
const SOLO_SPEED = [["Nightmare (Solo) Speed-Trialist", 2300], ["Nightmare (Solo) Speed-Chaser", 1900], ["Nightmare (Solo) Speed-Runner", 1600]];
const FIVE_SPEED = [["Nightmare (5-Scale) Speed-Trialist", 500], ["Nightmare (5-Scale) Speed-Chaser", 400], ["Nightmare (5-Scale) Speed-Runner", 350]];
/** Phosani's: under 7:30 and 6:00. */
const PHOSANI_SPEED = [["Phosani's Speedchaser", 750], ["Phosani's Speedrunner", 600]];
const PERFECT = "Perfect Nightmare";
const PERFECT_PHOSANI = "Perfect Phosani's Nightmare";
const LONG_TRIP = "A Long Trip";
const PARASITE_HEALING = 100;
const DREAM_KILLS = 5;

/** The Nightmare's team this fight: the tasks someone has lost, what parasites healed, and who killed a husk when. */
const teams = new WeakMap();
/** Phosani's kills in one dream, by its fight (one object from the first entry until the dreamer leaves). */
const dreamKills = new WeakMap();
/** The cycle a player last raised a thrall in, whose prayer cost is about to be taken. */
const thralls = new WeakMap();

const complete = (player, task) => Common.api.emitCustomEvent("combat-achievements:complete", { player, task });

function teamOf(fight) {
  if (!teams.has(fight)) teams.set(fight, { failed: new Set(), parasiteHealing: 0, huskKills: new Map() });
  return teams.get(fight);
}

/** She is awake and not yet dying. */
const awake = (fight) => Boolean(fight) && fight.state === "fighting" && fight.stage !== "dead";
/** The Nightmare is: what happens in between is what her team's tasks judge. */
const underway = (fight) => awake(fight) && !fight.phosani;

/** `player` loses `task` for the team: once a fight, told to everyone in the dream, `delay` ticks from now if given. */
function failTeam(fight, task, player, what, delay = 0) {
  if (!underway(fight)) return;
  const { failed } = teamOf(fight);
  if (failed.has(task)) return;
  failed.add(task);
  const reason = `${player.getDisplayName()} ${what}`;
  const tell = () => {
    for (const dreamer of fight.players()) Common.api.emitCustomEvent("combat-achievements:failed", { player: dreamer, task, reason });
  };
  if (delay > 0) Common.later(delay, tell);
  else tell();
}

/**
 * Something the perfect tasks forbid happened to `player`: `what` follows their name in the team's failure line, and
 * "You" in Phosani's. A player who
 * is dying lies in the dream until they wake by the Pool, and takes no more damage there.
 */
function imperfect(fight, player, what) {
  if (!awake(fight) || player.getHitpoints() <= 0) return;
  if (!fight.phosani) {
    failTeam(fight, PERFECT, player, what);
    return;
  }
  const state = stateOf(fight, player);
  if (state.imperfect) return;
  state.imperfect = true;
  Common.api.emitCustomEvent("combat-achievements:failed", { player, task: PERFECT_PHOSANI, reason: `You ${what}` });
}

/** Her own attack went at a player whose prayer does not stop its style. */
const hitOffPrayer = (fight, player, style) => imperfect(fight, player, `got hit by a ${style} attack off prayer.`);

/** Her spores infected a player. */
const infected = (fight, player) => imperfect(fight, player, "got infected.");

/** What a parasite put back on The Nightmare's shield. */
function parasiteHealed(fight, amount) {
  if (underway(fight)) teamOf(fight).parasiteHealing += amount;
}

/** "magic:thrall-summoned", just before the spell takes its prayer points. */
function thrallSummoned({ player }) {
  thralls.set(player, Common.core.World.getProcessCycle());
}

/**
 * "skills:current-level-changed": any prayer point lost while The Nightmare is fought, but for a thrall's, and for the
 * boosted ones a death takes with it as it ends.
 */
function prayerLost({ player, skill, previous, current }) {
  if (skill !== Common.core.Skill.PRAYER || current >= previous || player.isDyingReturn()) return;
  const fight = require("./Dream.Nightmare").dreamOf(player)?.fight;
  if (!underway(fight)) return;
  if (thralls.get(player) === Common.core.World.getProcessCycle()) {
    thralls.delete(player);
    return;
  }
  // The line comes the tick after the point goes (all eight in rsprox 552 and 553, e.g. 552 ticks 20530-20531).
  failTeam(fight, LONG_TRIP, player, "was the first to lose a prayer point.", 1);
}

/** "combat:damage-applied", for Explosion!: a player's second husk dies on the tick of their first. */
function huskHurt({ target, hit }) {
  if (!target.__nightmareHusk || target.getHitpoints() > 0) return;
  const fight = target.__nightmareFight;
  const player = hit.getSource() ?? target.getCombat().getLastDamager();
  if (!underway(fight) || !player?.isPlayer()) return;
  const { huskKills } = teamOf(fight);
  const now = Common.core.World.getProcessCycle();
  if (huskKills.get(player) === now) complete(player, "Explosion!");
  huskKills.set(player, now);
}

function stateOf(fight, player) {
  let states = fights.get(fight);
  if (!states) {
    states = new Map();
    fights.set(fight, states);
  }
  if (!states.has(player)) {
    states.set(player, { prayerDisabled: false, desperateWalkerReached: false, walkerReached: false, crushHourFailed: false,
      forbiddenDamage: false, imperfect: false });
  }
  return states.get(player);
}

function damageTaken(fight, player, amount) {
  if (fight?.phosani && amount > 0 && player?.isPlayer?.()) stateOf(fight, player).forbiddenDamage = true;
}

/** Phosani's dreamer loses `task`, `lost` in their state: once a fight, told `delay` ticks from now if a reason is given. */
function failPhosani(fight, player, lost, task, reason, delay = 0) {
  const state = stateOf(fight, player);
  if (state[lost]) return;
  state[lost] = true;
  if (!reason) return;
  const tell = () => Common.api.emitCustomEvent("combat-achievements:failed", { player, task, reason });
  if (delay > 0) Common.later(delay, tell);
  else tell();
}

/** Told a tick after her attack's animation, which switches the prayer off (553 tick 3132, 1156 tick 29251). */
function prayerDisabled(fight, player) {
  if (fight?.phosani) failPhosani(fight, player, "prayerDisabled", "I Would Simply React", "Phosani's Nightmare disabled your prayer.", 1);
}

/**
 * Dreamland Express is lost, and told of, two ticks after she takes one in, as the petals fall (1156 tick 29583). Dying before then she
 * drops none and it isn't (Wiki, Dreamland Express; 553 has one taken in at tick 3325, her death at 3326 and no line).
 */
function sleepwalkerReached(fight, desperate) {
  if (!fight?.phosani) return;
  for (const player of fight.players()) stateOf(fight, player).walkerReached = true;
  if (!desperate) return;
  fight.at(2, () => {
    if (fight.stage !== "desperate") return;
    for (const player of fight.players()) failPhosani(fight, player, "desperateWalkerReached", "Dreamland Express", "A sleepwalker reached Phosani's Nightmare during her desperation phase.");
  });
}

/**
 * Told on the tick of the hit that left `minion` alive (553 tick 2812, 554 ticks 15017 and 15706, 1156 tick 28825). Lost to one
 * still alive as she dies, nothing is said: none recorded.
 */
function crushHourFailed(fight, minion = null) {
  if (!fight?.phosani) return;
  const reason = minion && `You didn't kill a ${minion} in one hit.`;
  for (const player of fight.players()) failPhosani(fight, player, "crushHourFailed", "Crush Hour", reason);
}

/** Sleep Tight, which live hands out ahead of the kill count's own tasks (rsprox 1148 tick 4426, 1757 tick 4872). */
function soloKill(fight, player) {
  if (!fight.phosani && fight.teamSize === 1) complete(player, "Sleep Tight");
}

/** The kill's tasks for one of its players; `ticks` is the fight's length as their kill message has it. */
function judge(fight, player, ticks) {
  const timed = (tasks) => {
    for (const [task, limit] of tasks) if (ticks < limit) complete(player, task);
  };
  if (!fight.phosani) {
    const { failed, parasiteHealing } = teamOf(fight);
    if (!failed.has(PERFECT)) complete(player, PERFECT);
    if (!failed.has(LONG_TRIP)) complete(player, LONG_TRIP);
    if (fight.teamSize === 1) {
      if (parasiteHealing <= PARASITE_HEALING) complete(player, "Terrible Parent");
      timed(SOLO_SPEED);
    }
    if (fight.teamSize === 5) timed(FIVE_SPEED);
    return;
  }
  const state = stateOf(fight, player);
  if (!state.prayerDisabled) complete(player, "I Would Simply React");
  if (!state.desperateWalkerReached) complete(player, "Dreamland Express");
  if (!state.crushHourFailed) complete(player, "Crush Hour");
  if (!state.forbiddenDamage && !state.walkerReached && !state.imperfect) complete(player, PERFECT_PHOSANI);
  timed(PHOSANI_SPEED);
  const kills = (dreamKills.get(fight) ?? 0) + 1;
  dreamKills.set(fight, kills);
  if (kills >= DREAM_KILLS) complete(player, "Can't Wake Up");
}

/** The next fight in the same dream starts clean; the dream's own kills carry on. */
function reset(fight) {
  fights.set(fight, new Map());
  teams.delete(fight);
}

function answerKillCount({ player, counts }) {
  for (const [monster, [kills]] of Object.entries(MONSTERS)) {
    const count = Common.count(player, kills);
    if (count > 0) counts[monster] = count;
  }
}

function answerPersonalBest(request) {
  const keys = MONSTERS[request.monster];
  if (!keys) return;
  const best = Common.count(request.player, keys[1]);
  if (best > 0) request.best = best;
}

function registerNightmareCombatAchievements(api) {
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  api.onCustomEvent("combat-achievements:personal-best", answerPersonalBest);
  api.onCustomEvent("magic:thrall-summoned", thrallSummoned);
  api.onCustomEvent("skills:current-level-changed", prayerLost);
  api.onCustomEvent("combat:damage-applied", huskHurt);
}

module.exports = registerNightmareCombatAchievements;
Object.assign(module.exports, {
  damageTaken, prayerDisabled, sleepwalkerReached, crushHourFailed, imperfect, hitOffPrayer, infected, parasiteHealed,
  soloKill, judge, reset,
});
