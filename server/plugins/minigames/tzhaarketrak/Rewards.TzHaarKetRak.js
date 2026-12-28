/**
 * After a challenge (Wiki: TzHaar-Ket-Rak's_Challenges, Transcript:TzHaar-Ket-Rak; the lines and
 * their order are rsprox recordings, data/tzhaar-ket-rak.json):
 * - the last Jad's death counts the completion; 5 ticks later its varp is sent with the count, the
 *   duration and, the first time, the next challenge unlocked (or the Inferno it needs; in a league
 *   the first sixth unlocks the Infinite and the League-only ones); the first sixth unlocks the
 *   JalRek-Jad metamorphosis (Pets.plugin.js reads the flag);
 * - 3 ticks after the player is back outside, the TokKul (inventory, or the floor when it can't hold it) and
 *   TzHaar-Ket-Rak's transcript line - "Now, a new challenge awaits." only when one was unlocked;
 * - a failure prints how long the player survived and how many Jads fell. Any kills pay the
 *   TokKul of the challenge with that many Jads, with "Not bad for a JalYt."; none get
 *   "Failure..." (nothing to a player who logged out). The lines and his talk come the tick after
 *   the player is outside (rsprox.net 3886, 3891), the TokKul at once;
 * - the Infinite Challenge only ends so: its time and kills with the personal best (rsprox
 *   227/00227, 00229, 00232, 00233), "Good attempt. Have some TokKul." for any kills (else
 *   "Failure..."), and the TokKul of the challenge with that many Jads, the Sixth's past six;
 * - Combat Achievements: the tasks the completion meets, by name. Its kill-count tasks ("Complete
 *   TzHaar-Ket-Rak's second challenge.") name a challenge, not a count, so no count is reported:
 *   Data.CombatAchievements would read each as "once". Completions, best times and deaths are kept for the scoreboard
 *   (Scoreboard.TzHaarKetRak.js).
 */
const Common = require("./Common.TzHaarKetRak");
const Dialogue = require("./Dialogue.TzHaarKetRak");
const Scoreboard = require("./Scoreboard.TzHaarKetRak");

const SECONDS_PER_TICK = 0.6;
const STYLES = ["MELEE", "RANGED", "MAGIC"];

/** Into the pack; what it has no room for, or a full stack can't take, lies at the player's feet. */
function give(player, itemId, amount) {
  player.getInventory().forceAdd(player, new Common.core.Item(itemId, amount));
}

/** The Elite Karamja Diary doubles the TokKul (Wiki: Karamja Diary). */
function tokkulFor(player, amount) {
  const request = { player, amount };
  Common.api.emitCustomEvent("diary:tokkul", request);
  return request.amount;
}

function sendCounts(player) {
  const sender = player.getPacketSender();
  for (let challenge = 1; challenge <= Common.SIX; challenge++) {
    sender.sendConfig(Common.ids.varps[`c${challenge}`], Common.completions(player, challenge));
  }
  sender.sendVarbit(Common.ids.varbits.transmog, player.getAttribute(Common.PET_UNLOCK_ATTRIBUTE) === true ? 1 : 0);
}

function bestTimes(player) {
  const times = player.getAttribute(Common.BEST_TIMES_ATTRIBUTE);
  return times && typeof times === "object" ? { ...times } : {};
}

/**
 * The tasks a completion meets for how it was fought (Wiki task list), told before the challenge's own lines: all 11
 * recorded (rsprox 227/00550 ticks 24605-27068, 237/01141 tick 12916, 237/01151 tick 451, 237/01161 tick 23735).
 */
function fightTasks(player, challenge) {
  const { ca } = Common.data;
  const n = String(challenge.number);
  const tasks = [];
  if (ca.meleeOnly[n] && !challenge.nonMelee) tasks.push(ca.meleeOnly[n]);
  if (ca.emptyInventory[n] && challenge.emptyInventory) tasks.push(ca.emptyInventory[n]);
  if (ca.multiStyle[n]) {
    // Each Jad damaged with one style only, and every Jad a different one.
    const styles = [...challenge.styles.values()];
    const single = styles.length === challenge.number && styles.every((set) => set.size === 1);
    const distinct = new Set(styles.map((set) => [...set][0]));
    if (single && distinct.size === challenge.number && [...distinct].every((style) => STYLES.includes(style))) tasks.push(ca.multiStyle[n]);
  }
  if (challenge.number === Common.SIX && Number(player.getAttribute(Common.LAST_COMPLETED_ATTRIBUTE)) === Common.SIX - 1) {
    tasks.push(ca.backToBack);
  }
  return tasks;
}

/** Those for the completion and its time (in game ticks), told after the lines: all 18 recorded (227/00091, 237/01161 tick 23258). */
function completionTasks(challenge) {
  const { ca } = Common.data;
  const n = String(challenge.number);
  const tasks = [];
  if (ca.killCount[n]) tasks.push(ca.killCount[n]);
  const speed = ca.speed[n];
  if (speed && challenge.elapsedTicks() * SECONDS_PER_TICK < speed[1]) tasks.push(speed[0]);
  return tasks;
}

/** The last Jad down: the completion counted, its lines kept for `announce` and the reward for the way out. */
function lastJadDown(player, challenge) {
  const { api, data } = Common;
  const number = challenge.number;
  const tasks = { fight: fightTasks(player, challenge), completion: completionTasks(challenge) };
  const firstSixth = number === Common.SIX && player.getAttribute(Common.PET_UNLOCK_ATTRIBUTE) !== true;
  const count = Common.completions(player, number) + 1;
  player.setAttribute(Common.completionsAttribute(number), count);
  if (firstSixth) player.setAttribute(Common.PET_UNLOCK_ATTRIBUTE, true);
  player.setAttribute(Common.LAST_COMPLETED_ATTRIBUTE, number);
  const times = bestTimes(player);
  const ticks = challenge.elapsedTicks();
  const best = !(Number(times[number]) > 0) || ticks < Number(times[number]);
  if (best) {
    times[number] = ticks;
    player.setAttribute(Common.BEST_TIMES_ATTRIBUTE, times);
    api.emitCustomEvent("boss:personal-best", { player, boss: `TzHaar-Ket-Rak's ${Common.ordinal(number)} Challenge`, ticks });
  }
  Scoreboard.completed(number, ticks);
  const lines = [];
  const special = number === Common.SPECIAL;
  const ordinal = special ? data.special.countName : data.ordinals[number - 1];
  const time = Common.lastedTime(player, ticks);
  lines.push(Common.message("completionCount", { ordinal, count }));
  lines.push(best ? Common.message("durationBest", { time })
    : Common.message("duration", { time, best: Common.lastedTime(player, Number(times[number])) }));
  let unlocked = false;
  if (count === 1 && number < Common.SIX) {
    const next = data.ordinals[number];
    // A league lets the third and up be entered without the Inferno (Challenge.refusal), but still says
    // it is needed (rsprox 237/01141, Leagues VI; 227/00091 and 227/910484, Leagues V).
    unlocked = number + 1 < data.infernoChallenge || Common.defeatedZuk(player);
    lines.push(Common.message(unlocked ? "unlocked" : "needInferno", { next }));
  } else if (count === 1 && number === Common.SIX && Common.inLeague(player)) {
    // Recorded in leagues only (rsprox 227/01757, 227/910409, 237/01161).
    unlocked = true;
    lines.push(Common.message("unlockedLeagueSixth"));
  }
  // A first sixth with the metamorphosis unlocked before it gets the plain talk with the new challenge
  // (227/01757, 237/01161); one that unlocks it gets the sixth's own (227/910409).
  const variant = number !== Common.SIX || (unlocked && !firstSixth) ? Dialogue.VARIANT.completed
    : firstSixth ? Dialogue.VARIANT.sixthFirst : Dialogue.VARIANT.sixthAgain;
  challenge.result = { tokkul: tokkulFor(player, data.rewards[Math.min(number, Common.SIX) - 1]), unlocked, variant, lines, tasks };
  // ponytail: no league ornament kit with the TokKul; give it when league cosmetics exist.
  if (special) Object.assign(challenge.result, { variant: Dialogue.VARIANT.completed, npcLine: data.special.line });
}

/** The completion told: its lines, the counts' varps and the tasks it meets. */
function announce(player, challenge) {
  const { result } = challenge;
  tellTasks(player, result.tasks.fight);
  sendCounts(player);
  for (const line of result.lines) player.sendMessage(line);
  // Busy from here until his talk outside is over (rsprox 237/01151 ticks 451-461).
  Common.setBusy(player, true);
  Common.refreshInterface(player);
  completeTasks(player, challenge);
}

/** Each is told once. */
function tellTasks(player, tasks) {
  for (const task of tasks.splice(0)) Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
}

/**
 * What is still to be told of the win's Combat Achievements and its league task: after its lines, or all of it before the
 * save of a server stop ahead of them.
 */
function completeTasks(player, { number, result }) {
  tellTasks(player, result.tasks.fight);
  tellTasks(player, result.tasks.completion);
  if (result.leagueTaskTold) return;
  result.leagueTaskTold = true;
  // `tzhaar-ket-rak:challenge-completed` { player, number }: 1-6 (a league's "Complete TzHaar-Ket-Rak's first challenge").
  Common.api.emitCustomEvent("tzhaar-ket-rak:challenge-completed", { player, number });
}

/** Winners outside whose TokKul is still to come: their challenge. A logout or a save before it pays it. */
const unpaid = new WeakMap();

function pay(player) {
  const challenge = unpaid.get(player);
  if (!challenge) return false;
  unpaid.delete(player);
  give(player, Common.ids.objs.tokkul, challenge.result.tokkul);
  return true;
}

/**
 * Back outside after a completion: the TokKul with his line, 3 ticks later out of the staged ending (`dark`, the player
 * let go then too). Out of it early, the TokKul at once and his line the tick after.
 */
function completed(player, challenge, { logout = false, dark = false } = {}) {
  const { tokkul, unlocked, variant, npcLine } = challenge.result;
  unpaid.set(player, challenge);
  if (!dark) pay(player);
  if (logout) return;
  Common.later(dark ? Common.data.win.rewardTicks - Common.data.win.outsideTicks : 1, () => {
    // A connection lost meanwhile was paid then; the player may be back, and is let go all the same.
    pay(player);
    if (dark) player.getMovementQueue().setBlockMovement(false);
    if (player.isRegistered?.() !== false) Dialogue.sayBusy(player, variant, { challenge: challenge.number, tokkul, unlocked, npcLine });
  });
}

/** "persistence:window-items": a save made before the TokKul comes has it (a server stop runs no logout). */
function savedUnpaid({ player, items }) {
  const tokkul = unpaid.get(player)?.result.tokkul ?? 0;
  if (tokkul > 0) items.push(new Common.core.Item(Common.ids.objs.tokkul, tokkul));
}

/** A failure's lines and his talk, the tick after the player is back outside. */
function tellOutside(player, lines, variant, fill) {
  Common.later(1, () => {
    if (player.isRegistered?.() === false) return;
    for (const line of lines) player.sendMessage(line);
    Dialogue.sayBusy(player, variant, fill);
  });
}

/** The TokKul a challenge pays if it ends now: a won one's, else that of the challenge with as many Jads as were killed. */
function owed(player, challenge) {
  if (challenge.result) return challenge.result.tokkul;
  return challenge.kills > 0 ? tokkulFor(player, Common.data.rewards[Math.min(challenge.kills, Common.SIX) - 1]) : 0;
}

/** An Infinite Challenge's end: the time and kills against the best, then the TokKul line. */
function infiniteEnded(player, challenge, { logout }) {
  const { data } = Common;
  const kills = challenge.kills;
  const lines = [];
  // `tzhaar-ket-rak:infinite-ended` { player, kills } (a league's "Defeat 18 Unbound Jal-tok Jads").
  if (kills > 0) Common.api.emitCustomEvent("tzhaar-ket-rak:infinite-ended", { player, kills });
  if (challenge.startTick !== -1) {
    const previous = Number(player.getAttribute(Common.INFINITE_BEST_ATTRIBUTE)) || 0;
    const time = Common.formatCentis(challenge.elapsedTicks());
    if (kills > previous) {
      player.setAttribute(Common.INFINITE_BEST_ATTRIBUTE, kills);
      lines.push(Common.message("infiniteBest", { time, count: kills }));
    } else {
      lines.push(Common.message("infinite", { time, count: kills, best: previous }));
    }
    Scoreboard.infiniteRun(kills);
  }
  if (kills > 0) {
    const tokkul = owed(player, challenge);
    give(player, Common.ids.objs.tokkul, tokkul);
    if (!logout) {
      tellOutside(player, lines, Dialogue.VARIANT.completed, { challenge: challenge.number, tokkul, npcLine: data.messages.goodAttempt });
    }
  } else if (!logout) {
    tellOutside(player, lines, Dialogue.VARIANT.failed, { challenge: challenge.number });
  }
}

/** How long the player lasted and the Jads killed; any kills pay that many Jads' challenge. */
function failed(player, challenge, { logout = false, died = false } = {}) {
  const { data } = Common;
  player.setAttribute(Common.LAST_COMPLETED_ATTRIBUTE, 0);
  // A death once the Jads are in counts; one during the fade in, before they arrive, doesn't.
  if (died && challenge.startTick !== -1) Scoreboard.died(player, challenge.number);
  if (challenge.number === Common.INFINITE) {
    infiniteEnded(player, challenge, { logout });
    return;
  }
  const kills = challenge.kills;
  const lines = [];
  if (challenge.startTick !== -1) {
    const values = { time: Common.lastedTime(player, challenge.elapsedTicks()), end: died ? data.messages.perishing : "." };
    if (kills > 0) {
      lines.push(Common.message("survivedKilled", {
        ...values, count: Common.NUMBER_WORDS[kills], jads: kills === 1 ? "JalTok-Jad" : "JalTok-Jads",
      }));
    } else {
      lines.push(Common.message(challenge.number === 1 ? "survivedNone" : "survivedNoneMulti", values));
    }
  }
  if (kills > 0) {
    const tokkul = owed(player, challenge);
    give(player, Common.ids.objs.tokkul, tokkul);
    if (!logout) {
      tellOutside(player, lines, Dialogue.VARIANT.completed, { challenge: challenge.number, tokkul, npcLine: data.messages.notBad });
    }
  } else if (!logout) {
    tellOutside(player, lines, Dialogue.VARIANT.failed, { challenge: challenge.number });
  }
}

function refused(player, number, reason) {
  Dialogue.say(player, Dialogue.VARIANT[reason], { challenge: number });
}

function onLogin({ player }) {
  sendCounts(player);
}

function attach(api) {
  for (let challenge = 1; challenge <= Common.SIX; challenge++) api.persistAttribute(Common.completionsAttribute(challenge), 0);
  api.persistAttribute(Common.completionsAttribute(Common.SPECIAL), 0);
  api.persistAttribute(Common.PET_UNLOCK_ATTRIBUTE, false);
  api.persistAttribute(Common.BEST_TIMES_ATTRIBUTE, {});
  api.persistAttribute(Common.LAST_COMPLETED_ATTRIBUTE, 0);
  api.persistAttribute(Common.INFINITE_BEST_ATTRIBUTE, 0);
  api.onPlayerLogin(onLogin);
  api.onPlayerLogout(({ player }) => { pay(player); });
  api.onPlayerDisconnect(({ player }) => { pay(player); });
  api.onCustomEvent("persistence:window-items", savedUnpaid);
}

module.exports = { attach, lastJadDown, announce, completeTasks, completed, failed, owed, refused, fightTasks, completionTasks, give };
