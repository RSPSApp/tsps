"use strict";

/**
 * The trawler docked at Port Khazard (Wiki: Fishing Trawler): its deck is the waiting area.
 * Murphy calls out every 16 ticks from the first tick after boarding. Six intervals later
 * the trawler sails with eligible passengers. Only one trawler is at sea per world: while it is out, players wait
 * aboard and the countdown starts again when it is back. Sailing destroys any catch a player
 * left uncollected in the net, as the Wiki warns.
 */

const Shared = require("./Shared.FishingTrawler");
const Notice = require("./Notice.FishingTrawler");
const Sea = require("./Sea.FishingTrawler");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");

const { gone } = require("../../world/ScopedTalks");

const MAIN_MODAL = (161 << 16) | 16;
const lobby = { area: null, departAt: null, task: null };

function waiting() {
  return lobby.area ? lobby.area.getPlayers().filter(isCurrentParticipant) : [];
}

function now() {
  return Shared.core().World.getProcessCycle();
}

/** Both rev 243 departures (82b648e3 t1809 and f918e129 t1909) count from the first call. */
function announce(aboard, left) {
  const { departTicks, callTicks } = Shared.DATA.timing;
  if (left <= 0 || left % callTicks !== 0) return;
  const first = left === departTicks;
  const seconds = left / callTicks * 10;
  const time = first ? "1 minute" : seconds + " seconds";
  const murphy = lobby.area.getNpcs().find((npc) =>
    npc.getId() === Shared.core().NpcIdentifiers.MURPHY_5 && npc.isRegistered()
    && !npc.getPrivateArea?.() && Shared.inBounds(Shared.DATA.lobby.bounds, npc.getLocation()));
  murphy?.forceChat(Shared.message("shipLeaves", { time }));

  // The 50 and 40 second warnings are overhead only.
  if (!first && seconds > 30) return;
  const line = Shared.message("departIn", { time });
  for (const player of aboard) {
    player.sendMessage(line);
    if (first) Notice.show(player, line);
  }
}

function resetCountdown() {
  Notice.closeAll();
  lobby.task?.stop();
  lobby.task = null;
  lobby.departAt = null;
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
  if (aboard.length === 0 || Sea.atSea()) {
    resetCountdown();
    return false;
  }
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
  // The journey opens in the main slot. Leave its current owner and any pending catch alone.
  const participants = [...new Set(players)].filter(player =>
    isCurrentParticipant(player) && !player.getPacketSender?.()?.getSubInterfaceAt(MAIN_MODAL));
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
      if (Sea.atSea()) mobile.sendMessage(Shared.message("boardBusy"));
      else ensureTicking();
    }

    postLeave(mobile) {
      if (!mobile.isPlayer?.()) return;
      Notice.close(mobile);
      // Even a new arrival in the same cycle must get a full wait after the last player leaves.
      if (this.getPlayers().length === 0) resetCountdown();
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
