// Only the chatboxes presented by Quetzal transport participate. A queued Continue
// remembers its old mount even after another feature replaces the entire chain.
const Common = require("./Common.Quetzals");
const Boarding = require("./Boarding.Quetzals");
const CHAT = (162 << 16) | 568;
const retired = new WeakSet();
const talks = new Map();
const options = new WeakSet();

function remember(mount) {
  if (mount.groupId === 219) options.add(mount);
  else retired.add(mount);
}

function retire({ player, targetUid }) {
  const talk = talks.get(player);
  if (!talk) return;
  talks.delete(player);
  remember(talk.mount);
  talk.onEnd?.();
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() === talk.owner) {
    const mount = sender.getSubInterfaceAt(CHAT);
    if (targetUid !== CHAT && mount && mount.groupId === sender.getChatboxGroupId()) {
      remember(mount);
      talk.mount = mount;
    }
    Common.core.MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(talk.owner, talk.mount);
  }
  if (player.getDialogueManager().getOwner() === talk.owner) player.getDialogueManager().reset();
}

function current(talk) {
  const { player, owner } = talk;
  if (talks.get(player) !== talk) return false;
  const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt(CHAT);
  if (mount && sender.getChatboxOwner() === owner && mount.groupId === sender.getChatboxGroupId()
      && talk.here() && !sender.isBusyModal()) {
    if (mount !== talk.mount) {
      remember(talk.mount);
      talk.mount = mount;
    }
    return true;
  }
  retire(talk);
  return false;
}

function watch(player) {
  const sender = player.getPacketSender(), owner = sender.getChatboxOwner?.();
  const mount = sender.getSubInterfaceAt?.(CHAT);
  if (!owner || !mount) return;
  const talk = { player, owner, mount, here: Boarding.checkpoint(player, false, true) };
  talks.set(player, talk);
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, talk, false); }
    execute() { if (!current(talk)) this.stop(); }
  })());
  return talk;
}

function start(request) {
  retire(request);
  let talk;
  request.beforeSelect = () => !!talk && current(talk);
  Common.api.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) talk = watch(request.player);
  return talk;
}

function input(event) {
  const { player, packet, clickedMount } = event;
  const talk = talks.get(player);
  if (!talk && !retired.has(clickedMount)) return;
  const reply = packet.type === "dialogue_continue" || packet.type === "widget_action";
  if (talk && Boarding.interrupts(packet)) retire(talk);
  if (reply && packet.widgetId >>> 16 === 219) return;
  const active = talk && current(talk);
  // The next line may have replaced the last tracked one since the watcher tick.
  if (talk && clickedMount?.targetUid === CHAT && clickedMount.groupId !== 219
      && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHAT)) {
    retired.add(clickedMount);
  }
  if (!reply || clickedMount === undefined) return;
  if (retired.has(clickedMount) || (active && clickedMount !== talk.mount
      && packet.widgetId >>> 16 === talk.mount.groupId)) event.handled = true;
}

// Core has already offered the click to MultiChatboxPrompt. Only guard the
// native option fallback against an answer queued on a Quetzal menu.
function nativeOption(event) {
  const { player, groupId, clickedMount } = event;
  if (groupId !== 219 || clickedMount?.targetUid !== CHAT) return;
  // A menu may have opened and been replaced between watcher ticks.
  if (!talks.has(player) && !options.has(clickedMount)) return;
  if (clickedMount !== player.getPacketSender().getSubInterfaceAt(CHAT)
      && player.getDialogueManager().getCurrent() instanceof Common.core.OptionDialogue) event.handled = true;
}

function cover({ player, targetUid, type }) {
  if (targetUid === CHAT || type === 0 || type === 3) retire({ player, targetUid });
}

function shutdown() {
  for (const player of talks.keys()) retire({ player });
}

function attach(api) {
  api.onCustomEvent("player:input", input);
  api.onInterfaceActionClick(nativeOption);
  api.onCustomEvent("interface:opened", cover);
  api.onPlayerDeath(retire);
  api.onPlayerLogout(retire);
  api.onServerShutdown(shutdown);
}

module.exports = { attach, start, watch, retire };
