"use strict";

/**
 * Minigame Teleport (https://oldschool.runescape.wiki/w/Minigame_Teleport), as in OSRS captures
 * (docs/minigame-teleports.md). The spell opens the minigames interface (951), whose list the
 * client builds from the cache (enum 5924: list position -> component, enum 5923: list position ->
 * db row of table 214, which names the minigame). A choice plays the home teleport cast
 * (HomeTeleportSequence) to the minigame; Rat Pits first asks which pit. Destinations and
 * requirements are in plugins/interface/data/minigame-teleports.json. The 20-minute cooldown is the
 * minute of the last one (varp 888).
 */

const fs = require("fs");
const path = require("path");
const { invalidateChannels, startHomeTeleport, dateMinutes, BUSY_VARBIT } = require("../combat/HomeTeleportSequence");

const SPELL_NAME = "minigame teleport";
const MINIGAMES_INTERFACE = 951;
const MAIN_MODAL = (161 << 16) | 16;
const GROUPING_INTERFACE = 76;
const GROUPING_TELEPORT_CHILD = 32;
const GROUPING_ACTIVITY_ENUM = 848;
/** The Teleport button's slot with no activity chosen (client varc 64 is 0). */
const NO_ACTIVITY_SLOT = 0;
const NO_TELEPORT = "That activity doesn't have a teleport.";
const COMPONENT_BY_POSITION_ENUM = 5924;
const ROW_BY_POSITION_ENUM = 5923;
const NAME_COLUMN = 1;
const COOLDOWN_MINUTES = 20;
const LAST_MINIGAME_TELEPORT_VARP = 888;
const LAST_MINIGAME_TELEPORT_ATTRIBUTE = "minigame-teleport:last-minute";
const VISITED_KELDAGRIM_ATTRIBUTE = "minigame-teleport:visited-keldagrim";
const VISITED_TITHE_FARM_ATTRIBUTE = "minigame-teleport:visited-tithe-farm";
const OSMAN_GARDEN_UNLOCK_EVENT = "sorceress-s-garden:osman-help-status";
const VISITED_ATTRIBUTES = {
  Keldagrim: VISITED_KELDAGRIM_ATTRIBUTE,
  "Tithe Farm": VISITED_TITHE_FARM_ATTRIBUTE,
};

let core;
let pluginApi;
let minigames = {};

function loadMinigames() {
  const file = path.join(__dirname, "data", "minigame-teleports.json");
  return JSON.parse(fs.readFileSync(file, "utf8")).minigames ?? {};
}

function spellName(event) {
  const itemId = event.itemId ?? -1;
  const packed = Number.isInteger(event.groupId) && Number.isInteger(event.childId)
    ? (event.groupId << 16) | (event.childId & 0xffff)
    : -1;
  return (core.CacheDefinitions.getSpellName(event.buttonId, itemId)
    ?? core.CacheDefinitions.getSpellName(packed, itemId)
    ?? "").toLowerCase();
}

/** The minigame a component of interface 951 shows, by its cache name; undefined if none. */
function minigameAt(childId) {
  const component = (MINIGAMES_INTERFACE << 16) | (childId & 0xffff);
  for (const [position, value] of core.CacheDefinitions.getEnumValues(COMPONENT_BY_POSITION_ENUM)) {
    if (value !== component) continue;
    const rowId = core.CacheDefinitions.getEnumValues(ROW_BY_POSITION_ENUM).get(position);
    const name = typeof rowId === "number" ? core.CacheDefinitions.getDbRow(rowId)?.columns.get(NAME_COLUMN)?.[0] : undefined;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

/** The Grouping tab's activity at a slot (enum 848), or undefined for none. */
function groupingActivity(slot) {
  if (!Number.isInteger(slot) || slot <= 0) return;
  const name = core.CacheDefinitions.getEnumValues(GROUPING_ACTIVITY_ENUM).get(slot);
  return typeof name === "string" ? name : undefined;
}

function groupingMinigame(slot) {
  const name = groupingActivity(slot);
  if (!name) return;
  return Object.entries(minigames).find(([label, entry]) => label === name || entry.groupingName === name)?.[1];
}

function minutesLeft(lastMinute, now = dateMinutes()) {
  if (!Number.isFinite(lastMinute) || lastMinute <= 0) return 0;
  return Math.max(0, COOLDOWN_MINUTES - (now - lastMinute));
}

/** Why the player can't go to this minigame yet, or null. */
function refusal(player, minigame) {
  if (minigame.members && !core.WorldDefinition.isMembersWorld()) {
    return "You need to be on a members' world to go there.";
  }
  for (const [skill, level] of Object.entries(minigame.skills ?? {})) {
    if (player.getSkillManager().getMaxLevel(core.Skill[skill]) < level) {
      const name = skill.charAt(0) + skill.slice(1).toLowerCase();
      return `You need a ${name} level of ${level} to go there.`;
    }
  }
  if (minigame.combat && player.getSkillManager().getCombatLevel() < minigame.combat) {
    return `You need a combat level of ${minigame.combat} to go there.`;
  }
  // By the quest's name, as the data and the quest runtime both spell it: a separate key map
  // drifted ("shades_of_mort_ton" for the registered "shades_of_mortton", #4294).
  for (const questName of minigame.quests ?? []) {
    const request = { player, name: questName, complete: false };
    pluginApi.emitCustomEvent("quest:is-complete", request);
    if (request.complete !== true) return `You need to complete ${questName} to go there.`;
  }
  const garden = minigames["Sorceress's Garden"];
  if (garden && (minigame === garden || minigame?.groupingName === garden.groupingName)) {
    const status = { player, unlocked: false };
    pluginApi.emitCustomEvent(OSMAN_GARDEN_UNLOCK_EVENT, status);
    if (status.unlocked !== true) return "You need to speak to Osman to go there.";
  }
  for (const place of minigame.visited ?? []) {
    const attribute = VISITED_ATTRIBUTES[place];
    if (!attribute || player.getAttribute(attribute) !== true) {
      return `You need to have visited ${place} to go there.`;
    }
  }
  return null;
}

function markVisitedKeldagrim({ player }) {
  player.setAttribute(VISITED_KELDAGRIM_ATTRIBUTE, true);
}

function markVisitedTitheFarm({ player }) {
  if (player.getAttribute(VISITED_TITHE_FARM_ATTRIBUTE) === true) return;
  player.setAttribute(VISITED_TITHE_FARM_ATTRIBUTE, true);
  // rsprox 243/971002 t245, 243/976016 t1439: only for the first way in.
  player.sendMessage("<col=ef1020>You can now use the minigame teleport to travel to Farmer Gricoller's house.</col>");
}

const lists = new WeakMap();
let shutdownGeneration = 0;

function canStartTeleport(player) {
  if (player.isLeavingWorld?.() || core.Server?.isShuttingDown()) return false;
  // Content may close the minigame teleports ("minigame-teleport:allowed", Deadman's disabled list).
  const request = { player, allowed: true, message: "You can't use the minigame teleports on this world." };
  pluginApi.emitCustomEvent("minigame-teleport:allowed", request);
  if (request.allowed !== true) {
    player.sendMessage(request.message);
    return false;
  }
  const left = minutesLeft(Number(player.getAttribute(LAST_MINIGAME_TELEPORT_ATTRIBUTE)));
  if (left > 0) {
    player.sendMessage(`You must wait another ${left} minutes before you can use the minigame teleports.`);
    return false;
  }
  return core.TeleportHandler.checkReqs(player, player.getLocation());
}

function castMinigameTeleport(event) {
  if (spellName(event) !== SPELL_NAME) return;
  event.handled = true;
  const { player } = event;
  if (!canStartTeleport(player)) return;
  const sender = player.getPacketSender();
  sender.sendVarbit(BUSY_VARBIT, 1).sendInterface(MINIGAMES_INTERFACE);
  lists.set(player, {
    writes: sender.getBusyWrites?.(), shutdownGeneration, force: player.getForceMovementGeneration?.(),
    blockGeneration: player.getMovementQueue().getBlockMovementGeneration?.(),
  });
}

// Track the unanswered choice and each box of any subsequent confirmation. Shutdown also needs to retire choices outside a player turn.
const pitSessions = new Map();
const OPTIONS_INTERFACE = 219;
const CHATBOX_TARGET = (162 << 16) | 568;

function ownsBusy(player, session) {
  const sender = player.getPacketSender();
  return sender.getBusyWrites?.() === session.writes && !sender.isBusyModal()
    && !player.isTeleportingReturn() && player.getInterfaceId() !== core.Bank.MAIN_INTERFACE_ID;
}

function releasePit(player, session) {
  if (session && ownsBusy(player, session)) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

function abandonPit({ player }) {
  const session = pitSessions.get(player);
  if (!session) return;
  pitSessions.delete(player);
  player.getPacketSender().closeChatboxFor(session, session.mount);
  // A creation menu can have replaced the mount without retiring the statement chain.
  if (player.getDialogueManager().getOwner() === session) player.getDialogueManager().reset();
  releasePit(player, session);
}

function processPit(event) {
  if (!checkPit(event)) return;
  const { player } = event;
  if (player.getPacketSender().isChatboxInterface(OPTIONS_INTERFACE)
      ? !core.MultiChatboxPrompt.getPending(player)
      : player.getDialogueManager().getOwner() !== pitSessions.get(player)) abandonPit(event);
}

function abandonAllPits() {
  shutdownGeneration++;
  for (const player of pitSessions.keys()) abandonPit({ player });
}

// The first choice and both boat warnings belong to the same attempt.
function pitMovementUnchanged(player, session) {
  const movement = player.getMovementQueue();
  return !player.isLeavingWorld?.() && !core.Server?.isShuttingDown()
    && player.getForceMovementGeneration?.() === session.force && player.getForceMovement?.() == null
    && !player.isLocked?.() && !movement.isMovementBlocked?.()
    && movement.getBlockMovementGeneration?.() === session.blockGeneration;
}

function checkPit({ player }) {
  const session = pitSessions.get(player);
  if (!session) return false;
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() === session && player.getInterfaceOpens() === session.mainOpens
      && sender.getInterruptibleInterfaceOpens() === session.opens
      && sender.getSubInterfaceAt(CHATBOX_TARGET) === session.mount
      && player.getTeleportSerial() === session.serial && player.getHitpoints() > 0
      && ownsBusy(player, session) && pitMovementUnchanged(player, session)) return true;
  abandonPit({ player });
  return false;
}

// MultiChatboxPrompt checks both menus. Only the boat statement needs an input check.
function checkPitStatement(event) {
  const { player, packet, clickedMount } = event;
  if (clickedMount === undefined) return;
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  if (group !== 229) return;
  const session = pitSessions.get(player);
  if (session?.group !== group || clickedMount === session.mount) return;
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() === session
      && sender.getSubInterfaceAt(CHATBOX_TARGET) === session.mount) event.handled = true;
}

function trackPit(player, session) {
  const sender = player.getPacketSender();
  session.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
  session.group = sender.getChatboxGroupId();
  session.opens = sender.getInterruptibleInterfaceOpens();
  session.mainOpens = player.getInterfaceOpens();
  session.serial = player.getTeleportSerial();
  pitSessions.set(player, session);
}

// Detach before the answer closes its box. A following box takes over the same busy write.
function takePit(player, session) {
  if (pitSessions.get(player) !== session || !checkPit({ player })) return false;
  pitSessions.delete(player);
  return true;
}

function choosePit(player, minigame) {
  const sender = player.getPacketSender();
  sender.sendVarbit(BUSY_VARBIT, 1);
  const session = {
    writes: sender.getBusyWrites?.(), force: player.getForceMovementGeneration?.(),
    blockGeneration: player.getMovementQueue().getBlockMovementGeneration?.(),
  };
  pitSessions.set(player, session);
  const options = minigame.choices.flatMap(choice => [
    choice.option,
    () => teleportTo(player, choice.x, choice.y, { session }),
  ]);
  options.push("Cancel", () => releasePit(player, session));
  function beforeSelect(index) {
    if (pitSessions.get(player) !== session) return false;
    if (!takePit(player, session)) {
      if (index < minigame.choices.length && sender.isBusyModal()) player.sendMessage("You can't use that teleport at the moment.");
      return false;
    }
    return true;
  }
  let shown = false;
  try {
    shown = sender.withChatboxOwner(session, () =>
      core.MultiChatboxPrompt.showPrompt(module.exports.name, player, minigame.prompt, options, beforeSelect));
    if (shown) trackPit(player, session);
  } finally {
    if (!shown) abandonPit({ player });
  }
}

function teleportTo(player, x, y, { minigameName, session }) {
  const destination = new core.Location(x, y, 0);
  const refused = () => releasePit(player, session);
  if (session && !ownsBusy(player, session)) return;
  if (!core.TeleportHandler.checkReqs(player, destination)) return refused();
  const arrived = () => {
    const minute = dateMinutes();
    player.setAttribute(LAST_MINIGAME_TELEPORT_ATTRIBUTE, minute);
    player.getPacketSender().sendConfig(LAST_MINIGAME_TELEPORT_VARP, minute);
    if (minigameName) pluginApi.emitCustomEvent("minigame-teleport:arrived", { player, minigame: minigameName });
  };
  const guard = session && {
    owner: session,
    shown: () => trackPit(player, session),
    beforeAnswer: () => takePit(player, session),
  };
  core.TeleportHandler.confirm(player, destination, () => {
    if (session && !ownsBusy(player, session)) return;
    if (!startHomeTeleport(core, player, destination, arrived)) refused();
  }, 20, { refused, guard });
}

/** The minigames data key of an entry, for the arrival event (Pest Control's diary task). */
function minigameName(entry) {
  return Object.entries(minigames).find(([, candidate]) => candidate === entry)?.[0];
}

function chooseMinigame(event) {
  const grouping = event.groupId === GROUPING_INTERFACE && event.childId === GROUPING_TELEPORT_CHILD;
  if (event.groupId !== MINIGAMES_INTERFACE && !grouping) return;
  if (grouping && (event.opId ?? event.action) !== 1) return;
  const minigame = grouping ? groupingMinigame(event.slot) : minigames[minigameAt(event.childId)];
  if (!minigame) {
    // Live (rev 242), for Tombs of Amascut, Shooting Stars and with no activity chosen (slot 0); the
    // Wiki lists which have none. A slot past the activities can't be clicked and gets nothing.
    if (grouping && (event.slot === NO_ACTIVITY_SLOT || groupingActivity(event.slot))) {
      event.handled = true;
      event.player.sendMessage(NO_TELEPORT);
    }
    return;
  }
  event.handled = true;
  const { player } = event;
  // The list is picked from while it is open. Its own window counts as busy, so it closes before the checks.
  if (!grouping && player.getInterfaceId() !== MINIGAMES_INTERFACE) return;
  if (!grouping && event.clickedMount !== undefined
      && event.clickedMount !== (player.getPacketSender().getSubInterfaceAt(MAIN_MODAL) ?? null)) return;
  const list = !grouping && lists.get(player);
  if (list && (list.shutdownGeneration !== shutdownGeneration || !pitMovementUnchanged(player, list)
      || player.getPacketSender().getBusyWrites?.() !== list.writes)) {
    player.getPacketSender().sendInterfaceRemoval();
    return;
  }
  if (grouping && !canStartTeleport(player)) return;
  player.getPacketSender().sendInterfaceRemoval();
  if (!grouping && !canStartTeleport(player)) return;
  const why = refusal(player, minigame);
  if (why) {
    player.sendMessage(why);
    return;
  }
  if (!minigame.choices) {
    teleportTo(player, minigame.x, minigame.y, { minigameName: minigameName(minigame) });
    return;
  }
  choosePit(player, minigame);
}

/** Closing the list without a choice ends the cast. */
function minigamesClosed({ player, interfaceId }) {
  if (interfaceId === pitSessions.get(player)?.group) abandonPit({ player });
  if (interfaceId === MINIGAMES_INTERFACE) {
    const list = lists.get(player);
    lists.delete(player);
    const sender = player.getPacketSender();
    if (list && sender.getBusyWrites?.() === list.writes) sender.sendVarbit(BUSY_VARBIT, 0);
  }
}

function sendLastMinigameTeleport({ player }) {
  const minute = Number(player.getAttribute(LAST_MINIGAME_TELEPORT_ATTRIBUTE) ?? 0);
  if (minute > 0) player.getPacketSender().sendConfig(LAST_MINIGAME_TELEPORT_VARP, minute);
}

function attach(api) {
  core = api.core;
  pluginApi = api;
  minigames = loadMinigames();
  api.persistAttribute(VISITED_KELDAGRIM_ATTRIBUTE);
  api.persistAttribute(VISITED_TITHE_FARM_ATTRIBUTE);
  api.onCustomEvent("keldagrim:entered-city", markVisitedKeldagrim);
  api.onCustomEvent("tithe-farm:entered", markVisitedTitheFarm);
}

module.exports = {
  name: "MinigameTeleports",
  description: "Minigame Teleport spell: opens the minigame list, checks requirements, plays the home teleport cast and applies the 20-minute cooldown.",
  register(api) {
    attach(api);
    api.persistAttribute(LAST_MINIGAME_TELEPORT_ATTRIBUTE);
    api.onInterfaceActionClick(castMinigameTeleport);
    api.onInterfaceActionClick(chooseMinigame);
    api.onCustomEvent("player:input", checkPitStatement);
    api.onCustomEvent("interface:closed", minigamesClosed);
    api.onCustomEvent("interface:opened", checkPit);
    api.onPlayerProcess(processPit);
    api.onPlayerLogout(abandonPit);
    api.onPlayerDeath(abandonPit);
    api.onServerShutdown(invalidateChannels);
    api.onServerShutdown(abandonAllPits);
    api.onPlayerLogin(sendLastMinigameTeleport);
  },
};

module.exports._test = {
  castMinigameTeleport,
  chooseMinigame,
  minigameAt,
  minutesLeft,
  refusal,
  LAST_MINIGAME_TELEPORT_ATTRIBUTE,
  VISITED_KELDAGRIM_ATTRIBUTE,
  VISITED_TITHE_FARM_ATTRIBUTE,
  markVisitedKeldagrim,
  markVisitedTitheFarm,
};
