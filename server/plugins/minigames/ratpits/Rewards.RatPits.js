/**
 * Rat Pits scoring and result feedback.
 *
 * Evidence:
 * - Cache interface 281 ratcatcher_cat_scores: two cat names and scores plus the
 *   hidden credits layer ("Your cat has been" / "Defeated"). Its onload script
 *   (ratcatcher_cat_scores_init) positions it as a right-anchored dodger HUD, so it is
 *   mounted on the gameframe's overlay_hud like the other activity HUDs.
 * - Wiki jingles: Rat Goes Splat (cache 84) on a win, Rat Beats Cat (cache 83) on a
 *   loss. Draws have no documented jingle.
 * - Transcript:Kitten Rat Pits Victory/Loss lines and Wiki Cat's death message.
 * - 2007 RuneScape Help guide quotes the per-kill chat lines ("Your cat scores a
 *   kill." / "Opponent's cat scores a kill.").
 *
 * No live capture exists for the exact result overlay timing. Transcript:Kitten marks
 * only "Come here kitty." as overhead; the victory/loss line and the cat's "Meow!" are
 * chathead dialogue, played immediately on result. The HUD stays for
 * RESULT_DISPLAY_TICKS (30s).
 */
const Common = require("./Common.RatPits");

const RESULT_DISPLAY_TICKS = 50;
const OVERLAY_HUD_UID = (161 << 16) | 8;

const boards = new Map(); // player -> { session, task, resultShown, mount }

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
  const board = { session, task: null, resultShown: false, mount: null };
  boards.set(player, board);
  board.mount = sender.mountSubInterface(OVERLAY_HUD_UID, ids.scores);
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
  if (player?.isRegistered?.()) player.getPacketSender().closeSubInterfaceMount(board.mount);
  return true;
}

function closeAll() {
  for (const player of [...boards.keys()]) closeBoard(player);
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

/** Transcript:Kitten Victory/Loss chathead chain: Player line, then the cat's "Meow!" if alive. */
function playResultDialogue(player, won, coins) {
  const { DialogueChainBuilder, PlayerDialogue, NpcDialogue } = core;
  const chain = new DialogueChainBuilder();
  chain.add(Common.line(new PlayerDialogue(0, won ? Common.MESSAGES.victory(coins) : Common.MESSAGES.loss(coins))));
  const cat = Common.followerCat(player);
  const catNpcId = cat?.npc?.getId?.();
  if (Number.isInteger(catNpcId) && cat?.npc?.isRegistered?.()) {
    chain.add(Common.line(new NpcDialogue(1, catNpcId, Common.MESSAGES.catMeow, cat?.npc?.getDefinition?.()?.getName?.())));
  }
  player.getDialogueManager().startDialogues(chain);
}

function onMatchStarted({ session } = {}) {
  if (!session) return;
  for (const player of session.players) openBoard(player, session);
}

function onKill(event = {}) {
  const { session, player, opponent, score, opponentScore } = event;
  if (!session || !player) return;
  event.handled = true;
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
  payload.handled = true;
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
    if (!Common.freeWindow(player) || !Common.available(player)) continue;
    if (won) {
      player.forceChat?.(Common.MESSAGES.victoryOverhead);
      playResultDialogue(player, true, wonCoins);
    } else if (!lost.has(player)) {
      playResultDialogue(player, false, lostCoins);
    } else {
      // A dead cat has no "Meow!" line, but the player's loss line still plays.
      const { DialogueChainBuilder, PlayerDialogue } = core;
      const chain = new DialogueChainBuilder();
      chain.add(Common.line(new PlayerDialogue(0, Common.MESSAGES.loss(lostCoins))));
      player.getDialogueManager().startDialogues(chain);
    }
  }
}

function redraw({ player }) {
  const board = boards.get(player);
  if (!board || !player.isRegistered()) return;
  const { session, resultShown } = board;
  const sender = player.getPacketSender();
  // Another overlay that took the place keeps it.
  if (sender.getSubInterfaceAt(OVERLAY_HUD_UID) !== board.mount) return;
  board.mount = sender.mountSubInterface(OVERLAY_HUD_UID, ids.scores);
  renderScores(player, session);
  if (resultShown) showCredits(player, session.players[session.settlement.winner] === player);
  else sender.sendInterfaceDisplayState(Common.uid(ids.scores, ids.scoresComponents.creditsLayer), true);
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  ids = Common.cacheIds();
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("ratpits:match-started", onMatchStarted);
  api.onCustomEvent("ratpits:kill", onKill);
  api.onCustomEvent("ratpits:match-ended", onMatchEnded);
}

module.exports = {
  RESULT_DISPLAY_TICKS,
  attach,
  openBoard,
  closeBoard,
  closeAll,
  renderScores,
  playResultDialogue,
  onMatchStarted,
  onKill,
  onMatchEnded,
  _test: { boards },
};
