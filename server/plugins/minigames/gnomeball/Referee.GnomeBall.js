"use strict";

// The generated transcripts put "receive" on either side of the whistle.
// The overhead itself is the common release point, reached only after Continue.
const { staying } = require("../../world/Landing");
const Pitch = require("./Pitch.GnomeBall");

const FIRST_TALK_ATTRIBUTE = "gnomeball:met-referee";
const FIRST_TALK = "standard-dialogue-first-talk";
const WITHOUT_BALL = "standard-dialogue-without-a-gnomeball-equipped";
const WITH_BALL = "standard-dialogue-with-a-gnomeball-equipped";
const OUT_OF_PLAY = "standard-dialogue-if-the-gnomeball-is-out-of-play";
const NEW_BALL_LINE = "Have a new ball!";

const CHATBOX = (162 << 16) | 568;
const EMOTES = 216;
const PRAYER_BOOK = 541;
const RUN_TOGGLE = 173;
const BALL_PROJECTILE = 55;
const THROW = 201;
const CATCH = 782;
const WHISTLE = 1569;
const THROW_SOUND = 1570;
const talks = new Map();
let api;
let core;

function selectVariant(event) {
  if (!event.player || event.npcId !== core.NpcIdentifiers.GNOME_BALL_REFEREE) return null;
  const { player } = event;
  if (Pitch.isCarryingGameBall(player)) return WITH_BALL;
  if (Pitch.isPlaying(player)) return OUT_OF_PLAY;
  if (player.getAttribute(FIRST_TALK_ATTRIBUTE) !== true) {
    // The intro plays once per session; only "I'll have a go" hands over a ball.
    player.setAttribute(FIRST_TALK_ATTRIBUTE, true);
    return FIRST_TALK;
  }
  return null; // the transcript default, without-a-gnomeball-equipped
}

function answerCondition(event) {
  if (!event.player || event.npcId !== core.NpcIdentifiers.GNOME_BALL_REFEREE) return null;
  if (String(event.text ?? "").toLowerCase().includes("gnomeball in their inventory")) {
    return Pitch.canHoldPersonalBall(event.player);
  }
  return null;
}

function interruptingClick(player, packet) {
  if (!packet) return false;
  if (["move", "interface_close", "emote"].includes(packet.type)) return true;
  if (packet.type === "varp_transmit") return packet.varpId === RUN_TOGGLE;
  if (packet.type !== "widget_action") return false;
  const { groupId, childId, buttonNum } = packet;
  return groupId === EMOTES
    || (groupId === PRAYER_BOOK && core.PrayerHandler.prayerIdForChild(childId, player) !== null)
    || player.getQuickPrayers().constructor.isToggleClick(groupId, childId, buttonNum);
}

function retire(player) {
  const entry = talks.get(player);
  if (!entry) return;
  talks.delete(player);
  entry.task.stop();
  if (!entry.owner) return;
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() === entry.owner) {
    if (!entry.mount && sender.getSubInterfaceAt(CHATBOX)) {
      const manager = player.getDialogueManager();
      if (manager.getOwner() === entry.owner) manager.reset();
      return;
    }
    sender.closeChatboxFor(entry.owner, entry.mount);
  }
  entry.cancel();
}

function checkTalk({ player, packet, targetUid }) {
  const entry = talks.get(player);
  if (!entry) return;
  const sender = player.getPacketSender();
  const movement = player.getMovementQueue();
  const mount = sender.getSubInterfaceAt(CHATBOX);
  const opens = sender.getInterruptibleInterfaceOpens();
  const same = sender.getChatboxOwner() === entry.owner;
  // A transcript Continue can replace its own box exactly once. A direct mount
  // announces its target and never counts as the transcript's next page.
  if (entry.continued && entry.owner && same && targetUid == null && opens === entry.opens + 1
    && (!mount || mount.groupId === sender.getChatboxGroupId())) {
    entry.mount = mount;
    entry.opens = opens;
    entry.continued = false;
  }
  if (!player.isRegistered() || !entry.present() || !Pitch.inPitch(player)
    || !entry.tile.equals(player.getLocation()) || movement.size() || movement.isMovementBlocked()
    || movement.getBlockMovementGeneration() !== entry.hold || player.getTeleportStarts() !== entry.starts
    || player.getForceMovement() || player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT)
    || player.getInterfaceOpens() !== entry.main || !same || sender.hasInputPrompt()
    || opens !== entry.opens || mount !== entry.mount || interruptingClick(player, packet)) {
    retire(player);
    return;
  }
  if (packet?.type === "dialogue_continue") entry.continued = true;
  return entry;
}

function equipmentChanged({ player }) {
  if (talks.get(player)?.phase != null) retire(player);
}

function tickTalk(player, entry) {
  if (checkTalk({ player }) !== entry || entry.phase == null) return;
  if (entry.phase < 2 && (Pitch.isCarryingGameBall(player) || !Pitch.unequipWeapon(player, true))) {
    retire(player);
    return;
  }
  if (entry.phase++ === 0) {
    entry.npc.forceChat(entry.whistle);
    entry.npc.performAnimation(new core.Animation(THROW));
    player.performAnimation(new core.Animation(CATCH, 27));
    player.sendMessage("The ref throws the ball into the air.");
    player.getPacketSender()
      .sendProjectile(entry.npc.getLocation(), player.getLocation(), 0, 60, BALL_PROJECTILE,
        146 / 4, 163 / 4, player, 34, 60, 11)
      .sendSoundEffect(WHISTLE, 1, 0).sendSoundEffect(THROW_SOUND, 1, 0);
  } else if (entry.phase === 2) {
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You jump up and catch it.");
  } else {
    retire(player);
    Pitch.beginGame(player);
  }
}

function talk({ player, npc }) {
  retire(player);
  if (!Pitch.inPitch(player) || !Pitch.inPitch(npc)) return true;
  const npcId = core.NpcIdentifiers.GNOME_BALL_REFEREE;
  const variant = selectVariant({ player, npcId }) ?? WITHOUT_BALL;
  const sender = player.getPacketSender();
  const task = new core.Task(1, false);
  const entry = {
    task, npc, variant, present: staying(player), tile: player.getLocation().clone(),
    hold: player.getMovementQueue().getBlockMovementGeneration(), starts: player.getTeleportStarts(),
    main: player.getInterfaceOpens(),
  };
  function beforeSelect() {
    return checkTalk({ player }) === entry;
  }
  const request = { player, npc, npcId, variant, beforeSelect, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled || !sender.getChatboxOwner()) return true;
  entry.owner = sender.getChatboxOwner();
  entry.mount = sender.getSubInterfaceAt(CHATBOX);
  entry.opens = sender.getInterruptibleInterfaceOpens();
  entry.cancel = request.cancel;
  talks.set(player, entry);
  task.execute = () => tickTalk(player, entry);
  core.TaskManager.submit(task);
  return true;
}

function handleAction(event) {
  if (event.npcId === core.NpcIdentifiers.GNOME_BALL_REFEREE && event.action === "receive") event.handled = true;
}

function handOut({ player, npc, text }) {
  const entry = checkTalk({ player });
  if (!entry?.owner || entry.npc !== npc) return;
  entry.cancel();
  entry.owner = undefined;
  entry.mount = undefined;
  entry.whistle = text;
  entry.phase = 0;
  if (entry.variant !== OUT_OF_PLAY) tickTalk(player, entry);
}

function handleLine(event) {
  if (event.npcId !== core.NpcIdentifiers.GNOME_BALL_REFEREE) return;
  if (event.step.presentation === "overhead") {
    event.before = () => handOut(event);
    return;
  }
  if (event.text === NEW_BALL_LINE) event.expression = 567;
  else if (event.playing?.variant === FIRST_TALK) {
    if (event.text.startsWith("Hi, welcome")) event.expression = 570;
    else if (event.text.startsWith("You can pass")) event.expression = 590;
    else if (event.text === "Sounds easy enough." || event.text.startsWith("Okay then")) event.expression = 588;
    else if (/^(It's a rough|Great stuff|The main aim)/.test(event.text)) event.expression = 589;
  }
}

function leave({ player }) {
  retire(player);
}

function stopTalks() {
  for (const player of talks.keys()) retire(player);
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onNpcInteraction("Gnome ball referee", { "Talk-to": talk });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("player:input", checkTalk);
  api.onCustomEvent("equipment:changed", equipmentChanged);
  api.onCustomEvent("interface:opened", checkTalk);
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onPlayerDeath(leave);
  api.onServerShutdown(stopTalks);
}

module.exports = {
  attach,
  FIRST_TALK_ATTRIBUTE,
  variants: { FIRST_TALK, WITHOUT_BALL, WITH_BALL, OUT_OF_PLAY },
  _test: {
    selectVariant,
    answerCondition,
    handleAction,
    handleLine,
    setCore: (value) => {
      core = value;
    },
  },
};
