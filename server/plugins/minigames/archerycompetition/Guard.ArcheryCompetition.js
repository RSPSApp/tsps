"use strict";

const { gone } = require("../../world/ScopedTalks");
const CHAT = (162 << 16) | 568;
const MAIN = (161 << 16) | 16;
const LINES = new Set([217, 231]);
const TARGET_VIEW = 325;
const talks = new Map();
const mounts = new WeakSet();

function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.();
}

// A talk is known by its own chatbox. A window opened beside it, such as
// equipment stats or All Settings, does not end it (server/docs/dialogue-click-close.md).
function begin(player) {
  const sender = player.getPacketSender();
  const at = player.getLocation().clone(), area = player.getPrivateArea();
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const forced = player.getForceMovementGeneration?.();
  const movement = player.getMovementQueue(), blocked = movement.getBlockMovementGeneration();
  return {
    /** Every box of this talk so far. */
    shown: new WeakSet(),
    remember() {
      const mount = sender.getSubInterfaceAt(CHAT);
      if (mount && sender.getChatboxOwner() === this && mount !== this.mount) {
        mounts.add(mount);
        this.shown.add(mount);
        this.mount = mount;
      }
    },
    interrupted() {
      return unavailable(player) || !at.equals(player.getLocation()) || area !== player.getPrivateArea()
        || serial !== player.getTeleportSerial?.() || starts !== player.getTeleportStarts?.()
        || forced !== player.getForceMovementGeneration?.()
        || movement.isMovementBlocked() || blocked !== movement.getBlockMovementGeneration()
        || sender.hasInputPrompt?.();
    },
  };
}

function end(player) {
  const talk = talks.get(player);
  if (!talk) return;
  talks.delete(player);
  talk.task.stop();
  const manager = player.getDialogueManager();
  player.getPacketSender().closeChatboxFor(talk, talk.mount);
  if (manager.getOwner() === talk) manager.reset();
}

function current(player, talk) {
  return talks.get(player) === talk && player.getDialogueManager().getOwner() === talk
    && player.getPacketSender().getChatboxOwner() === talk && player.getPacketSender().getSubInterfaceAt(CHAT) === talk.mount
    && !talk.interrupted();
}

// Called by the final action and the menu callback. Core owns native option replies.
// The answer closes the chat and any window left open beside it.
function finish(player) {
  const talk = talks.get(player);
  if (!talk) return !player.getDialogueManager().getOwner;
  const valid = current(player, talk);
  end(player);
  if (valid) player.getPacketSender().sendInterfaceRemoval();
  return valid;
}

function play(core, player, chain) {
  const manager = player.getDialogueManager();
  if (!manager.getOwner) return manager.startDialogues(chain);
  end(player);
  const talk = begin(player);
  if (talk.interrupted()) return;
  player.getMovementQueue().reset();
  talks.set(player, talk);
  talk.task = new core.Task(1, talk, false);
  talk.task.execute = () => {
    if (!current(player, talk)) end(player);
  };
  core.TaskManager.submit(talk.task);
  manager.startDialogues(chain, talk);
}

// Native chatbox mounts do not emit interface:opened. Capture each one inside
// send(), including refreshCurrent() on Play, before another box can displace it.
function tracked(Base) {
  return class extends Base {
    send(player) {
      super.send(player);
      talks.get(player)?.remember();
    }
  };
}

function unused(index) {
  return index === undefined || index === -1 || index === 65535;
}

function reply(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (!LINES.has(group) && group !== TARGET_VIEW) return;
  const talk = talks.get(player);
  const mount = player.getPacketSender().getSubInterfaceAt(group === TARGET_VIEW ? MAIN : CHAT);
  const ours = mount?.groupId === group && mounts.has(mount);
  if (!ours && !mounts.has(clickedMount)) return;
  const child = packet.type === "widget_action" ? packet.childId : packet.widgetId & 0xffff;
  // The player SDK continues a line with the group id alone, whoever runs the script.
  const sdkContinue = packet.type === "dialogue_continue" && child === 0;
  // A second Continue on one tick was clicked on the line before: it goes on with the same talk (1003245 tick 57).
  const sameTalk = ours && LINES.has(group) && talk?.shown.has(clickedMount) && current(player, talk);
  if ((LINES.has(group) && ((child !== 5 && !sdkContinue) || !unused(packet.childIndex) || !unused(packet.slot)))
      || (clickedMount !== undefined && clickedMount !== mount && !sameTalk)
      || (packet.widgetId != null && ((packet.groupId != null && packet.groupId !== packet.widgetId >>> 16)
        || (packet.childId != null && packet.childId !== (packet.widgetId & 0xffff))))) {
    input.handled = true;
  } else if (LINES.has(group) && ours && talk && !current(player, talk)) {
    end(player);
    input.handled = true;
  }
}

/** A main window or a talk with the Judge is up: a result that lands leaves it there. */
function occupied(player) {
  const mount = player.getPacketSender().getSubInterfaceAt?.(MAIN);
  return talks.has(player) || player.getInterfaceId?.() > 0 || mount?.type === 0 || mount?.type === 3;
}

function showResult(player, round, group) {
  const sender = player.getPacketSender();
  round.logicalView = group;
  sender.sendInterface(group);
  // Nothing is mounted for a player whose client gets no packets.
  const view = sender.getSubInterfaceAt?.(MAIN);
  round.view = view?.groupId === group ? view : undefined;
  if (round.view) mounts.add(round.view);
}

function closeResult(player, round) {
  const sender = player.getPacketSender();
  if (round.view) sender.closeSubInterfaceMount(round.view);
  // An overlay can displace our mount without updating the player's modal id.
  // A new mount of the same group owns that id in its own right.
  if (round.logicalView && player.getInterfaceId?.() === round.logicalView
      && (!round.view || sender.getSubInterfaceAt(MAIN)?.groupId !== round.logicalView)) {
    player.setInterfaceId(-1);
  }
  round.logicalView = undefined;
  round.view = undefined;
}

module.exports = { TARGET_VIEW, begin, end, finish, play, tracked, reply, unavailable, occupied, showResult, closeResult };
