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

// A window opened and answered between ticks still interrupts. Only redraws of
// our own boxes are added to this allowance, never a replacement's opens.
function begin(player) {
  const sender = player.getPacketSender();
  const at = player.getLocation().clone(), area = player.getPrivateArea();
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const forced = player.getForceMovementGeneration?.();
  const movement = player.getMovementQueue(), blocked = movement.getBlockMovementGeneration();
  const busy = sender.getBusyWrites?.();
  // A main window that lets the player act (blocksGameplay: false) and stayed open through their click.
  const panel = player.getInterfaceId?.() > 0 && player.busy?.() === false ? player.getInterfaceId() : undefined;
  let opens = sender.getInterruptibleInterfaceOpens?.() ?? 0;
  return {
    remember() {
      const mount = sender.getSubInterfaceAt(CHAT);
      if (mount && sender.getChatboxOwner() === this && mount !== this.mount) {
        mounts.add(mount);
        this.mount = mount;
        opens++;
      }
    },
    interrupted() {
      return unavailable(player) || !at.equals(player.getLocation()) || area !== player.getPrivateArea()
        || serial !== player.getTeleportSerial?.() || starts !== player.getTeleportStarts?.()
        || forced !== player.getForceMovementGeneration?.()
        || movement.isMovementBlocked() || blocked !== movement.getBlockMovementGeneration()
        || busy !== sender.getBusyWrites?.() || sender.hasInputPrompt?.() || sender.isBusyModal?.()
        || sender.getInterruptibleInterfaceOpens?.() > opens
        || (player.getInterfaceId?.() > 0 && player.getInterfaceId() !== panel)
        || sender.getOpenSubInterfaces?.().some(m => m !== this.mount && m.groupId !== panel && (m.type === 0 || m.type === 3));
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
    && player.getPacketSender().getChatboxOwner() === talk && !talk.interrupted();
}

// Called by the final action and the menu callback. Core owns native option replies.
function finish(player) {
  const talk = talks.get(player);
  if (!talk) return !player.getDialogueManager().getOwner;
  const valid = current(player, talk);
  end(player);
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
  // The player SDK continues a bot's line with the group id alone.
  const sdkContinue = packet.type === "dialogue_continue" && child === 0 && player.isPlayerBot();
  if ((LINES.has(group) && ((child !== 5 && !sdkContinue) || !unused(packet.childIndex) || !unused(packet.slot)))
      || (clickedMount !== undefined && clickedMount !== mount)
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
  if (!sender.mountSubInterface || player.isUnwatchedBot?.()) {
    sender.sendInterface(group);
    return;
  }
  player.setInterfaceId(group);
  round.view = sender.mountSubInterface(MAIN, group, 0);
  mounts.add(round.view);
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

function shutdown() {
  for (const player of talks.keys()) end(player);
}

module.exports = { TARGET_VIEW, begin, end, finish, play, tracked, reply, unavailable, occupied, showResult, closeResult, shutdown };
