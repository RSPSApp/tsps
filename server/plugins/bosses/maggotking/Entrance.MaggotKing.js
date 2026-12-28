"use strict";

const Common = require("./Common.MaggotKing");
const Instance = require("./Instance.MaggotKing");

const EXIT_ID = Common.data.exit.id; // cache loc 61049 darkwood_tree_doorway01_exit, Exit / Quick-exit in the lair
const EXIT_APPROACH_TILES = 8;
const NO_ACCESS = "You need to complete The Blood Moon Rises to enter the Maggot King's lair.";

function entranceId() { return Common.core().ObjectIdentifiers.DARKWOOD_TREES_4; }

function enterLair({ player, objectId }) {
  if (objectId !== entranceId()) return false;
  if (!Common.questComplete(player)) {
    player.sendMessage(NO_ACCESS);
    return true;
  }
  if (Instance.enter(player)) return true;
  player.sendMessage("You cannot enter the Maggot King's lair right now.");
  return true;
}

/** Leaving through the lair's own Darkwood trees (map loc 61049): fade out, move outside, fade back. */
function exitLair({ player, object, objectId }) {
  if (objectId !== EXIT_ID) return false;
  const session = Instance.sessionOf(player);
  if (!session) return false;
  if (object?.getPrivateArea?.() && object.getPrivateArea() !== session.area) return false;
  session.leaveThroughExit();
  return true;
}

/**
 * The lair's tree stands five rows beyond the arena floor, behind rock the player cannot walk to. The
 * live recording shows the exit used from the arrival tile with no walking (the first live run's exit
 * click, five tiles away, answered on the click tick), so the tree is operated from range. The range
 * is an estimate: the only sample is five tiles.
 */
function approachExit(event) {
  if (event.objectId !== EXIT_ID || !Instance.sessionOf(event.player)) return;
  event.approachRange = EXIT_APPROACH_TILES;
}

function recoverOnLogin({ player }) {
  if (!player.getAttribute(Instance.INSTANCE_ATTRIBUTE)) return;
  player.setAttribute(Instance.INSTANCE_ATTRIBUTE, null);
  player.moveTo(Common.loc(Common.data.outside));
}

function attach(api) {
  Common.init(api);
  api.persistAttribute(Instance.INSTANCE_ATTRIBUTE, false, { boundToPlace: true });
  api.persistAttribute(Instance.ENTERED_ATTRIBUTE, false);
  api.onObjectInteraction("Darkwood trees", { Enter: enterLair, Exit: exitLair, "Quick-exit": exitLair });
  api.onObjectRoute(approachExit);
  api.onPlayerLogin(recoverOnLogin);
  api.onPlayerLogin(Instance.restoreScoreboard);
  api.onNpcDeathAnimation(Instance.onBossDeathAnimation);
  api.onPlayerLogout(Instance.closeOnLeave);
  api.onPlayerDisconnect(Instance.closeOnLeave);
  api.onNpcDeath(Instance.onBossDeath);
  api.onCustomEvent("npc-drops:claim", Instance.claimBossDrops);
  api.onCustomEvent("npc-drops:location", Instance.keyInArena);
}

module.exports = { attach, enterLair, exitLair, approachExit, EXIT_APPROACH_TILES, recoverOnLogin, NO_ACCESS, EXIT_ID };
