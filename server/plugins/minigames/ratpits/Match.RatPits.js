/**
 * Rat Pits match state: challenge accepted -> matching wagers -> confirmed ->
 * fight (target kills / death / flee / two-minute timer) -> payout and growth.
 *
 * The Challenge module supplies the two players, pit, cats and tactics. Betting
 * owns the two interfaces and escrow; Combat runs the tick simulation. Events are
 * emitted for the scoreboard/rewards unit:
 *   ratpits:match-started { session }
 *   ratpits:kill { session, player, opponent, score, opponentScore }
 *   ratpits:cat-fled / ratpits:cat-died { session, player, opponent }
 *   ratpits:match-ended { session, pit, players, winner, loser, draw, result, settlement, scores, lostCats }
 */
const Common = require("./Common.RatPits");
const Challenge = require("./Challenge.RatPits");
const Betting = require("./Betting.RatPits");
const Combat = require("./Combat.RatPits");

const sessions = new Map();

let api;
let core;

function other(session, player) {
  return session.players.find((candidate) => candidate !== player) ?? null;
}

function cancelSession(session, byPlayer = null, { notify = true, stopping = false } = {}) {
  if (!session || session.phase === "ended") return false;
  const wasFighting = session.phase === "fight";
  session.phase = "ended";
  stopTask(session);
  const settlement = Betting.refundAll(session, stopping);
  for (const player of session.players) {
    if (sessions.get(player) === session) sessions.delete(player);
  }
  Betting.closeBoth(session);
  if (wasFighting) {
    api.emitCustomEvent("ratpits:match-ended", {
      session,
      pit: session.pit,
      players: session.players,
      winner: null,
      loser: null,
      draw: true,
      reason: "cancelled",
      result: null,
      settlement: settlement ?? session.settlement ?? { winner: null, draw: true, payouts: new Map() },
      scores: session.fight?.cats?.map((cat) => cat.kills) ?? [0, 0],
      lostCats: [...session.lostCats],
    });
  }
  if (notify) {
    for (const player of session.players) {
      if (player !== byPlayer && player?.isRegistered?.()) player.sendMessage(Common.MESSAGES.challengeCancelled);
    }
  }
  return true;
}

function stopTask(session) {
  if (!session.task) return;
  try { session.task.stop?.(); } catch { /* already stopped */ }
  session.task = null;
}

function startSession(data) {
  const { pit, players, strategies, cats } = data;
  if (!pit || !Array.isArray(players) || players.length !== 2) return false;
  if (players[0] === players[1] || players.some((player) => sessions.has(player))) return false;
  for (const player of players) {
    if (!player?.isRegistered?.() || player.getHitpoints?.() <= 0) return false;
  }
  const session = {
    pit,
    players: [...players],
    strategies: new Map(strategies),
    cats: new Map(cats),
    bets: new Map(players.map((player) => [player, Common.MIN_BET])),
    confirmed: new Set(),
    confirmOpen: new Set(),
    changing: false,
    escrowed: false,
    settled: false,
    escrow: new Map(),
    settlement: null,
    lostCats: new Set(),
    phase: "betting",
    fight: null,
    task: null,
  };
  for (const player of session.players) sessions.set(player, session);
  Betting.openBetting(session);
  const task = new core.Task(1, session, false);
  task.execute = () => {
    if (session.phase !== "betting") return task.stop();
    if (!Betting.current(session)) cancelSession(session);
  };
  session.task = task;
  core.TaskManager.submit(task);
  return true;
}

/**
 * The player must still be followed by the same pet. Pets swaps the follower NPC
 * instance in place when a cat grows or turns lazy; matching owner and colour and
 * refreshing session.cats keeps that cat in the match instead of counting it as gone.
 */
function followingCat(session, player) {
  const expected = session.cats.get(player);
  const current = Common.followerCat(player);
  if (!expected || !current?.npc) return null;
  if (current.npc.isRegistered?.() !== true || current.npc.getOwner?.() !== player) return null;
  if (expected.colour !== undefined && current.colour !== expected.colour) return null;
  if (session.cats.get(player) !== current) session.cats.set(player, current);
  return current;
}

function catStillPresent(session, player) {
  return followingCat(session, player) !== null;
}

function canFight(session) {
  if (!session || session.phase !== "betting") return false;
  const [a, b] = session.players;
  if (!Common.samePit(a, b) || Common.playerPit(a) !== session.pit) return false;
  if (a.isRegistered?.() === false || b.isRegistered?.() === false) return false;
  if (a.getHitpoints?.() <= 0 || b.getHitpoints?.() <= 0) return false;
  for (const player of session.players) {
    const eligibility = Common.catEligibility(player, session.pit);
    if (!eligibility.ok) return false;
    if (!catStillPresent(session, player)) return false;
  }
  return true;
}

function startFight(session) {
  if (!session || session.phase !== "betting") return false;
  if (!canFight(session)) {
    cancelSession(session);
    return false;
  }
  if (!Betting.escrow(session)) {
    cancelSession(session);
    return false;
  }
  stopTask(session);
  session.phase = "fight";
  Betting.closeBoth(session);
  const participants = session.players.map((player) => ({
    stage: session.cats.get(player)?.stage,
    strategy: session.strategies.get(player) ?? Common.STRATEGIES.none,
  }));
  session.fight = Combat.createFight(session.pit, participants);
  api.emitCustomEvent("ratpits:match-started", { session });
  session.task = new (class extends core.Task {
    constructor() { super(1, session, false); }
    execute() {
      if (sessions.get(session.players[0]) !== session || session.phase !== "fight") {
        this.stop();
        return;
      }
      const missing = session.players
        .map((player, index) => (Common.playerPit(player) === session.pit &&
          !player.isLeavingWorld() && player.isRegistered() && player.getHitpoints() > 0 && catStillPresent(session, player) ? -1 : index))
        .filter((index) => index >= 0);
      const tick = missing.length ? session.fight.abandon(missing) : session.fight.step();
      for (const event of tick.events) handleFightEvent(session, event);
      if (tick.done) {
        this.stop();
        finishMatch(session);
      }
    }
  })();
  core.TaskManager.submit(session.task);
  return true;
}

function handleFightEvent(session, event) {
  const player = session.players[event.index];
  const opponent = other(session, player);
  if (event.type === "kill") {
    const payload = {
      session,
      player,
      opponent,
      score: event.score,
      opponentScore: session.fight.cats[1 - event.index].kills,
      handled: false,
    };
    api.emitCustomEvent("ratpits:kill", payload);
    if (!payload.handled) {
      if (player?.isRegistered?.()) player.sendMessage(Common.MESSAGES.yourCatScores);
      if (opponent?.isRegistered?.()) opponent.sendMessage(Common.MESSAGES.opponentCatScores);
    }
  } else if (event.type === "fled") {
    api.emitCustomEvent("ratpits:cat-fled", { session, player, opponent });
  } else if (event.type === "died") {
    const request = { player, killed: false };
    api.emitCustomEvent("pets:rat-pits-cat-died", request);
    if (request.killed) {
      session.lostCats.add(player);
      if (player?.isRegistered?.()) player.sendMessage(Common.MESSAGES.catPassedAway);
    }
    api.emitCustomEvent("ratpits:cat-died", { session, player, opponent, killed: request.killed });
  }
}

function awardGrowth(session, result) {
  const minutes = session.pit.growthMinutesOnWin;
  if (!minutes || !result || result.draw || result.winner == null) return;
  const winner = session.players[result.winner];
  const loser = other(session, winner);
  for (const [player, amount] of [[winner, minutes], [loser, minutes / 2]]) {
    if (!player || session.lostCats.has(player)) continue;
    if (player.isRegistered?.() === false) continue;
    const request = { player, minutes: amount, advanced: false };
    api.emitCustomEvent("pets:rat-pits-advance-growth", request);
  }
}

function fallbackFeedback(session, result, settlement) {
  if (result.draw) {
    for (const player of session.players) {
      if (player?.isRegistered?.()) player.sendMessage(Common.MESSAGES.draw);
    }
    return;
  }
  const winner = result.winner === 0 || result.winner === 1 ? session.players[result.winner] : null;
  const loser = winner ? other(session, winner) : null;
  const wonCoins = winner ? settlement?.payouts?.get(winner) ?? 0 : 0;
  const lostCoins = loser ? session.bets?.get(loser) ?? 0 : 0;
  for (const player of session.players) {
    if (!player?.isRegistered?.()) continue;
    const won = player === winner;
    player.getPacketSender().sendJingle(won ? Common.JINGLE_WIN : Common.JINGLE_LOSS, 0);
    player.sendMessage(won ? Common.MESSAGES.victory(wonCoins) : Common.MESSAGES.loss(lostCoins));
  }
}

function finishMatch(session) {
  if (!session || session.phase !== "fight") return;
  if (!session.fight?.result) return;
  const result = Betting.canSettle(session) ? session.fight.result : { ...session.fight.result, winner: null, draw: true };
  stopTask(session);
  session.phase = "ended";
  session.task = null;
  const settlement = Betting.settle(session, result);
  const winner = result.winner === 0 || result.winner === 1 ? session.players[result.winner] : null;
  const loser = winner ? other(session, winner) : null;
  awardGrowth(session, result);
  for (const player of session.players) {
    if (sessions.get(player) === session) sessions.delete(player);
  }
  const payload = {
    session,
    pit: session.pit,
    players: session.players,
    winner,
    loser,
    draw: result.draw,
    reason: result.reason,
    result,
    settlement,
    scores: result.scores,
    lostCats: [...session.lostCats],
    handled: false,
  };
  api.emitCustomEvent("ratpits:match-ended", payload);
  if (!payload.handled) fallbackFeedback(session, result, settlement);
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  Betting.attach(api, {
    sessionFor: (player) => sessions.get(player) ?? null,
    cancelSession: (session, byPlayer) => cancelSession(session, byPlayer),
    startFight: (session) => startFight(session),
  });
  Challenge.addBusyCheck((player) => sessions.has(player));
  api.onCustomEvent("player:removing-now", callOff);
  Challenge.onAccepted((data) => startSession(data));
}

function sessionOf(player) {
  return sessions.get(player) ?? null;
}

function forfeitSession(session, player) {
  if (!session || session.phase !== "fight" || !session.fight) return false;
  const index = session.players.indexOf(player);
  if (index < 0) return false;
  const tick = session.fight.abandon([index], "player left");
  for (const event of tick.events) handleFightEvent(session, event);
  if (session.phase === "fight" && tick.done) finishMatch(session);
  return true;
}

function cancelForPlayer(player, notify = true) {
  const session = sessions.get(player);
  if (!session) return false;
  if (session.phase === "fight" && session.escrowed) return forfeitSession(session, player);
  return cancelSession(session, player, { notify });
}

/** "player:removing-now": a fight under way has no result either; each has their own bet back. */
function callOff({ player }) {
  cancelSession(sessions.get(player), player);
}

/** `stopping`: the server is about to save and end, so no refund may go on the floor. */
function cancelAll(notify = false, stopping = false) {
  let changed = false;
  for (const session of new Set(sessions.values())) {
    if (cancelSession(session, null, { notify, stopping })) changed = true;
  }
  return changed;
}

module.exports = {
  attach,
  startSession,
  startFight,
  finishMatch,
  cancelSession,
  cancelForPlayer,
  cancelAll,
  sessionOf,
  _test: {
    sessions,
    canFight,
    catStillPresent,
    followingCat,
    fallbackFeedback,
    awardGrowth,
  },
};
