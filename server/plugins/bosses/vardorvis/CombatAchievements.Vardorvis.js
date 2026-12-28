/**
 * Vardorvis' Combat Achievements (plugins/achievements/combatachievements/): his kill count is the
 * plugin's own (counted by event, so the kill-count message comes first and the tasks after the
 * fight's time, as captured), and the fight's tasks are judged here:
 * - Vardorvis Speed-Trialist / Speed-Chaser / Speed-Runner: under 1:15, 1:05 and 0:55, off a slayer
 *   task, timed like the "Fight duration" message.
 * - Vardorvis Sleeper: a kill of the awakened Vardorvis.
 * - Budget Cutter: worn equipment and inventory worth 2m or less together as he falls
 *   (Budget.Vardorvis). Live says nothing when it's missed (Wiki, Budget Cutter).
 * The kill-count tasks (Vardorvis Adept, Vardorvis Master) finish from the count. An awakened kill
 * has its own count (varp 3971) and isn't one of these.
 */
const Common = require("./Common.Vardorvis");
const Budget = require("./Budget.Vardorvis");

const MONSTER = "Vardorvis";
const SPEED_TASKS = [["Vardorvis Speed-Trialist", 75], ["Vardorvis Speed-Chaser", 65], ["Vardorvis Speed-Runner", 55]];
const SLEEPER = "Vardorvis Sleeper";
const PERFECT_KILLS = 5;
const AXE_SURVIVAL_TICKS = 300;

/** Counts the kill; `announce(kills)` tells the player the count before any task finishes. No task counts the quest's. */
function killed(player, ownKills, announce, quest = false) {
  let announced = false;
  const request = {
    player,
    monster: MONSTER,
    count: ownKills,
    quest,
    announce: (kills) => {
      announced = true;
      announce(kills);
    },
  };
  Common.api.emitCustomEvent("combat-achievements:kill", request);
  if (!announced) announce(ownKills);
  return Number.isInteger(request.total) ? request.total : null;
}

function onSlayerTask(player, npc) {
  const request = { player, npc, onTask: false };
  Common.api.emitCustomEvent("slayer:on-task", request);
  return request.onTask === true;
}

/** His hitpoints reached 0: what the player has on them is the gear that beat him. */
function fell(fight) {
  fight.withinBudget = !fight.awakened && !fight.quest && Budget.withinBudget(fight.player);
}

/** The fight's own tasks, judged after the kill's messages. */
function judge(fight, ticks) {
  const { player } = fight;
  const complete = (task) => Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
  if (fight.awakened) {
    complete(SLEEPER);
    return;
  }
  if (fight.perfectKill) {
    fight.session.perfectKills = (fight.session.perfectKills ?? 0) + 1;
    if (fight.session.perfectKills >= PERFECT_KILLS) complete("Perfect Vardorvis");
  }
  if (fight.axeEnrageTicks >= AXE_SURVIVAL_TICKS && !fight.leftAxeCentre) complete("Axe Enthusiast");
  if (fight.withinBudget) complete("Budget Cutter");
  if (onSlayerTask(player, fight.boss)) return;
  for (const [task, seconds] of SPEED_TASKS) if (ticks * 0.6 < seconds) complete(task);
}

/**
 * Axe Enthusiast times the three-minute enrage, and fails the first time the player leaves the
 * middle 5x5 at any point of the fight: rsprox 1156 fails it at about 44% of his hitpoints,
 * before the enrage ("You have failed Axe Enthusiast: You left the inner 25 tiles."), and the
 * awakened kill sends the same line (1156 line 1038186); judge() still never completes it awakened.
 */
function tick(fight) {
  if (!fight.engaged || fight.over) return;
  if (!fight.leftAxeCentre) {
    const [x, y] = Common.siteTile(fight.session.area, fight.player.getLocation());
    const [centreX, centreY] = Common.data.axes.centre;
    if (Math.abs(x - centreX) > 2 || Math.abs(y - centreY) > 2) {
      fight.leftAxeCentre = true;
      const { kill } = Common.data;
      Common.api.emitCustomEvent("combat-achievements:failed", { player: fight.player, task: kill.axeTask, reason: kill.axeFailure });
    }
  }
  if (fight.enraged) fight.axeEnrageTicks++;
}

function answerKillCount({ player, counts }) {
  const kills = Common.count(player, Common.KILLS_ATTRIBUTE);
  if (kills > 0) counts[MONSTER] = kills;
}

function answerPersonalBest(request) {
  if (request.monster !== MONSTER) return;
  const best = Common.count(request.player, Common.BEST_TICKS_ATTRIBUTE);
  if (best > 0) request.best = best;
}

function attachCombatAchievements(api) {
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  api.onCustomEvent("combat-achievements:personal-best", answerPersonalBest);
}

module.exports = { attachCombatAchievements, killed, fell, judge, tick };
