/**
 * Rat Pits scoring and result feedback.
 *
 * Evidence:
 * - Cache interface 281 ratcatcher_cat_scores: two cat names and scores plus the
 *   hidden credits layer ("Your cat has been" / "Defeated"). Its onload script
 *   (ratcatcher_cat_scores_init) positions it as a right-anchored dodger HUD, so it is
 *   opened with sendWalkableInterface.
 * - Wiki jingles: Rat Goes Splat (cache 84) on a win, Rat Beats Cat (cache 83) on a
 *   loss. Draws have no documented jingle.
 * - Transcript:Kitten Rat Pits Victory/Loss lines and Wiki Cat's death message.
 * - 2007 RuneScape Help guide quotes the per-kill chat lines ("Your cat scores a
 *   kill." / "Opponent's cat scores a kill.").
 *
 * No live capture exists for the exact timing of the result overlay or whether the
 * lines are chatbox text or overhead speech. The winning overhead line, spoken lines,
 * and cat meow are sent immediately; the HUD stays for RESULT_DISPLAY_TICKS (30s).
 */
const Common = require("./Common.RatPits");

const RESULT_DISPLAY_TICKS = 50;

const boards = new Map(); // player -> { session, task, resultShown }

let api;
let core;
let ids;

function otherOf(session, player) {
  return session?.players?.find((candidate) => candidate !== player) ?? null;
}

function scoreOf(session, player) {
  const index = session?.players?.indexOf(player) ?? -1;
  return index >= 0 ? session.fight?.cats?.[index]?.kills ?? 0 : 0;
}

function renderScores(player, session) {
  if (!player?.isRegistered?.()) return;
  const board = boards.get(player);
  if (!board || board.session !== session) return;
  const opponent = otherOf(session, player);
  const ownScore = scoreOf(session, player);
  const otherScore = scoreOf(session, opponent);
  const sender = player.getPacketSender();
  sender.sendString(Common.catDisplayName(player), Common.uid(ids.scores, ids.scoresComponents.p1Name));
  sender.sendString(Common.catDisplayName(opponent), Common.uid(ids.scores, ids.scoresComponents.p2Name));
  sender.sendString(String(ownScore), Common.uid(ids.scores, ids.scoresComponents.p1Score));
  sender.sendString(String(otherScore), Common.uid(ids.scores, ids.scoresComponents.p2Score));
}

function openBoard(player, session) {
  if (!player?.isRegistered?.()) return;
  closeBoard(player);
  const sender = player.getPacketSender();
  const board = { session, task: null, resultShown: false };
  boards.set(player, board);
  sender.sendWalkableInterface(ids.scores);
  // The cache starts the credits layer hidden; reset it in case a prior match showed it.
  sender.sendInterfaceDisplayState(Common.uid(ids.scores, ids.scoresComponents.creditsLayer), true);
  renderScores(player, session);
}

function scheduleClose(player, session) {
  const board = boards.get(player);
  if (!board || board.session !== session) return;
  if (board.task) board.task.stop();
  const task = new (class extends core.Task {
    constructor() {
      super(RESULT_DISPLAY_TICKS, board, false);
    }
    execute() {
      closeBoard(player, session);
    }
  })();
  board.task = task;
  core.TaskManager.submit(task);
}

function closeBoard(player, session = null) {
  const board = boards.get(player);
  if (!board) return false;
  if (session && board.session !== session) return false;
  if (board.task) {
    board.task.stop();
    board.task = null;
  }
  boards.delete(player);
  if (player?.isRegistered?.()) {
    player.getPacketSender().sendWalkableInterface(-1);
  }
  return true;
}

function showCredits(player, won) {
  const sender = player.getPacketSender();
  const comp = ids.scoresComponents;
  sender.sendInterfaceDisplayState(Common.uid(ids.scores, comp.creditsLayer), false);
  sender.sendString(Common.MESSAGES.creditsFor, Common.uid(ids.scores, comp.creditName));
  sender.sendString(
    won ? Common.MESSAGES.creditsVictorious : Common.MESSAGES.creditsDefeated,
    Common.uid(ids.scores, comp.creditWinner)
  );
}

function meow(player) {
  const follower = Common.followerCat(player)?.npc;
  if (follower?.isRegistered?.()) follower.forceChat?.(Common.MESSAGES.catMeow);
}

function onMatchStarted({ session } = {}) {
  if (!session) return;
  for (const player of session.players) openBoard(player, session);
}

function onKill({ session, player, opponent, score, opponentScore } = {}) {
  if (!session || !player) return;
  const board = boards.get(player);
  if (board && board.session === session) {
    renderScores(player, session);
    if (opponent) renderScores(opponent, session);
  }
  // Send the per-kill lines to both participants, using the event's scores so a
  // simultaneous pair of kills still updates both boards on the same tick.
  for (const [viewer, other] of [[player, opponent], [opponent, player]]) {
    if (!viewer?.isRegistered?.()) continue;
    const own = viewer === player;
    const viewerBoard = boards.get(viewer);
    if (viewerBoard && viewerBoard.session === session) {
      const sender = viewer.getPacketSender();
      sender.sendString(String(own ? score : opponentScore), Common.uid(ids.scores, ids.scoresComponents.p1Score));
      sender.sendString(String(own ? opponentScore : score), Common.uid(ids.scores, ids.scoresComponents.p2Score));
    }
    viewer.sendMessage(own ? Common.MESSAGES.yourCatScores : Common.MESSAGES.opponentCatScores);
  }
}

function onMatchEnded(payload = {}) {
  const { session, players = [], winner, loser, draw, reason, result, settlement, lostCats = [] } = payload;
  if (!session) return;
  if (reason === "cancelled" || (!winner && !draw) || result == null) {
    for (const player of players) closeBoard(player, session);
    return;
  }
  for (const player of players) {
    const board = boards.get(player);
    if (board && board.session === session) renderScores(player, session);
  }
  if (draw) {
    for (const player of players) {
      if (player?.isRegistered?.()) {
        player.sendMessage(Common.MESSAGES.draw);
        scheduleClose(player, session);
      }
    }
    return;
  }
  const wonCoins = settlement?.payouts?.get(winner) ?? 0;
  const lostCoins = session.bets?.get(loser) ?? 0;
  const lost = new Set(lostCats);
  for (const player of players) {
    if (!player?.isRegistered?.()) {
      closeBoard(player, session);
      continue;
    }
    const won = player === winner;
    const board = boards.get(player);
    if (board && board.session === session) {
      board.resultShown = true;
      showCredits(player, won);
      scheduleClose(player, session);
    }
    player.getPacketSender().sendJingle(won ? Common.JINGLE_WIN : Common.JINGLE_LOSS, 0);
    if (won) {
      player.forceChat?.(Common.MESSAGES.victoryOverhead);
      player.sendMessage(Common.MESSAGES.victory(wonCoins));
    } else {
      player.sendMessage(Common.MESSAGES.loss(lostCoins));
    }
    if (!lost.has(player)) meow(player);
  }
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  ids = Common.cacheIds();
  api.onCustomEvent("ratpits:match-started", onMatchStarted);
  api.onCustomEvent("ratpits:kill", onKill);
  api.onCustomEvent("ratpits:match-ended", onMatchEnded);
}

module.exports = {
  RESULT_DISPLAY_TICKS,
  attach,
  openBoard,
  closeBoard,
  renderScores,
  onMatchStarted,
  onKill,
  onMatchEnded,
  _test: { boards },
};
