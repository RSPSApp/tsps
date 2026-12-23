/**
 * The two ways the Cloister Bell wakes the Guardians, by ticks from the bell (_bell in the data):
 * - Quick-start: the player is held for 2 ticks, with nothing shown; then both stand where their
 *   statues stood, and come for the player from there;
 * - Ring: the entrance is played out. The player is held with the bell's message up, the camera
 *   goes to the roof's far side, the gargoyles appear beyond their plinths, fly and leap onto them,
 *   and the player is let go as they turn to fight.
 * What the player clicks while held does nothing, up to and on the tick the hold ends, but a prayer:
 * that is switched as it ends, and the first one takes Ring's message down.
 */
const Common = require("./Common.GrotesqueGuardians");

const CYCLES_PER_TICK = 30;
const FOV_CLAMP = "fov_clamp";
const PRAYER_BOOK = "prayerbook";
const PRAYER_ORBS = ["orbs:prayerbutton", "orbs_nomap:prayerbutton", "orbs_osm:prayerbutton"];
const HELD_INTERFACES = ["inventory", "wornitems", "magic_spellbook"];

/** The players held: the roof, Ring's entrance or not, its message still up, the hold over this tick, and the prayer clicks kept for then. */
const held = new Map();

/** A gargoyle beyond its plinth, turned toward it: nobody's to attack, and staying there. */
function perch(npc, dawn, instant = true) {
  const { Animation, Direction } = Common.core;
  const { arena } = Common.data.echo;
  const { seqs } = Common.echoIds;
  npc.setUntargetable?.(true);
  npc.getMovementQueue?.().setBlockMovement?.(true);
  // Added already turned toward their perch (live's spawn angle), then held at the recorded angle.
  npc.setFace?.(Direction[dawn ? arena.dawnSpawnFace : arena.dndSpawnFace]);
  npc.setFaceAngle?.(dawn ? arena.dawnFaceAngle : arena.dndFaceAngle, instant);
  npc.performAnimation(new Animation(dawn ? seqs.dawnSpawn : seqs.dndSpawn));
}

/**
 * Onto its plinth. Live moves them a tile a tick without the jump flag (to the tile beside the
 * plinth they were added on) while the jump or flight plays. That sequence delays a walk until it
 * ends, so clients that queue those moves as walks hold them on the plinth and the jump lands
 * inside it. One exact move over the same ticks carries them off it as the sequence plays, at
 * their angle.
 */
function land(npc, dawn) {
  const { Animation } = Common.core;
  const { arena } = Common.data.echo;
  const { seqs } = Common.echoIds;
  npc.performAnimation(new Animation(dawn ? seqs.dawnFly : seqs.dndJump));
  const to = npc.getLocation().transform((dawn ? -1 : 1) * arena.perchSteps, 0);
  if (npc.exactMove) {
    npc.exactMove(to, { endCycles: arena.perchSteps * CYCLES_PER_TICK, angle: dawn ? arena.dawnFaceAngle : arena.dndFaceAngle });
  } else {
    npc.moveTo(to);
  }
}

/** Rings the bell for `roof`; `quick` for Quick-start. */
function wake(roof, quick) {
  roof.waking = true;
  const { data } = Common;
  const at = (ticks, action) => Common.later(ticks, () => {
    if (!roof.waking || roof.area.isDestroyed?.() === true || !roof.players().length) return;
    action();
  });
  if (quick) {
    hold(roof, data.bell.quick.standTicks);
    at(data.bell.quick.standTicks, () => {
      letGo(roof);
      roof.standGuardians();
      roof.start(data.bell.quick);
    });
    return;
  }
  const { ring } = data.bell;
  hold(roof, ring.freeTicks);
  showEntrance(roof.player);
  at(ring.cameraTicks, () => {
    roof.tempest = true;
    camera(roof.player);
  });
  at(ring.appearTicks, () => roof.perchGuardians());
  at(ring.landTicks, () => {
    land(roof.dusk, false);
    land(roof.dawn, true);
  });
  at(ring.formTicks, () => roof.formGuardians());
  // Their target from here on keeps them turned to the player; neither walks nor attacks before the fight.
  at(ring.turnTicks, () => {
    for (const npc of [roof.dusk, roof.dawn]) {
      npc.setFaceAngle(null);
      npc.setUntargetable(false);
      npc.getCombat().setAttackDelay(ring.freeTicks);
      npc.getCombat().attack(roof.player);
    }
  });
  at(ring.freeTicks, () => {
    letGo(roof);
    roof.start(ring);
  });
}

function camera(player) {
  const { move, look } = Common.data.bell.ring.camera;
  const sender = player.getPacketSender();
  sender.sendCameraMoveTo(...move.tile, move.height, { rate: move.rate, rate2: move.rate2 });
  sender.sendCameraLookAt(...look.tile, look.height, { rate: look.rate, rate2: look.rate2 });
}

// --- The player held

function fovClamp(player, value) {
  player.getPacketSender().sendVarbit(Common.core.CacheDefinitions.getVarbitId(FOV_CLAMP), value);
}

function hold(roof, ticks) {
  const { player } = roof;
  held.set(player, { roof, entrance: false, message: false, over: false, prayers: [] });
  player.getMovementQueue().reset().setBlockMovement(true);
  player.getCombat().holdFullStall(true);
  player.delayFor(ticks);
}

/** Ring's view and message, which has nothing to continue. */
function showEntrance(player) {
  const { ActionDialogue, DialogueChainBuilder, StatementDialogue } = Common.core;
  Object.assign(held.get(player), { entrance: true, message: true });
  // Before the box, as recorded: the client sizes the view for the clamp as the box opens and closes.
  fovClamp(player, 1);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ActionDialogue(0, { execute: () => StatementDialogue.send(player, Common.message("ring"), false) }, true),
  ));
}

function closeMessage(player, hold) {
  if (!hold.message) return;
  hold.message = false;
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
}

/** The hold ends this tick, once the player's clicks of the tick are in: live drops those too (freeHeld). */
function letGo(roof) {
  const hold = held.get(roof.player);
  if (hold?.roof === roof) hold.over = true;
}

function freeHeld({ player }) {
  const hold = held.get(player);
  if (hold?.over) release(hold.roof);
}

/** The hold over, or the roof left during it: the player and the camera are their own again. */
function release(roof) {
  const { player } = roof;
  const hold = held.get(player);
  if (hold?.roof !== roof) return;
  held.delete(player);
  player.getMovementQueue().setBlockMovement(false);
  player.getCombat().releaseFullStall();
  player.endDelay();
  if (hold.entrance) {
    fovClamp(player, 0);
    player.getPacketSender().sendCameraReset();
    closeMessage(player, hold);
  }
  if (player.isRegistered() && !player.isLoggingOut() && player.getHitpoints() > 0) hold.prayers.forEach((packet) => pray(player, packet));
}

/** A click on a prayer or the quick-prayer orb, as the network layer handles it. */
function pray(player, packet) {
  const { groupId, childId, slot } = packet;
  if (player.getQuickPrayers().handleWidgetAction(groupId, childId, button(packet), slot)) return;
  if (groupId === Common.core.CacheDefinitions.getInterfaceId(PRAYER_BOOK)) Common.core.PrayerHandler.togglePrayer(player, childId);
}

function button({ buttonNum, opId }) {
  return buttonNum ?? opId ?? 1;
}

let ids = null;
/** Prayer clicks wait for the hold's end; the inventory's, worn items' and spells' are dropped. */
function holdButtons(event) {
  const { player, packet } = event;
  const hold = held.get(player);
  if (!packet || !hold) return;
  const cache = Common.core.CacheDefinitions;
  ids ??= {
    groups: new Set(HELD_INTERFACES.map((name) => cache.getInterfaceId(name))),
    book: cache.getInterfaceId(PRAYER_BOOK),
    orbs: new Set(PRAYER_ORBS.map((name) => cache.getComponentId(name)).filter(Number.isInteger)),
  };
  const prayer = packet.groupId === ids.book || (ids.orbs.has(packet.widgetId) && button(packet) === 1);
  if (prayer) {
    hold.prayers.push(packet);
    closeMessage(player, hold);
  }
  if (prayer || ids.groups.has(packet.groupId)) event.handled = true;
}

/** The message stays up: closing it does not end the entrance. */
function holdBox(event) {
  if (held.get(event.player)?.message) event.handled = true;
}

function isHeld(player) {
  return held.has(player);
}

function attach(api) {
  api.onCustomEvent("player:widget-action", holdButtons);
  api.onCustomEvent("interface:close", holdBox);
  api.onPlayerProcess(freeHeld);
}

module.exports = { attach, wake, release, isHeld, perch, land };
