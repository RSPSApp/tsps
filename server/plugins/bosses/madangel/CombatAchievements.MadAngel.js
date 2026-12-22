/**
 * The Mad Angel's Combat Achievements (plugins/achievements/combatachievements/): its kill count and best
 * fight time are the plugin's own (Kills.MadAngel). Its death counts through the NPC's name; the
 * speed tasks on one fight's length are in plugins/achievements/combatachievements/tasks/. Judged
 * here, for the post-quest angel only, task wording from the cache and the rest from the Wiki's
 * page for each task:
 * - Dancing Queen: "6 consecutive enhanced attacks by dodging the sweep attack successfully during
 *   her enrage phase": all six cleaves of one enraged sweep dodged to the side (not behind), and an
 *   attack made with each one's reward before the next cleave. Any time after she enrages.
 * - Smite Fight: the same with the three strikes of one enraged smite, each blocked by Protect from
 *   Magic turned on as it lands.
 * - Juggling Act: "attacking her between each bounce of the blast attack during her enrage phase":
 *   an enraged ball bounced all three times, with an attack between each bounce and the next.
 * - Perfect Mad Angel: no "avoidable damage": nothing from a cleave, an explosion or a smite, and
 *   no standard swing taken without Protect from Melee (through it a swing still hits up to 5).
 * - Mad Angel Speed-Runner: the fifth kill within 10 minutes of entering her arena.
 * - This Is Madness: fifteen kills without leaving her arena.
 */
const Common = require("./Common.MadAngel");

const MONSTER = "Mad Angel, The";
/** The dodge rewards the fight gives (Fight.MadAngel), the task each finishes and how many in a row. */
const RUNS = {
  accurate: { task: "Dancing Queen", needed: 6 },
  max: { task: "Smite Fight", needed: 3 },
};
const SPEED_RUN = { task: "Mad Angel Speed-Runner", kills: 5, ticks: 1000 };
const LONG_STAY = { task: "This Is Madness", kills: 15 };

/** Its hits that a player can avoid: the PendingHits whose damage ends Perfect Mad Angel. */
const avoidable = new WeakSet();

/** What one fight has earned so far, and what it has ruled out. */
class Challenges {
  constructor() {
    this.earned = new Set();
    this.perfect = true;
    /** The enraged sweep's and the enraged smite's rewards: `count` in a row, one still `owed` an attack. */
    this.runs = { accurate: null, max: null };
    /** The enraged ball in the air: its bounces, and whether the player has attacked since the last. */
    this.juggle = null;
  }

  /** A special begins; only the enraged ones count, and each starts its own run. */
  specialStarts(kind, enraged) {
    this.juggle = null;
    if (!enraged) return;
    if (kind === "sweep") this.runs.accurate = { count: 0, owed: false };
    else if (kind === "smite") this.runs.max = { count: 0, owed: false };
    else this.juggle = { bounces: 0, attacked: false };
  }

  /** A cleave dodged to the side or a smite blocked: the next attack is enhanced. */
  rewarded(buff) {
    const run = this.runs[buff];
    if (!run) return;
    if (run.owed) run.count = 0; // the last reward was never used: the row is broken
    run.owed = true;
  }

  /** A cleave or a smite that gave no reward. */
  unrewarded(buff) {
    const run = this.runs[buff];
    if (!run) return;
    run.count = 0;
    run.owed = false;
  }

  /** The player attacked with a reward. */
  enhanced(buff) {
    const run = this.runs[buff];
    if (!run?.owed) return;
    run.owed = false;
    run.count++;
    if (run.count >= RUNS[buff].needed) this.earned.add(RUNS[buff].task);
  }

  /** The player attacked, whether it hits or not. */
  attacked() {
    if (this.juggle) this.juggle.attacked = true;
  }

  bounced(throws) {
    const { juggle } = this;
    if (!juggle) return;
    if (juggle.bounces > 0 && !juggle.attacked) {
      this.juggle = null;
      return;
    }
    juggle.bounces++;
    juggle.attacked = false;
    if (juggle.bounces < throws) return;
    this.earned.add("Juggling Act");
    this.juggle = null;
  }

  ballMissed() {
    this.juggle = null;
  }
}

/** Marks one of its hits as one the player could have avoided. */
function markAvoidable(hit) {
  avoidable.add(hit);
}

function hitTaken({ attacker, target, hit }) {
  const fight = attacker?.__madAngel?.fight;
  if (!fight || target !== fight.player || !avoidable.has(hit)) return;
  avoidable.delete(hit);
  if (hit.getTotalDamage() > 0) fight.challenges.perfect = false;
}

/** The player lands in her arena: the clock Mad Angel Speed-Runner runs on. */
function entered(session) {
  session.kills = 0;
  session.enteredCycle = Common.core.World.getProcessCycle();
}

/** The post-quest angel dies: the fight's tasks and the visit's. */
function killed(session) {
  const { player, fight } = session;
  const tasks = [...fight.challenges.earned];
  if (fight.challenges.perfect) tasks.push("Perfect Mad Angel");
  session.kills++;
  const visitTicks = Common.core.World.getProcessCycle() - session.enteredCycle;
  if (session.kills === SPEED_RUN.kills && visitTicks <= SPEED_RUN.ticks) tasks.push(SPEED_RUN.task);
  if (session.kills === LONG_STAY.kills) tasks.push(LONG_STAY.task);
  for (const task of tasks) Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
}

function answerKillCount({ player, counts }) {
  const kills = Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0;
  if (kills > 0) counts[MONSTER] = kills;
}

function answerPersonalBest(request) {
  const best = Number(request.player.getAttribute(Common.BEST_TICKS_ATTRIBUTE)) || 0;
  if (request.monster === MONSTER && best > 0) request.best = best;
}

function resetBest(request) {
  if (request.monster !== MONSTER) return;
  request.player.setAttribute(Common.BEST_TICKS_ATTRIBUTE, 0);
  request.handled = true;
}

function attachCombatAchievements(api) {
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  api.onCustomEvent("combat-achievements:personal-best", answerPersonalBest);
  api.onCustomEvent("combat-achievements:reset-best", resetBest);
  api.onCombatHitResolved(hitTaken);
}

module.exports = { attachCombatAchievements, Challenges, markAvoidable, entered, killed };
