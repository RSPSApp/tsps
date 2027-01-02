"use strict";

const Session = require("./Session.ImpetuousImpulses");
const { onNextLine } = require("../../world/NextLine");
const CHATBOX = (162 << 16) | 568;
const active = new Map();
const ITEM_STATEMENT = 193;
const LINE_GROUPS = new Set([231, 217, 229]);
const retired = new WeakSet();
let api;

function retire({ player }) {
  const talk = active.get(player);
  if (!talk) return;
  active.delete(player);
  if (LINE_GROUPS.has(talk.mount?.groupId)) retired.add(talk.mount);
  const sender = player.getPacketSender();
  if (talk.prompt) Session.clearPrompt(player, talk);
  sender.closeChatboxFor(talk.owner, talk.mount);
  talk.cancel?.();
  if (player.getDialogueManager().getOwner() === talk.owner) player.getDialogueManager().reset();
}

function valid(player, talk) {
  if (!talk || active.get(player) !== talk || !Session.present(player, talk)) return false;
  const sender = player.getPacketSender();
  if (sender.hasInputPrompt() && (!talk.prompt || player.getEnteredAmountAction() !== talk.prompt
      || player.getEnteredSyntaxAction())) return false;
  const mount = sender.getSubInterfaceAt(CHATBOX);
  const windows = sender.getInterruptibleInterfaceOpens();
  // The transcript can replace its own line on Continue, including More... and the delayed sale menu.
  if (sender.getChatboxOwner() === talk.owner) {
    if (talk.advance && windows === talk.windows + 1 && mount?.groupId === sender.getChatboxGroupId()) {
      if (LINE_GROUPS.has(talk.mount?.groupId) && talk.mount !== mount) retired.add(talk.mount);
      talk.mount = mount;
      talk.windows = windows;
      talk.advance = false;
    }
    return talk.mount === mount && talk.windows === windows;
  }
  // A suspended transcript has an idle chain but no chatbox during its amount and Yes/No waits.
  return !mount && sender.getChatboxGroupId() < 0 && player.getDialogueManager().getOwner() === talk.owner
    && talk.windows === windows;
}

function check(input) {
  const { player, packet, clickedMount } = input;
  // MultiChatboxPrompt owns option packets, including stale clicks on another page.
  const line = (packet?.type === "dialogue_continue" || packet?.type === "widget_action")
    && LINE_GROUPS.has(packet.widgetId >>> 16);
  const next = line && onNextLine(input);
  if (line && !next && retired.has(clickedMount)) {
    input.handled = true;
    return;
  }
  const talk = active.get(player);
  if (!talk) return;
  if (!valid(player, talk) || Session.interruptsPrompt(player, packet) || packet?.type === "move" || packet?.type === "interface_close"
      || (packet?.type === "movement_input" && packet.active)) return retire({ player });
  if (line) {
    if (!next && clickedMount !== undefined && talk.mount && packet.widgetId >>> 16 === talk.mount.groupId
        && clickedMount !== talk.mount) {
      input.handled = true;
      return;
    }
    talk.advance = true;
  } else if (packet?.type === "dialogue_continue" && packet.widgetId >>> 16 === ITEM_STATEMENT) {
    // The scroll handover returns to the transcript menu.
    talk.advance = true;
  }
}

function watch(player, owner, cancel) {
  const talk = { ...Session.snapshot(player), owner, cancel, mount: player.getPacketSender().getSubInterfaceAt(CHATBOX) };
  active.set(player, talk);
  api.core.TaskManager.submit(new (class extends api.core.Task {
    constructor() { super(1, player, false); }
    execute() {
      if (active.get(player) === talk) check({ player });
      if (active.get(player) !== talk) this.stop();
    }
  })());
  return talk;
}

function play({ player, npc, npcId }, variant, select) {
  retire({ player });
  Session.retire({ player });
  let talk;
  function beforeSelect() {
    if (valid(player, talk)) {
      talk.advance = true;
      return true;
    }
    if (talk && active.get(player) === talk) retire({ player });
    return false;
  }
  const request = { player, npc, npcId, variant, select, exact: true, beforeSelect };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) return false;
  const owner = player.getPacketSender().getChatboxOwner() ?? player.getDialogueManager().getOwner();
  if (owner) talk = watch(player, owner, request.cancel);
  return true;
}

function question(player, title, pairs) {
  retire({ player });
  Session.retire({ player });
  const owner = {};
  let talk;
  function beforeSelect() {
    const current = valid(player, talk);
    if (active.get(player) === talk) retire({ player });
    return current;
  }
  const shown = player.getPacketSender().withChatboxOwner(owner, () =>
    api.core.MultiChatboxPrompt.showPrompt("ImpetuousImpulses", player, title, pairs, beforeSelect));
  if (shown) talk = watch(player, owner);
  return shown;
}

function shutdown() {
  for (const player of active.keys()) retire({ player });
}

function register(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("player:input", check);
  api.onCustomEvent("interface:opened", check);
  api.onPlayerLogout(retire);
  api.onPlayerDisconnect(retire);
  api.onServerShutdown(shutdown);
}

module.exports = { register, play, valid, question, retire, active };
