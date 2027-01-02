"use strict";

/**
 * The lobby under the Colosseum: the way down from Civitas illa Fortis and back up, Minimus,
 * the Glory-locked bank chest and the tunnel into the arena.
 *
 * Capture:
 * - The city entrance (50749) fades out and puts you in the lobby two ticks later.
 * - The tunnel (50751) before Minimus's introduction plays his "Oi! Where d'you think you're
 *   going?" line. The introduction sets varbit 9807 and ends on his question menu.
 * - The bank chest without enough Glory plays his "Oi, get yer hands off that!" line and "You
 *   do not have enough Glory to use that.". The Wiki puts the chest at Brawler, 2,000 Glory.
 * - The tunnel's warning box and "Are you sure you wish to enter the Fortis Colosseum?".
 *   Its "don't ask again" answer skips both next time.
 */

const Shared = require("./Shared.Colosseum");
const Run = require("./Run.Colosseum");
const { died } = require("../../world/Landing");

const LOBBY_STAIRS_ID = 50750;
const TUNNEL_ID = 50751;
const ENTRY_WARNING = "You are about to enter the Fortis Colosseum. Within, you will face<br>multiple waves of "
  + "<col=b30000>deadly foes</col>. Dying at any point is <col=b30000>not considered a<br><col=b30000>safe death"
  + "</col>. Apart from between waves, there is no exit within the<br>Colosseum, but teleporting out is allowed.";

function hadIntro(player) {
  return player.getAttribute(Shared.ATTR.INTRO) === true;
}

function syncIntro(player) {
  player.getPacketSender().sendVarbit(Shared.VARBIT.INTRO, hadIntro(player) ? 1 : 0);
}

function syncIntroOnLogin({ player }) {
  syncIntro(player);
}

function syncGloryOnLogin({ player }) {
  Shared.syncGlory(player);
}

function goDown({ player }) {
  Shared.fadeMove(player, () => died(player) || player.moveTo(Shared.loc(Shared.LOBBY)));
  return true;
}

function goUp(event) {
  if (event.objectId !== LOBBY_STAIRS_ID) return false;
  Shared.fadeMove(event.player, () => died(event.player) || event.player.moveTo(Shared.loc(Shared.CITY)));
  return true;
}

/**
 * Into the arena. A league character carrying the Varlamore echo orb is asked first ("echo-boss:entry"); No (or an Echo's
 * own Yes, which brings its `echoToken`) goes on to `enter`.
 */
function entryRefused(player) {
  // `colosseum:enter` { player, refused }: asked on the warning's "Yes" too (Deadman: the skulled).
  const request = { player, refused: false };
  Shared.api().emitCustomEvent("colosseum:enter", request);
  return request.refused;
}

function enterArena(player, { echoToken = null, asked = false } = {}) {
  if (Run.runOf(player)) return;
  if (entryRefused(player)) return;
  if (!echoToken && !asked) {
    const entry = { player, boss: "sol-heredit", enter: () => enterArena(player, { asked: true }), handled: false };
    Shared.api().emitCustomEvent("echo-boss:entry", entry);
    if (entry.handled) return;
  }
  // Capture (R1 t11): the entrance click sets the busy lock, which the arrival walk only
  // clears when Minimus finishes his greeting.
  player.getPacketSender().setBusyModal(true);
  player.setAttribute(Shared.ATTR.ENTERING, true);
  Shared.fadeMove(player, () => {
    player.setAttribute(Shared.ATTR.ENTERING, false);
    if (died(player)) return player.getPacketSender().setBusyModal(false);
    Run.start(player, { echoToken });
  }, Shared.ARENA_FADE_CLOSE_TICKS);
}

function confirmEntry(player) {
  Shared.options(player, "Are you sure you wish to enter the Fortis Colosseum?",
    "Yes, I understand the risks.", () => enterArena(player),
    "Yes, and don't ask again.", () => {
      if (entryRefused(player)) return; // a refused answer changes nothing
      player.setAttribute(Shared.ATTR.NO_WARNING, true);
      enterArena(player);
    },
    "No.", () => {});
}

function tunnel(event) {
  if (event.objectId !== TUNNEL_ID) return false;
  const { player } = event;
  if (!hadIntro(player)) {
    Shared.minimusSays(player, "attempting-to-enter-the-arena-before-talking-to-minimus");
    return true;
  }
  if (player.getAttribute(Shared.ATTR.NO_WARNING) === true) {
    enterArena(player);
    return true;
  }
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, ENTRY_WARNING),
    new ActionDialogue(1, { execute: () => confirmEntry(player) }),
  ));
  return true;
}

/** Brawlers and up may bank here; everyone else gets told off (the bank plugin opens it otherwise). */
function bankChest(event) {
  if (event.objectId !== Shared.OBJECT.BANK_CHEST || Shared.gloryOf(event.player) >= Shared.BANK_GLORY) return false;
  Shared.minimusSays(event.player, "attempting-to-use-the-bank-chest-without-enough-glory");
  return true;
}

function gateBankChest(event) {
  const option = event.definition?.getInteractions?.()?.[event.clickType - 1];
  if ((option === "Use" || option === "Collect") && bankChest(event)) event.handled = true;
}

/** "bank:booth-closed": an item used on the chest gets the same words (rsprox 237/04108 tick 266). */
function refuseItems(request) {
  if (request.item && bankChest(request)) request.closed = request.answered = true;
}

/** Minimus's first talk is his introduction (and lets you through the tunnel). */
function minimusVariant({ player, npcId }) {
  if (npcId !== Shared.NPC.MINIMUS_LOBBY || hadIntro(player)) return null;
  player.setAttribute(Shared.ATTR.INTRO, true);
  syncIntro(player);
  return "first-time-dialogue";
}

const HARMINIA_CHAMPION_VARIANT =
  "standard-dialogue-initial-dialogue-after-achieving-champion-rank-or-higher-in-the-fortis-colosseum";
const CHAMPION_GLORY = Shared.RANKS.find(([, title]) => title === "Champion")?.[0] ?? 16000;
const GRAND_CHAMPION_GLORY = Shared.RANKS.find(([, title]) => title === "Grand Champion")?.[0] ?? 20000;

/** From Champion rank on, Harminia greets the contender instead of the farming menu (Transcript:Harminia).
 * The greeting is her initial conversation: once finished, later talks return to the menu. */
function harminiaVariant({ player, npcId }) {
  if (npcId !== Shared.NPC.HARMINIA || !player || Shared.gloryOf(player) < CHAMPION_GLORY) return null;
  if (player.getAttribute(Shared.ATTR.HARMINIA_GREETED) === true) return null;
  return HARMINIA_CHAMPION_VARIANT;
}

/** The greeting is finished when its closing line plays (either title branch ends with it). */
function harminiaGreeted(event) {
  if (!event.player || (event.npcId !== Shared.NPC.HARMINIA && event.playing?.page !== "Harminia")) return;
  if (String(event.text ?? "").startsWith("Best of luck on your journey")) {
    event.player.setAttribute(Shared.ATTR.HARMINIA_GREETED, true);
  }
}

/** Her two rank branches inside that talk. */
function harminiaRankCondition({ player, text }) {
  if (!player) return null;
  const glory = Shared.gloryOf(player);
  if (text === "If the player has achieved Champion rank but not Grand Champion rank:") {
    return glory >= CHAMPION_GLORY && glory < GRAND_CHAMPION_GLORY;
  }
  if (text === "If the player has achieved Grand Champion rank:") return glory >= GRAND_CHAMPION_GLORY;
  return null;
}

/** The transcript's "[rank]" is the player's Glory title. */
function fillRank(request) {
  if (request.npcId !== Shared.NPC.MINIMUS_LOBBY && request.npcId !== Shared.NPC.MINIMUS_ARENA) return;
  if (typeof request.text === "string" && request.text.includes("[rank]")) {
    request.text = request.text.replaceAll("[rank]", Shared.rankOf(request.player));
  }
}

/**
 * Whether the player has reached a Glory title, for other plugins (the ring of dueling's
 * Fortis Colosseum teleport needs Hero). Titles come from the best Glory, so they stay earned.
 */
function answerHasRank(request) {
  const required = Shared.RANKS.find(([, title]) => title === request.rank)?.[0];
  if (required !== undefined && request.player) request.reached = Shared.gloryOf(request.player) >= required;
}

module.exports = function registerColosseumLobby(api) {
  Shared.bind(api);
  api.persistAttribute(Shared.ATTR.INTRO);
  api.persistAttribute(Shared.ATTR.HARMINIA_GREETED, false);
  api.persistAttribute(Shared.ATTR.GLORY);
  api.persistAttribute(Shared.ATTR.NO_WARNING);
  api.onObjectInteraction(Shared.OBJECT.CITY_ENTRANCE, { Enter: goDown });
  api.onObjectInteraction(Shared.OBJECT.LOBBY_STAIRS, { Exit: goUp });
  api.onObjectInteraction(Shared.OBJECT.TUNNEL, { Enter: tunnel });
  // Ahead of the generic bank and collection-box handlers, which would otherwise answer first.
  api.onBeforeObjectInteraction(gateBankChest);
  api.onCustomEvent("bank:booth-closed", refuseItems);
  api.onNpcDialogueVariant(minimusVariant);
  api.onNpcDialogueVariant(harminiaVariant);
  api.onNpcDialogueCondition?.(harminiaRankCondition);
  api.onCustomEvent("npc-dialogue:line", fillRank);
  api.onCustomEvent("npc-dialogue:line", harminiaGreeted);
  api.onCustomEvent("colosseum:has-rank", answerHasRank);
  api.onPlayerLogin(syncIntroOnLogin);
  api.onPlayerLogin(syncGloryOnLogin);
};

module.exports.tunnel = tunnel;
module.exports.enterArena = enterArena;
module.exports.bankChest = bankChest;
module.exports.minimusVariant = minimusVariant;
module.exports.answerHasRank = answerHasRank;
