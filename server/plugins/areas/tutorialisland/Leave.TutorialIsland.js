/**
 * Starting and leaving. New accounts start with the past-experience screen, as captured (the
 * display name and appearance screens before it are DisplayName's and MakeOverMage's; the island
 * only shows their text); the answer picks
 * the transcripts' "brand new" or "played before" lines later on. The island ends as captured:
 * the Magic Instructor sends you off with the Home Teleport, and arriving in Lumbridge clears
 * your items, gives the starter kit (`TutorialIsland:starterKit` replaces it) and finishes the tutorial. The Gielinor Guide also offers to
 * skip the island (ours; `TutorialIsland:allowSkip` in world.json turns it off). Skipping misses
 * the Ironman tutor, so it asks whether to become an Ironman first and, if so, opens his setup
 * interface with every mode allowed, as on the island.
 */
const T = require("./Common.TutorialIsland");
const Interface = require("./Interface.TutorialIsland");

const { STEP } = T;
/** Tutorial Island start tile (the Gielinor Guide's house). */
const TUTORIAL_SPAWN = Object.freeze({ x: 3094, y: 3104, z: 0 });
/** The Home Teleport lands here (Lumbridge); worlds that start elsewhere move the player on. */
const LUMBRIDGE = Object.freeze({ x: 3222, y: 3218 });
/** The progress of an account that never did the island (below the first step). */
const NOT_STARTED = 0;

let core, Items, pluginApi;

function clearItems(player) {
  const inv = player.getInventory();
  for (let slot = 0; slot < inv.capacity(); slot++) {
    const item = inv.getItems()[slot];
    if (item && item.getId() > 0) inv.deleteAtSlot(slot, item.getAmount());
  }
  // Emptying the slots isn't enough: the weapon interface (which drives combat), the bonuses and
  // the worn look follow the equipment, so refresh them as any equipment change does.
  const equipment = player.getEquipment();
  equipment.resetItems();
  player.setSpecialActivated?.(false);
  core.WeaponInterfaceManager.assign(player);
  pluginApi.getBonusManager().update(player);
  equipment.refreshItems();
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
}

/**
 * world.json pluginConfig: a host's own starter kit, replacing the captured one, e.g.
 * [{ "id": 1351, "amount": 1 }, { "id": "COINS", "amount": 5000 }]. An id is an item id or an
 * ItemIdentifiers name. Unset keeps the captured kit; an empty list gives no items.
 */
const STARTER_KIT_CONFIG = "TutorialIsland:starterKit";
/** The largest stack an item container, the floor or the client's obj packets hold. */
const MAX_STACK_AMOUNT = 0x7fffffff;

/** The starter kit, as captured on arrival in Lumbridge. */
function capturedStarterKit() {
  return [
    ...[
      Items.BRONZE_AXE, Items.BRONZE_PICKAXE, Items.TINDERBOX, Items.SMALL_FISHING_NET, Items.SHRIMPS,
      Items.BRONZE_DAGGER, Items.BRONZE_SHORTSWORD, Items.WOODEN_SHIELD, Items.SHORTBOW,
    ].map((id) => ({ id, amount: 1 })),
    { id: Items.BRONZE_ARROW, amount: 25 },
    { id: Items.AIR_RUNE, amount: 25 },
    { id: Items.MIND_RUNE, amount: 15 },
    { id: Items.BUCKET, amount: 1 },
    { id: Items.POT, amount: 1 },
    { id: Items.BREAD, amount: 1 },
    { id: Items.WATER_RUNE, amount: 6 },
    { id: Items.EARTH_RUNE, amount: 4 },
    { id: Items.BODY_RUNE, amount: 2 },
  ];
}

/** An entry's item id, from a number or an ItemIdentifiers name; null when it names no item. */
function starterItemId(id) {
  // Number(null) and Number(true) are real items (0 and 1): only numbers and strings name one.
  if (typeof id !== "number" && typeof id !== "string") return null;
  const resolved = typeof id === "string" && !/^\d+$/.test(id.trim())
    ? Items[id.trim().toUpperCase().replace(/[\s-]+/g, "_")]
    : Number(id);
  if (!Number.isInteger(resolved) || resolved < 0) return null;
  return core.ItemDefinition.forId(resolved) === core.ItemDefinition.DEFAULT ? null : resolved;
}

const warnedStarterKit = new Set();
function warnStarterKit(problem) {
  if (warnedStarterKit.has(problem)) return;
  warnedStarterKit.add(problem);
  console.warn(`[TutorialIsland] world config pluginConfig "${STARTER_KIT_CONFIG}": ${problem}`);
}

/** The kit to give: the world's own when it sets one, otherwise the captured kit. */
function starterKit() {
  const configured = pluginApi.getPluginConfig(STARTER_KIT_CONFIG);
  if (configured === null || configured === undefined) return capturedStarterKit();
  if (!Array.isArray(configured)) {
    warnStarterKit("must be a list of { \"id\", \"amount\" } entries; the default kit is given");
    return capturedStarterKit();
  }
  const kit = [];
  for (const entry of configured) {
    const id = starterItemId(entry && typeof entry === "object" ? entry.id : entry);
    const amount = entry && typeof entry === "object" && entry.amount !== undefined ? Number(entry.amount) : 1;
    if (id === null) warnStarterKit(`${JSON.stringify(entry)} names no item; skipped`);
    else if (!Number.isInteger(amount) || amount < 1 || amount > MAX_STACK_AMOUNT) {
      warnStarterKit(`${JSON.stringify(entry)} needs a whole amount from 1 to ${MAX_STACK_AMOUNT}; skipped`);
    }
    else kit.push({ id, amount });
  }
  return kit;
}

/**
 * Gives the starter kit. What the inventory can't hold goes to the bank, un-noted as the bank
 * holds it. For a player who can't bank it is returned instead, to drop once they have arrived.
 */
function giveStarterKit(player) {
  const inv = player.getInventory();
  const banks = T.canUseBank(player);
  const kit = starterKit();
  if (!banks) kit.push({ id: core.ItemIdentifiers.COINS, amount: T.takeBankCoins(player) });
  const toDrop = [];
  for (const { id, amount } of kit) {
    const carried = inv.getAddableAmount(new core.Item(id, amount));
    if (carried > 0) inv.adds(id, carried);
    if (carried >= amount) continue;
    if (banks) player.getBank(0).adds(core.ItemDefinition.forId(id).unNote(), amount - carried);
    else toDrop.push({ id, amount: amount - carried });
  }
  if (banks) T.giveBankCoins(player);
  return toDrop;
}

/**
 * Drops kit overflow at the player's feet, owned by them, as one stack: noted when the item
 * doesn't stack but has a note, so a large amount is one pile rather than one per item. An item
 * with neither drops one each.
 */
function dropStarterItems(player, items) {
  for (const { id, amount } of items) {
    const definition = core.ItemDefinition.forId(id);
    const noteId = definition.getNoteId();
    const dropId = !definition.isStackable() && noteId >= 0 && core.ItemDefinition.forId(noteId).isNoted() ? noteId : id;
    const stacks = dropId !== id || definition.isStackable();
    for (let i = 0; i < (stacks ? 1 : amount); i++) {
      core.ItemOnGroundManager.registers(player, new core.Item(dropId, stacks ? amount : 1));
    }
  }
}

/** Save whether a skip is waiting for setup or has a choice and is waiting for the chatbox. */
const SKIP_PENDING_ATTRIBUTE = "tutorial-island:skip-pending";
const SKIP_SETUP_DONE = "setup-done";
const welcome = new WeakSet();
const scheduledSkips = new WeakSet();

function isNearLumbridge(location) {
  return Math.abs(location.getX() - LUMBRIDGE.x) <= 32 && Math.abs(location.getY() - LUMBRIDGE.y) <= 32;
}

/** Players part-way through the island who logged in somewhere else: they left it on a world without it. */
const elsewhere = new WeakSet();

/**
 * Ends the tutorial where the player stands (or at the world's spawn when that isn't Lumbridge).
 * "tutorial-island:destination" { player, location, welcome } lets a mode send them elsewhere
 * (a Group Ironman goes to The Node) with its own welcome line. Lumbridge's box points to its
 * guide, so only a player who ends up there sees it. One who logged in `elsewhere` stays there, with
 * what they carry: it isn't the island's.
 */
function complete(player) {
  const away = elsewhere.delete(player);
  player.setAttribute(SKIP_PENDING_ATTRIBUTE, null);
  if (!away) clearItems(player);
  const toDrop = giveStarterKit(player);
  const destination = { player, location: null, welcome: null };
  if (!away) pluginApi.emitCustomEvent("tutorial-island:destination", destination);
  const spawn = core.GameConstants.DEFAULT_LOCATION;
  if (destination.location) {
    const { x, y, z = 0 } = destination.location;
    player.moveTo(new core.Location(x, y, z));
  } else if (!away && (!isNearLumbridge(spawn) || T.atTutorial(player))) player.moveTo(spawn.clone());
  dropStarterItems(player, toDrop);
  T.setProgress(player, STEP.COMPLETED);
  player.getPacketSender().sendVarbit(T.data.varbits.freeStuffCheck, 1);
  const { welcome, welcomeLumbridge, welcomeLumbridgeItem } = T.data.messages;
  player.sendMessage(welcome);
  if (destination.welcome) player.sendMessage(destination.welcome);
  else if (isNearLumbridge(player.getLocation())) T.showBoxes(player, [{ item: welcomeLumbridgeItem, text: welcomeLumbridge }]);
}

function onLogin(event) {
  const player = event.player;
  if (!player || !T.appliesTo(player)) return;
  if (event.isNewAccount) {
    // Drawn on the first tick, once the gameframe and the character design are up.
    player.setAttribute(T.PROGRESS_ATTRIBUTE, STEP.PAST_EXPERIENCE);
    player.moveTo(new core.Location(TUTORIAL_SPAWN.x, TUTORIAL_SPAWN.y, TUTORIAL_SPAWN.z));
    pluginApi.emitCustomEvent("tutorial:started", { player });
  } else if (!T.isActive(player)) {
    // Done with the island (or from before it existed): the quest list reads the varp.
    player.getPacketSender().sendConfig(T.data.varps.progress, STEP.COMPLETED);
  } else if (player.getAttribute(SKIP_PENDING_ATTRIBUTE)) {
    scheduleSkip(player);
  } else if (!T.atTutorial(player)) {
    elsewhere.add(player);
    T.later(1, () => {
      if (T.isActive(player)) complete(player);
    });
  }
}

function welcomeShown({ player }) {
  if (player.getAttribute(SKIP_PENDING_ATTRIBUTE)) welcome.add(player);
}

function gameframeReady({ player }) {
  if (welcome.delete(player)) scheduleSkip(player);
}

function clearWelcome({ player }) {
  welcome.delete(player);
}

/**
 * The answer's option defaults, as captured: a brand-new player's quest list starts filtered and
 * sorted for them, an experienced player's new-player safeguards are turned off. Each is saved as
 * a Settings click would be, so it lasts; Accept Aid is its own plugin's.
 */
function applyExperienceSettings(player, answer) {
  const { acceptAid, ...settings } = T.data.experienceSettings[answer] ?? {};
  for (const [settingId, value] of Object.entries(settings)) {
    pluginApi.emitCustomEvent("settings:set", { player, settingId: Number(settingId), value });
  }
  if (acceptAid !== undefined) pluginApi.emitCustomEvent("accept-aid:set", { player, on: acceptAid });
}

/** An answer on the past-experience screen (slots 1-3 of its option list). */
function onExperience({ player, action }) {
  const answer = T.data.experience[String(action)];
  if (!player || !answer || T.progress(player) !== STEP.PAST_EXPERIENCE) return true;
  player.setAttribute(T.EXPERIENCE_ATTRIBUTE, answer);
  applyExperienceSettings(player, answer);
  T.setProgress(player, STEP.GIELINOR_TALK);
  player.getPacketSender().sendInterfaceRemoval();
  return true;
}

/**
 * The experience screen can't be closed without an answer: it opens again. It also opens once
 * the character design is confirmed, as captured. The display name screen gives way to the
 * design, whose text replaces "Setting your name".
 */
function onInterfaceClosed({ player, interfaceId }) {
  const { experience, appearance, displayName } = T.data.interfaces;
  if ([experience, appearance, displayName].includes(interfaceId)) resumeExperience({ player });
}

function resumeExperience({ player }) {
  if (T.progress(player) !== STEP.PAST_EXPERIENCE) return;
  T.later(1, () => {
    if (T.progress(player) === STEP.PAST_EXPERIENCE) Interface.render(player, STEP.PAST_EXPERIENCE);
  });
}

/** Teleports can't leave the island, except the Home Teleport once the Magic Instructor says so. */
function onCanTeleport(event) {
  const player = event.player;
  if (!player || !T.isActive(player)) return;
  if (T.progress(player) === STEP.HOME_TELEPORT) return;
  event.allow = false;
  player.sendMessage("You can't leave Tutorial Island yet.");
}

/** Arriving off the island after the Home Teleport finishes the tutorial. */
function onProcess({ player }) {
  if (!player || T.progress(player) !== STEP.HOME_TELEPORT || T.atTutorial(player)) return;
  complete(player);
}

/**
 * "tutorial-island:leave" { player, handled }: a way off the island other than the Home Teleport
 * ends the tutorial at once. A Group Ironman's rowboat to The Node is one: they take it after the
 * Ironman tutor, never seeing the Magic Instructor (Wiki: Tutorial Island).
 */
function onLeave(request) {
  if (request.handled || !request.player || !T.isActive(request.player)) return;
  request.handled = true;
  complete(request.player);
}

/**
 * "account:skip-onboarding": a test account (the agent MCP's login) that hasn't started the island
 * never does it, and stands at the world's spawn as a new account does on a world without the
 * tutorial (ours): no starter kit, no welcome box, and Learning the Ropes not completed (no scroll
 * to close, no quest point). One that has talked to the Gielinor Guide keeps its progress.
 */
function skipOnboarding({ player }) {
  if (!player || !T.isActive(player) || T.progress(player) > STEP.GIELINOR_TALK) return;
  if (player.getInterfaceId?.() === T.data.interfaces.experience) player.getPacketSender().sendInterfaceRemoval();
  player.setAttribute(SKIP_PENDING_ATTRIBUTE, null);
  player.moveTo(core.GameConstants.DEFAULT_LOCATION.clone());
  // Back to no progress: the step listeners take the island's interface down and put the tutorial
  // varp and the quest back to unstarted, and other plugins undo what they set up for the island.
  T.setProgress(player, NOT_STARTED);
  player.setAttribute(T.PROGRESS_ATTRIBUTE, null);
  pluginApi.emitCustomEvent("tutorial:completed", { player });
}

// The first Talk-to with the Gielinor Guide offers to skip the island.
const passedSkipOffer = new WeakSet();

/** Whether the Ironman plugin is there to answer (a world may disable it). */
function ironmanAvailable(player) {
  const query = { player };
  pluginApi.emitCustomEvent("ironman:mode", query);
  return query.mode !== undefined;
}

/** "Yes, skip": the Ironman tutor is on the skipped part, so ask his question here (ours). */
function skipTutorial(player) {
  if (!ironmanAvailable(player)) {
    complete(player);
    return;
  }
  pluginApi.sendMultiChatboxPrompt(
    player,
    "Would you like to become an Ironman?",
    "Yes, show me the Ironman modes.", () => finishSkip(player, true),
    "No, thanks.", () => finishSkip(player, false),
  );
}

/**
 * Ends the tutorial. An Ironman choice opens the setup first, any mode allowed as on the island:
 * it is a main modal, and the welcome box and quest-complete scroll that complete() opens would
 * close it (on live, Paul asks on the island, long before Lumbridge). The skip finishes once the
 * setup closes, with a mode chosen or not.
 */
function finishSkip(player, ironman) {
  if (!ironman) {
    complete(player);
    return;
  }
  player.setAttribute(SKIP_PENDING_ATTRIBUTE, true);
  scheduleSkip(player);
}

function scheduleSkip(player) {
  if (scheduledSkips.has(player)) return;
  scheduledSkips.add(player);
  T.later(1, () => {
    scheduledSkips.delete(player);
    resumeSkip(player);
  });
}

function resumeSkip(player) {
  if (welcome.has(player) || player.isRegistered?.() === false || !T.isActive(player)) return;
  const pending = player.getAttribute(SKIP_PENDING_ATTRIBUTE);
  if (pending === SKIP_SETUP_DONE) {
    completeAfterChatbox(player);
    return;
  }
  if (pending !== true) return;
  const request = {
    player, upgrades: true, handled: false,
    onClosed() {
      if (player.getAttribute(SKIP_PENDING_ATTRIBUTE) !== true) return;
      player.setAttribute(SKIP_PENDING_ATTRIBUTE, SKIP_SETUP_DONE);
      completeAfterChatbox(player);
    },
  };
  pluginApi.emitCustomEvent("ironman:open-setup", request);
  if (!request.handled) complete(player);
}

/** complete() once no dialogue is up (the setup's "mode updated" statement, say), a tick at a time. */
function completeAfterChatbox(player) {
  T.later(1, () => {
    if (player.isRegistered?.() === false || !T.isActive(player) ||
      player.getAttribute(SKIP_PENDING_ATTRIBUTE) !== SKIP_SETUP_DONE) return;
    if (player.getDialogueManager?.()?.isActive?.() === true) {
      completeAfterChatbox(player);
      return;
    }
    complete(player);
  });
}

function talkToGielinorGuide(event) {
  const player = event.player;
  if (passedSkipOffer.delete(player)) return false;
  if (!T.isActive(player) || T.progress(player) !== STEP.GIELINOR_TALK) return false;
  if (pluginApi.getPluginConfig("TutorialIsland:allowSkip", true) === false) return false;
  pluginApi.sendMultiChatboxPrompt(
    player,
    "Skip tutorial island?",
    "Yes, skip", () => skipTutorial(player),
    "No, continue", () => {
      passedSkipOffer.add(player);
      core.PluginManager.emitNpcInteraction({ ...event, handled: false });
    },
  );
  return true;
}

const STEP_NAMES = Object.fromEntries(Object.entries(STEP).map(([name, value]) => [value, name]));

/** ::tutnext / ::tutlast: walk the step list. */
function stepBy(player, delta) {
  if (!T.isActive(player)) {
    player.sendMessage("You're not doing Tutorial Island.");
    return true;
  }
  const playable = T.ORDER.filter((value) => value >= STEP.PAST_EXPERIENCE && value <= STEP.HOME_TELEPORT);
  const at = playable.findIndex((value) => value >= T.progress(player));
  const next = playable[Math.max(0, Math.min(playable.length - 1, at + delta))];
  T.setProgress(player, next);
  player.sendMessage(`Tutorial step: ${STEP_NAMES[next]} (${next})`);
  return true;
}

module.exports = function attach(api) {
  pluginApi = api;
  core = api.core;
  Items = core.ItemIdentifiers;
  api.persistAttribute(T.PROGRESS_ATTRIBUTE);
  api.persistAttribute(T.BANK_COINS_ATTRIBUTE);
  api.persistAttribute(T.LEGACY_STAGE_ATTRIBUTE);
  api.persistAttribute(T.EXPERIENCE_ATTRIBUTE);
  api.persistAttribute(SKIP_PENDING_ATTRIBUTE);
  const { experience, experienceOptions } = T.data.interfaces;
  api.onInterfaceActionButton((experience << 16) | experienceOptions, onExperience);
  api.onCustomEvent("interface:closed", onInterfaceClosed);
  api.onCustomEvent("account:creation-complete", resumeExperience);
  api.registerCommand("tutnext", ({ player }) => stepBy(player, 1), core.PlayerRights.ADMINISTRATOR, "Advance to the next tutorial step");
  api.registerCommand("tutlast", ({ player }) => stepBy(player, -1), core.PlayerRights.ADMINISTRATOR, "Return to the previous tutorial step");
  api.onNpcInteraction("Gielinor Guide", { "Talk-to": talkToGielinorGuide });
  api.onPlayerLogin(onLogin);
  api.onPlayerLogout(clearWelcome);
  api.onPlayerDisconnect(clearWelcome);
  api.onCustomEvent("welcome-screen:shown", welcomeShown);
  api.onCustomEvent("gameframe:ready", gameframeReady);
  api.onCustomEvent("account:skip-onboarding", skipOnboarding);
  api.onCanTeleport(onCanTeleport);
  api.onPlayerProcess(onProcess);
  api.onCustomEvent("tutorial-island:leave", onLeave);
};

Object.assign(module.exports, { complete, skipTutorial, finishSkip, onLogin, skipOnboarding, SKIP_PENDING_ATTRIBUTE });
