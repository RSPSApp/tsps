"use strict";

/**
 * The trawler docked at Port Khazard (Wiki: Fishing Trawler): its deck is the waiting area.
 * Murphy calls out every 16 ticks from the first tick after boarding, on the deck and on the pier. Six intervals
 * later the trawler sails with eligible passengers. Only one trawler is at sea per world: while it is out, players
 * are told so the tick after they board, may wait aboard, and the countdown starts again when it is back. Sailing
 * destroys any catch a player left uncollected in the net, as the Wiki warns.
 */

const Shared = require("./Shared.FishingTrawler");
const Notice = require("./Notice.FishingTrawler");
const Sea = require("./Sea.FishingTrawler");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");

const { gone } = require("../../world/ScopedTalks");

/**
 * `untold`: passengers who boarded while a trip was out and have yet to be told.
 * `said`: each Murphy's last overhead line and its tick, until the next tick.
 */
const lobby = { area: null, departAt: null, task: null, untold: new Set(), said: new Map() };

function waiting() {
  return lobby.area ? lobby.area.getPlayers().filter(isCurrentParticipant) : [];
}

function now() {
  return Shared.core().World.getProcessCycle();
}

/**
 * This Murphy says it overhead, this tick only. He is looked up in the world: until his first turn with a player near,
 * the deck does not list him.
 */
function call(id, line) {
  Shared.core().World.getNpcs().forEach((npc) => {
    if (npc.getId() !== id || !npc.isRegistered() || npc.getPrivateArea?.()) return;
    npc.forceChat(line);
    lobby.said.set(npc, { line, at: now() });
  });
  Shared.later(1, () => unsay((at) => at !== now()));
}

/**
 * Takes back the lines still waiting to be seen. A Murphy takes no turn without a player on his plane near him, so a line
 * he said as the last one went would greet whoever comes next, with a count long over.
 */
function unsay(which) {
  for (const [npc, { line, at }] of lobby.said) {
    if (!which(at)) continue;
    lobby.said.delete(npc);
    if (npc.getForcedChat() === line) npc.setForcedChat(null);
  }
}

function callAshore(line) {
  call(Shared.core().NpcIdentifiers.MURPHY, line);
}

/** Both rev 243 departures (82b648e3 t1809 and f918e129 t1909) count from the first call. */
function announce(aboard, left) {
  const { departTicks, callTicks } = Shared.DATA.timing;
  if (left <= 0 || left % callTicks !== 0) return;
  const first = left === departTicks;
  const seconds = left / callTicks * 10;
  const time = first ? "1 minute" : seconds + " seconds";
  const shipLeaves = Shared.message("shipLeaves", { time });
  call(Shared.core().NpcIdentifiers.MURPHY_5, shipLeaves);
  callAshore(shipLeaves);

  // The 50 and 40 second warnings are overhead only.
  if (!first && seconds > 30) return;
  const line = Shared.message("departIn", { time });
  for (const player of aboard) {
    player.sendMessage(line);
    if (first) Notice.show(player, line, Shared.message("teamReminder"));
  }
}

function resetCountdown() {
  Notice.closeAll();
  lobby.task?.stop();
  lobby.task = null;
  // A count that ends on the tick of a call takes that call with it.
  if (lobby.departAt !== null) unsay(() => true);
  lobby.departAt = null;
}

/** The trip a passenger boarded during: a line in the chat and, with nothing else open, in a box. */
function tellTripOut(aboard) {
  const line = Shared.message("boardBusy");
  for (const player of aboard) {
    if (!lobby.untold.has(player)) continue;
    player.sendMessage(line);
    Notice.show(player, line, Shared.message("boardBusyRetry"));
  }
  lobby.untold.clear();
}

/** The last passenger left before it sailed: the Murphy on the pier says so (Wiki, Transcript:Murphy). Silent before the first call. */
function callOff() {
  const counting = lobby.departAt !== null;
  resetCountdown();
  if (counting) callAshore(Shared.message("notGoing"));
}

function shutdown(event) {
  // A graceful stop can fail. Its game loop resumes with the same passengers and deadline.
  if (event?.stopCalledOff || Shared.core().Server?.isShuttingDown()) return;
  resetCountdown();
}

function ensureTicking() {
  if (lobby.task) return;
  lobby.task = Shared.everyTick(tickLobby);
}

/** Once a tick while anyone waits: sail when the countdown runs out and the sea is clear. */
function tickLobby() {
  Notice.check();
  const aboard = waiting();
  if (aboard.length === 0) {
    callOff();
    return false;
  }
  if (Sea.atSea()) {
    tellTripOut(aboard);
    if (Notice.any()) return true;
    resetCountdown();
    return false;
  }
  lobby.untold.clear();
  const cycle = now();
  lobby.departAt ??= (cycle + Shared.DATA.timing.departTicks) & 0x7fffffff;
  // World wraps its process cycle at 31 bits. A past deadline still sails on the next tick.
  const left = (lobby.departAt - cycle) << 1 >> 1;
  if (left > 0) {
    announce(aboard, left);
    return true;
  }
  lobby.departAt = null;
  Notice.closeAll();
  depart(aboard);
  return true;
}

function depart(players) {
  // Everyone aboard sails, whatever window they have open: the journey takes its place.
  const participants = [...new Set(players)].filter(isCurrentParticipant);
  if (participants.length === 0) return;
  for (const player of participants) {
    if (player.getAttribute(Shared.REWARD_ATTRIBUTE)) {
      player.setAttribute(Shared.REWARD_ATTRIBUTE, null);
      player.sendMessage(Shared.message("destroyedReward"));
    }
  }
  const voyage = Sea.launch(participants);
  if (!voyage) return;
  for (const player of participants) {
    Shared.api().emitCustomEvent("diary:task", {
      player,
      diary: "ardougne",
      task: "go-out-fishing-on-the-fishing-trawler",
    });
  }
}

function isCurrentParticipant(player) {
  if (!player || player.getPrivateArea?.() !== null) return false;
  if (gone(player) || player.isLeavingWorld?.()) return false;
  const location = player.getLocation?.();
  return Boolean(location && Shared.inBounds(Shared.DATA.lobby.bounds, location));
}

/** The sea is clear again: anyone still waiting gets a fresh countdown. */
function onVoyageOver() {
  if (waiting().length > 0) ensureTicking();
}

function createArea() {
  const { Area, Boundary } = Shared.core();
  const [minX, maxX, minY, maxY, z] = Shared.DATA.lobby.bounds;
  class TrawlerDeck extends Area {
    constructor() {
      super([new Boundary(minX, maxX, minY, maxY, z)]);
    }

    /** Wiki (Fishing Trawler): most pets are hidden aboard; Chaos Elemental Jr. is not. */
    hidesFollowers(player, petNpcId) {
      return Shared.hidesPet(petNpcId);
    }

    followerRefusal = Shared.FOLLOWER_LINE;

    getName() {
      return "Fishing Trawler (deck)";
    }

    postEnter(mobile) {
      if (!mobile.isPlayer?.()) return;
      // Boarding warns that sailing throws a waiting catch back (Wiki).
      if (mobile.getAttribute(Shared.REWARD_ATTRIBUTE)) mobile.sendMessage(Shared.message("rewardWaiting"));
      if (Sea.atSea()) lobby.untold.add(mobile);
      ensureTicking();
    }

    postLeave(mobile) {
      if (!mobile.isPlayer?.()) return;
      Notice.close(mobile);
      lobby.untold.delete(mobile);
      // Even a new arrival in the same cycle must get a full wait after the last player leaves.
      if (this.getPlayers().length === 0) callOff();
    }

    process(mobile) {
      // Re-arm after a cancelled move or failed departure without making a global player hook.
      if (!lobby.task && mobile.isPlayer?.() && !Sea.atSea() && isCurrentParticipant(mobile)) ensureTicking();
    }

    canAttack() {
      return false;
    }
  }
  return new TrawlerDeck();
}

/** Why the player's pet keeps them ashore, or null. */
function petRefusal(player) {
  if (HiddenPets.refuses(Shared.api(), player)) return HiddenPets.catFollows(player) ? Shared.CAT_LINE : Shared.FOLLOWING_LINE;
  if (HiddenPets.carried(Shared.api(), player)) return HiddenPets.catCarried(Shared.api(), player) ? Shared.CAT_LINE : Shared.FOLLOWER_LINE;
  return null;
}

/** "ladders:climb": the gangplank up to the deck. The way off it (GANGPLANK_18) is always open. */
function claimGangplank(request) {
  if (request.objectId !== Shared.core().ObjectIdentifiers.GANGPLANK_17) return;
  const refusal = petRefusal(request.player);
  if (!refusal) return;
  request.handled = true;
  request.player.sendMessage(refusal);
}

function attachLobby(api) {
  Shared.bind(api);
  api.onCustomEvent("ladders:climb", claimGangplank);
  api.onServerShutdown(shutdown);
  Notice.attach(api);
  lobby.area = createArea();
  api.registerArea(lobby.area);
  Sea.onOver(onVoyageOver);
}

module.exports = { attachLobby, lobby, waiting, tickLobby, depart, onVoyageOver };
