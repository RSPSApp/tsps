"use strict";

const { taken } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const CHAT = (162 << 16) | 568;
const BUSY = 12393;
const CONTINUE = new Map([[217, 5], [231, 5], [229, 4], [193, 0]]);
const active = new Map();
// A queued packet can outlive both the line and its watcher. A mount is retired
// as soon as it is no longer the live chatbox, even within the same turn.
const mounts = new WeakMap();
let core;

function absent(player) {
  return gone(player) || player.isLeavingWorld?.();
}

// A window opened beside a scene does not interrupt it: a scene is known by its own chatbox or trip. Nor does an item
// that holds the player for a few ticks (a swung bullroarer, a read dossier, a buried corpse).
function capture(player) {
  return {
    player, serial: player.getTeleportSerial(), starts: player.getTeleportStarts(),
    force: player.getForceMovementGeneration(),
  };
}

function uninterrupted(state) {
  const { player } = state;
  return state.serial === player.getTeleportSerial() && state.starts === player.getTeleportStarts()
    && state.force === player.getForceMovementGeneration();
}

/** A talk or a crossing ends with a step. A prayer holds the player, and goes on if something else moves them. */
function stayed(scene) {
  return (scene.prayer || scene.tile.equals(scene.player.getLocation())) && uninterrupted(scene);
}

function current(scene) {
  const { player } = scene;
  const sender = player.getPacketSender();
  if (scene.trip) {
    const force = player.getForceMovement();
    // Another obstacle or trip that took the player over ends this one.
    return player.getAttribute("agility.obstacle") === scene.trip && stayed(scene) && !player.isLeavingWorld?.() && (force && force === scene.jump ? !taken(player) : !gone(player));
  }
  if (active.get(player) !== scene || absent(player) || !stayed(scene)) return false;
  // Nothing in the chatbox ends a chant: not its box closed (food, the run orb, Escape), nor another box in its place.
  if (scene.chant) return true;
  if (sender.hasInputPrompt()) return false;
  const mount = sender.getSubInterfaceAt(CHAT);
  if (scene.menu) return player.getCreationMenu() === scene.menu && mount === scene.mount;
  if (sender.getChatboxOwner() !== scene || mount?.groupId !== sender.getChatboxGroupId()) return false;
  const manager = player.getDialogueManager();
  if (scene.chain && manager.getOwner() !== scene) return false;
  // A new line has a new mount. Play redraws the same line before gameframe:ready.
  if (scene.entry !== manager.getCurrent()) remember(scene);
  return manager.getCurrent() instanceof core.OptionDialogue || scene.mount === mount;
}

function remember(scene) {
  scene.entry = scene.player.getDialogueManager().getCurrent();
  scene.mount = scene.player.getPacketSender().getSubInterfaceAt(CHAT);
  if (scene.mount && scene.mount.groupId !== 219) mounts.set(scene.mount, { scene, entry: scene.entry });
}

function redraw({ player }) {
  const scene = active.get(player);
  if (scene?.chain && player.getPacketSender().getChatboxOwner() === scene) remember(scene);
}

/** Keeps the player in place for a chant, whose box stays up (server/docs/dialogue-click-close.md, "Held boxes"). */
function hold(scene) {
  const movement = scene.player.getMovementQueue();
  // An item that holds the player keeps its own hold. The chant takes over once that is released.
  if (movement.isMovementBlocked()) return;
  movement.setBlockMovement(true).reset();
  scene.hold = movement.getBlockMovementGeneration();
}

function release(scene) {
  const movement = scene.player.getMovementQueue();
  if (scene.hold !== undefined && scene.hold === movement.getBlockMovementGeneration()) movement.setBlockMovement(false);
  scene.hold = undefined;
}

function claim(scene) {
  const sender = scene.player.getPacketSender();
  if (sender.getBusyWrites() !== scene.initial || sender.getVarbit(BUSY)) return;
  sender.sendVarbit(BUSY, 1);
  scene.writes = sender.getBusyWrites();
}

function end(scene) {
  const { player } = scene;
  if (active.get(player) !== scene) return;
  active.delete(player);
  scene.watch.stop();
  release(scene);
  if (scene.trip) {
    const force = player.getForceMovement();
    // The runner releases whichever obstacle currently holds the player.
    // A displaced task must stop without releasing its successor.
    if (player.getAttribute("agility.obstacle") !== scene.trip) {
      scene.trip.setRunning(false);
      if (force && force === scene.jump) player.setForceMovement(null);
    } else {
      scene.trip.stop();
      if (force && force !== scene.jump) player.setForceMovement(force);
    }
  }
  const sender = player.getPacketSender();
  if (scene.writes === sender.getBusyWrites()) sender.sendVarbit(BUSY, 0);
  if (scene.menu && player.getCreationMenu() === scene.menu) {
    if (sender.getSubInterfaceAt(CHAT) === scene.mount) sender.closeCreationMenu();
    else player.setCreationMenu(null);
  }
  sender.closeChatboxFor(scene, scene.mount);
  if (player.getDialogueManager().getOwner() === scene) player.getDialogueManager().reset();
  scene.cancelled?.();
}

function cancel({ player }) {
  const scene = active.get(player);
  if (scene) end(scene);
}

/** The level-up box would take the place of the chant's box, or of the quantity menu and end it, so it waits. */
function holdLevelUp(request) {
  if (request.player && active.has(request.player)) request.hold = true;
}

// Only players currently in a conversation, prayer or crossing have a task.
function begin(player, tick) {
  cancel({ player });
  const scene = {
    ...capture(player), tile: player.getLocation().clone(),
    initial: player.getPacketSender().getBusyWrites(), age: 0,
  };
  scene.watch = new (class extends core.Task {
    constructor() { super(1, scene, false); }
    execute() {
      if (!current(scene)) return end(scene);
      if (++scene.age === 1 && !scene.trip) claim(scene);
      if (scene.chant) hold(scene);
      tick?.(scene);
    }
  })();
  active.set(player, scene);
  core.TaskManager.submit(scene.watch);
  return scene;
}

function play(player, chain) {
  const scene = begin(player);
  scene.chain = true;
  // A continuation can open and lose its mount before the next watcher tick.
  for (const entry of chain.getDialogues().values()) {
    if (entry instanceof core.ActionDialogue || entry instanceof core.OptionDialogue) continue;
    const send = entry.send.bind(entry);
    entry.send = target => {
      send(target);
      remember(scene);
    };
  }
  player.getDialogueManager().startDialogues(chain, scene);
  remember(scene);
  return scene;
}

/** Whether the player is praying at a statue, until the cape lands or the quantity menu opens. */
function chanting(player) {
  const scene = active.get(player);
  return !!scene?.chant && current(scene);
}

/** A prayer is over with its result's box: busy goes off on that tick (1a591ab3 t3007, c52b00cf t2508). */
function closed({ player }) {
  const scene = active.get(player);
  if (scene?.done && player.getPacketSender().getChatboxOwner() !== scene) end(scene);
}

/** Another click closes the quantity menu: busy goes off on that tick (c52b00cf t2513). An answer closes it too, and goes on. */
function menuClosed(scene, menu) {
  if (scene.menu !== menu || scene.answering) return;
  scene.menu = null;
  end(scene);
}

function answer(scene, action) {
  const ok = current(scene);
  end(scene);
  if (ok) action();
}

// The pool keeps the message's busy write through landing. A cast starts its own.
function travel(context, steps, scene, landed, cancelled) {
  const { player } = context;
  if (scene && !current(scene)) return end(scene);
  if (ObstacleRunner.isBusy(player) || absent(player)) {
    if (scene) end(scene);
    cancelled?.();
    return;
  }
  if (!scene) scene = begin(player);
  else player.getPacketSender().sendInterfaceRemoval();
  if (scene.writes == null) claim(scene);
  scene.cancelled = cancelled;
  const route = steps.flatMap(step => step.move
    ? [step, { run: () => {
      scene.jump = player.getForceMovement();
      scene.force = player.getForceMovementGeneration();
    } }] : [step]);
  scene.trip = ObstacleRunner.run(context, route, {
    onFinish(completed) {
      if (active.get(player) !== scene) return;
      scene.trip = null;
      if (completed) scene.cancelled = null;
      end(scene);
      if (completed && !absent(player)) landed?.();
    },
  });
  return scene;
}

/**
 * A second Continue in one tick carries the first line's mount: it counts on the same scene's next line if that is the same kind
 * of box. The same line drawn again (Play) takes none.
 */
function nextLine(player, clickedMount) {
  const scene = active.get(player), shown = mounts.get(clickedMount);
  return !!scene?.chain && shown?.scene === scene && current(scene)
    && scene.entry !== shown.entry && scene.mount?.groupId === clickedMount.groupId;
}

function beforeReply(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
  const sender = player.getPacketSender();
  const spoken = nextLine(player, clickedMount);
  if (!spoken && mounts.has(clickedMount) && clickedMount !== sender.getSubInterfaceAt(CHAT)) {
    input.handled = true;
    return;
  }
  // Match NetworkBuilder's route before leaving native options to core.
  const packed = packet.widgetId >>> 16;
  const route = packet.type === "widget_action" ? packet.groupId ?? packed : packed;
  if (route === 219) return;
  const group = packet.widgetId == null ? packet.groupId : packed;
  const child = packet.widgetId == null ? packet.childId : packet.widgetId & 65535;
  const declared = packet.groupId ?? group;
  const scene = active.get(player);
  if (!scene || scene.trip) return;
  // Another box up during a chant is that box's own.
  if (scene.chant && sender.getChatboxOwner() !== scene) return;
  const shown = scene.menu ? 270 : sender.getChatboxGroupId();
  if (group !== shown && declared !== shown) return;
  if (!current(scene)) {
    const ours = sender.getChatboxOwner() === scene || (scene.menu && player.getCreationMenu() === scene.menu);
    end(scene);
    if (ours) input.handled = true;
    return;
  }
  // The player SDK resumes plain lines on the group root.
  const conflict = group !== declared || (packet.childId != null && packet.childId !== child);
  const wrongButton = child !== 0 && CONTINUE.has(group) && child !== CONTINUE.get(group);
  if (wrongButton || conflict || (clickedMount !== undefined && clickedMount !== scene.mount && !spoken)) {
    input.handled = true;
  } else if (scene.menu && packet.type === "dialogue_continue" && child === 15) {
    // NetworkBuilder closes skillmulti immediately before executing this answer.
    scene.answering = true;
  }
}

function takeMenu(scene) {
  const { player } = scene;
  if (!scene.menu || active.get(player) !== scene) return false;
  const accepted = current(scene) || (scene.answering && !player.getCreationMenu()
    && !player.getPacketSender().getSubInterfaceAt(CHAT) && stayed(scene) && !absent(player));
  if (!accepted) end(scene);
  else {
    const { menu } = scene;
    scene.menu = null;
    if (player.getCreationMenu() === menu) player.getPacketSender().closeCreationMenu();
  }
  return accepted;
}

function register(api) {
  core = api.core;
  api.onCustomEvent("player:input", beforeReply);
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("skill-level-up:hold", holdLevelUp);
  api.onCustomEvent("interface:closed", closed);
  api.onPlayerDeath(cancel);
  api.onPlayerDisconnect(cancel);
  api.onPlayerLogout(cancel);
}

module.exports = { register, gone, absent, capture, uninterrupted, begin, remember, current, hold, release, chanting, menuClosed, takeMenu, travel, play, answer, end };
