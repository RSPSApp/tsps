/** Ordinary ferry Talk-to prompts. Quest-owned interactions keep their own playback. */
const Common = require("./Common.Ferries");
const { gone } = require("../ScopedTalks");
const { stillThere, tileOf } = require("../LastClick");
const { onNextLine } = require("../NextLine");

const CHATBOX = (162 << 16) | 568;
const OPTION_GROUP = 219;
const MODAL = new Set([0, 3]);
const FERRYMEN = new Set([
  "Captain Barnaby", "Veos", "Cabin Boy Herbert", "Captain Magoro",
  "Andras", "Kathy Corkat", "Sandicrahb", "Antonia", "Jarvald", "Achilka",
]);
const active = new Map();
// A queued reply can outlive the talk, even when another speaker uses the same group.
const ferryMounts = new WeakSet();

function remember(talk, out, owner) {
  const mount = out.getSubInterfaceAt(CHATBOX);
  if (mount && out.getChatboxOwner() === owner && !covered(out)) {
    talk.owner = owner;
    talk.mount = mount;
    ferryMounts.add(mount);
  }
}

function interrupted(player) {
  return gone(player) || player.isLeavingWorld() || player.getUpdateFlag().flagged(Common.core.Flag.FORCED_MOVEMENT);
}

function covered(out) {
  return out.getSubInterfaceAt(CHATBOX)?.groupId !== out.getChatboxGroupId();
}

function end(talk, displaced = false) {
  const { player, owner, mount } = talk;
  if (active.get(player) !== talk) return;
  active.delete(player);
  const out = player.getPacketSender();
  // A creation menu can replace the mount without replacing the logical chatbox.
  if (out.getChatboxOwner() === owner && (displaced || covered(out))) out.closeChatboxFor(owner, mount);
  talk.cancel();
}

function valid(talk) {
  const { player, owner, from, npc } = talk;
  if (active.get(player) !== talk) return false;
  const out = player.getPacketSender(), queue = player.getMovementQueue();
  if (out.getChatboxOwner() === owner && !covered(out) && !interrupted(player)
    && player.getForceMovementGeneration() === talk.force
    && player.getInterfaceOpens() === talk.windows && player.getInterfaceId() < 0
    && !out.isBusyModal() && !out.hasInputPrompt()
    && !out.getOpenSubInterfaces().some(m => m.targetUid !== CHATBOX && MODAL.has(m.type))
    // A conversation can start under an existing ferry hold. Its landing or a new hold ends it.
    && queue.getBlockMovementGeneration() === talk.hold && (!queue.isMovementBlocked() || Common.travelling(player))
    && player.getTeleportStarts() === talk.starts && player.getTeleportSerial() === talk.serial
    && from.equals(player.getLocation())) return true;
  if (!gone(player) && !from.equals(player.getLocation()) && out.getChatboxOwner() === owner) {
    stillThere(player, { npc, from });
  }
  end(talk);
  return false;
}

function talkTo(event) {
  const { player, npc, definition } = event;
  if (!FERRYMEN.has(definition?.getName?.()) || definition.getActions?.()?.[event.clickType - 1] !== "Talk-to") return;
  if (interrupted(player)) return;
  retire(event);
  const { TaskManager, Task } = Common.core;
  const queue = player.getMovementQueue(), out = player.getPacketSender();
  const talk = {
    player, npc, from: tileOf(player), windows: player.getInterfaceOpens(),
    force: player.getForceMovementGeneration(),
    hold: queue.getBlockMovementGeneration(), starts: player.getTeleportStarts(), serial: player.getTeleportSerial(),
  };
  // A pick removes interfaces before the transcript gets its choice event.
  const request = {
    player, ...Common.speaker(event), beforeSelect: () => valid(talk),
    afterPresent: owner => remember(talk, out, owner),
  };
  Common.api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) return;
  event.handled = true;
  if (!talk.owner) return;
  talk.cancel = request.cancel;
  active.set(player, talk);
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, talk, false); }
    execute() { if (!valid(talk)) this.stop(); }
  })());
}

function beforeInput(input) {
  const { player, packet, clickedMount } = input, talk = active.get(player);
  if (!talk && !ferryMounts.has(clickedMount)) return;
  const out = player.getPacketSender();
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  const own = talk && group >= 0 && out.getChatboxOwner() === talk.owner && group === out.getChatboxGroupId();
  if (group >= 0 && clickedMount !== undefined) {
    const current = out.getSubInterfaceAt(CHATBOX), next = onNextLine(input);
    if (!next && clickedMount !== current && (own || ferryMounts.has(clickedMount))) {
      if (group === OPTION_GROUP) return;
      input.handled = true;
      return;
    }
  }
  if (!talk) return;
  if (packet.type === "dialogue_amount" || packet.type === "dialogue_input") {
    if (out.hasInputPrompt()) end(talk);
    return;
  }
  if (packet.type === "move" || packet.type === "interface_close" || packet.type === "emote") {
    end(talk);
    return;
  }
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
  if (!valid(talk) && own) input.handled = true;
}

function opened({ player, type, targetUid }) {
  const talk = active.get(player);
  if (talk && MODAL.has(type)) end(talk, targetUid === CHATBOX);
}

function retire({ player }) {
  const talk = active.get(player);
  if (talk) end(talk);
}

function cleared(event) {
  if (event.reason === "interface") retire(event);
}

function shutdown() {
  for (const talk of active.values()) end(talk);
}

function attach(api) {
  api.onNpcInteraction(talkTo);
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("interface:opened", opened);
  api.onCustomEvent("player:interaction-cleared", cleared);
  api.onCustomEvent("player:death-began", retire);
  api.onPlayerLogout(retire);
  api.onServerShutdown(shutdown);
}

module.exports = { attach };
