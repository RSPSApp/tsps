/**
 * Blast Furnace, under Keldagrim: ore put on the conveyor belt is smelted with half the coal and
 * the bars collected from the dispenser. Worlds tagged blast-furnace charge for dwarf operation;
 * other worlds use the shared stove/pump/pedals/repairs in Machinery.BlastFurnace.js. Smiths under base
 * level 60 also pay the foreman 2,500 coins for ten minutes. Behaviour comes from the OSRS Wiki
 * and transcripts; docs/blast-furnace.md distinguishes verified rules from timing estimates.
 */
const { gone } = require("../../world/ScopedTalks");
const { onNextLine } = require("../../world/NextLine");
const Smithing = require("../../skills/Smithing.plugin");
const Machinery = require("./Machinery.BlastFurnace");

/** The furnace room. */
const { ROOM } = Machinery;

/** The coffer HUD (interface 474) in the toplevel's overlay_hud (161:8). */
const HUD = 474;
const OVERLAY_HUD_UID = (161 << 16) | 8;
const TEMPERATURE_GAUGE_INTERFACE = 30;

/** RuneLite VarbitID: the dispenser's state drives loc 9092's multiloc (9093-9096). */
const VARBIT_DISPENSER = 936;
const VARBIT_COINS_IN_COFFER = 5356;
const VARBIT_COFFER = 5357;
const DISPENSER_EMPTY = 0;
const DISPENSER_POURING = 1;
const DISPENSER_HOT = 2;
const DISPENSER_COOL = 3;
const BAR_DISPENSER = 9092;
const BAR_DISPENSER_TILE = [1940, 4963];

/** Wiki: 72,000 coins an hour, taken while the player is in the room. */
const COFFER_PER_TICK = 12;
const FREE_SMITHING_LEVEL = 60;
const FOREMAN_FEE = 2500;
const CHARM_FEE = 1250;
const FOREMAN_PERMIT_MS = 10 * 60 * 1000;
const FOREMAN_OK_LINE = "Okay, you can use the furnace for ten minutes.";

/** The pot holds 28 ore that makes bars, 254 of coal and of tin, and 28 of each bar. */
const PRIMARY_LIMIT = 28;
const NICKEL_LIMIT = 14;
const SECONDARY_LIMIT = 254;
const BAR_LIMIT = 28;

/** Ore rides the belt a tile a tick, then falls into the pot the next tick (rsprox 105653). */
const BELT_START = [1942, 4966];
const BELT_TILES = 3;
const ORE_FALL_ANIMATION = 2434;
/** Bars pour for 2 ticks, then stay molten for 16 before they cool. */
const POUR_TICKS = 2;
const COOL_TICKS = 16;
const LAVA_FLOW_ANIMATION = 2440;
const THROW_WATER_ANIMATION = 2450;
/** rsprox 3278; sound-effect archive 1051 exists in the active cache. */
const COOL_BARS_SOUND = 1051;
const FILL_ANIMATION = 832;
/** rsprox 3278: the sink's tap. */
const FILL_SOUND = 2609;
const GOLDSMITH_GAUNTLETS_BONUS_XP = 33.7;

/** The stairs between Keldagrim and the furnace. */
const FURNACE_ENTRANCE_STAIRS = 9084;
const STAIRS = new Map([[FURNACE_ENTRANCE_STAIRS, [1939, 4958]], [9138, [2931, 10196]]]);
const ANVIL_GATE = 9141;
const JORZIK_GATE_VARIANT = "sometimes-when-attempting-to-open-the-gate-to-the-anvils-with-less-than-60-smithing";

/** The foreman's coin conditions that guard the Ring of Charos(a) haggle rather than the full fee. */
const CHARM_COIN_CONDITION = "NCZ97a";

const STATE_ATTRIBUTE = "blast-furnace";

let core;
let pluginApi;
let ORES = [];
let BARS = [];
let TAKE_ORDER = [];
const inRoom = new Set();
/** Online conveyor NPCs; each load is also saved on its owner's furnace state. */
const belt = [];
// A aaf0f478 t123-162 shows suppression within a session. No recorded relog or reset.
const skipBeltQuestion = new WeakSet();
const BUSY = 12393;
const pendingRelease = new Map();
/** Ticks since each player's bars started pouring. */
const pouring = new Map();
// Automated loads spend one tick in the pot before production.
const landedLoads = new Set();
/**
 * Players who clicked Take while their own ore was still on the belt or pouring, with the tile they
 * clicked from. rsprox (rev 241/242, e.g. 1001645 ticks 164-168, 1001943 ticks 72-77): the menu
 * opens the tick the bars can be taken, with no "doesn't contain any bars" box in between.
 */
const waitingToTake = new Map();

function init(api) {
  pluginApi = api;
  core = api.core;
  Machinery.init(api);
  ORES = oresOf(core);
  BARS = barsOf(core);
  // Bars needing coal smelt first, so iron ore with coal in the pot becomes steel.
  // Take offers iron before steel (rev 242 e5f91789 t170), even though steel gets the coal first.
  TAKE_ORDER = BARS.map((bar) => bar.barId);
  BARS.sort((a, b) => usesCoal(b) - usesCoal(a));
}

/** The ores the belt takes. varbit: RuneLite VarbitID.BLAST_FURNACE_*; level: the bar the ore makes. */
function oresOf(core) {
  const Items = core.ItemIdentifiers;
  const Npcs = core.NpcIdentifiers;
  return [
    { item: Items.COAL, npc: Npcs.COL_00FFFF_COAL_COL, varbit: 949, level: 30 },
    { item: Items.TIN_ORE, npc: Npcs.COL_00FFFF_TIN_ORE_COL, varbit: 950, level: 1 },
    { item: Items.COPPER_ORE, npc: Npcs.COL_00FFFF_COPPER_ORE_COL, varbit: 959, level: 1, primary: true },
    { item: Items.IRON_ORE, npc: Npcs.COL_00FFFF_IRON_ORE_COL, varbit: 951, level: 15, primary: true },
    { item: Items.SILVER_ORE, npc: Npcs.COL_00FFFF_SILVER_ORE_COL, varbit: 956, level: 20, primary: true },
    { item: Items.GOLD_ORE, npc: Npcs.COL_00FFFF_GOLD_ORE_COL, varbit: 955, level: 40, primary: true },
    { item: Items.MITHRIL_ORE, npc: Npcs.COL_00FFFF_MITHRIL_ORE_COL, varbit: 952, level: 50, primary: true },
    { item: Items.ADAMANTITE_ORE, npc: Npcs.COL_00FFFF_ADAMANTITE_ORE_COL, varbit: 953, level: 70, primary: true },
    { item: Items.RUNITE_ORE, npc: Npcs.COL_00FFFF_RUNITE_ORE_COL, varbit: 954, level: 85, primary: true },
    { item: Items.LEAD_ORE, npc: core.CacheDefinitions.getNpcId("blast_furnace_lead_ore"),
      varbit: core.CacheDefinitions.getVarbitId("blast_furnace_lead_ore"), level: 25, primary: true },
    { item: Items.NICKEL_ORE, npc: core.CacheDefinitions.getNpcId("blast_furnace_nickel_ore"),
      varbit: core.CacheDefinitions.getVarbitId("blast_furnace_nickel_ore"), level: 74, primary: true },
  ];
}

/**
 * The bars it makes. Half the coal of a furnace, and iron never fails.
 */
function barsOf(core) {
  const Items = core.ItemIdentifiers;
  const barVarbits = new Map([
    [Items.BRONZE_BAR, 941], [Items.IRON_BAR, 942], [Items.STEEL_BAR, 943], [Items.MITHRIL_BAR, 944],
    [Items.ADAMANTITE_BAR, 945], [Items.RUNITE_BAR, 946], [Items.GOLD_BAR, 947], [Items.SILVER_BAR, 948],
    [Items.LEAD_BAR, core.CacheDefinitions.getVarbitId("blast_furnace_lead_bars")],
    [Items.CUPRONICKEL_BAR, core.CacheDefinitions.getVarbitId("blast_furnace_cupronickel_bars")],
  ]);
  Smithing.loadData(core);
  return Smithing.SMELTING_RECIPES
    .filter((recipe) => barVarbits.has(recipe.barId))
    .map((recipe) => ({
      ...recipe,
      varbit: barVarbits.get(recipe.barId),
      ingredients: recipe.ingredients.map(([id, amount]) => [id, id === Items.COAL ? amount / 2 : amount]),
    }));
}

function usesCoal(bar) {
  return bar.ingredients.some(([id]) => id === core.ItemIdentifiers.COAL) ? 1 : 0;
}

// --- The player's saved furnace: coffer, ore in the pot, bars in the dispenser, foreman's permit.

const checkedStates = new WeakSet();

function counts(value, ids, limit) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  for (const [key, count] of Object.entries(value)) {
    if (!ids.has(key) || !Number.isSafeInteger(count) || count < 0 || count > limit) delete value[key];
  }
  return value;
}

function stateOf(player) {
  let state = player.getAttribute(STATE_ATTRIBUTE);
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    state = {};
    player.setAttribute(STATE_ATTRIBUTE, state);
  }
  if (!checkedStates.has(state)) {
    // Keep pot stock first, then belt loads in travel order. Reject a whole
    // entry that cannot fit without spending capacity needed by later siblings.
    const stock = state.ores, pending = state.conveyor;
    state.ores = {};
    state.conveyor = [];
    if (stock && typeof stock === "object" && !Array.isArray(stock)) {
      for (const ore of ORES) {
        const count = stock[ore.item];
        if (Number.isSafeInteger(count) && count >= 0 && count <= oreRoom(state, ore)) state.ores[ore.item] = count;
      }
    }
    if (Array.isArray(pending)) for (const load of pending) {
      const ore = ORES.find(candidate => candidate.item === load?.item);
      if (ore && Number.isInteger(load.tiles) && load.tiles >= 0 && load.tiles <= BELT_TILES + 1 &&
          Number.isSafeInteger(load.count) && load.count > 0 && load.count <= oreRoom(state, ore)) {
        state.conveyor.push(load);
      }
    }
    state.bars = counts(state.bars, new Set(BARS.map(bar => String(bar.barId))), BAR_LIMIT);
    if (!Number.isSafeInteger(state.permitUntil) || state.permitUntil < 0 ||
        state.permitUntil > Date.now() + FOREMAN_PERMIT_MS) state.permitUntil = 0;
    checkedStates.add(state);
  }
  if (!Number.isSafeInteger(state.coffer) || state.coffer < 0) state.coffer = 0;
  return state;
}

function smithingLevel(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.SMITHING);
}

function freeSmithing(player) {
  return player.getSkillManager().getMaxLevel(core.Skill.SMITHING) >= FREE_SMITHING_LEVEL;
}

function coins(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.COINS);
}

function equipped(player, slot) {
  return player.getEquipment().getItems()[slot]?.getId?.() ?? -1;
}

function dispenserState(player) {
  return player.getPacketSender().getVarbit(VARBIT_DISPENSER);
}

function setDispenser(player, value) {
  player.getPacketSender().sendVarbit(VARBIT_DISPENSER, value);
}

function syncCoffer(player) {
  const { coffer } = stateOf(player);
  player.getPacketSender().sendVarbit(VARBIT_COFFER, coffer).sendVarbit(VARBIT_COINS_IN_COFFER, coffer > 0 ? 1 : 0);
}

function syncContents(player) {
  const state = stateOf(player);
  const sender = player.getPacketSender();
  for (const ore of ORES) sender.sendVarbit(ore.varbit, state.ores[ore.item] ?? 0);
  for (const bar of BARS) sender.sendVarbit(bar.varbit, state.bars[bar.barId] ?? 0);
}

function statement(player, text) {
  listPages(player, [text]);
}

/** The chat's filterable spam channel, which the belt, sink and water lines use (rsprox captures). */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

// Retain the identity of a closed box only while a queued click still references it.
const ITEM_STATEMENT = 193, STATEMENT = 229, CHAT_LEFT = 231, CHAT_RIGHT = 217, OPTIONS = 219, SKILLMULTI = 270;
const dialogueMounts = new WeakSet();
const amountActions = new WeakSet();
const menuMounts = new WeakSet();

function receipt(player, dialogue, bars = false) {
  retire(player);
  const owner = {}, sender = player.getPacketSender();
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(dialogue), owner);
  if (sender.getChatboxOwner() !== owner) {
    if (bars) clearEmptyDispenser(player);
    return;
  }
  const entry = { ...snapshot(player), owner, receipt: true, bars, writes: sender.getBusyWrites() };
  decisions.set(player, entry);
  rememberPage(player, entry);
}

function clearEmptyDispenser(player) {
  if (dispenserState(player) === DISPENSER_COOL && !Object.values(stateOf(player).bars).some(n => n > 0)) {
    setDispenser(player, DISPENSER_EMPTY);
  }
}

function coinsStatement(player, text) {
  receipt(player, new core.ItemStatementDialogue(0, core.ItemIdentifiers.COINS, text));
}

/** Mount -> the list it is a page of: these chains have no owner. */
const listMounts = new WeakMap();

/** One page per four lines, as the reference's Check dialogues. */
function listPages(player, lines) {
  // Each Continue, including a redraw, creates a new mount even within one chain.
  class FurnaceStatement extends core.StatementDialogue {
    send(viewer) {
      super.send(viewer);
      const mount = viewer.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET);
      if (!mount) return;
      dialogueMounts.add(mount);
      listMounts.set(mount, chain);
    }
  }
  const chain = new core.DialogueChainBuilder();
  for (let i = 0; i < lines.length; i += 4) chain.add(new FurnaceStatement(i / 4, lines.slice(i, i + 4).join("<br>")));
  player.getDialogueManager().startDialogues(chain);
}

function itemName(id) {
  return core.ItemDefinition.forId(id).getName();
}

// --- Entering and leaving the room.

function enterRoom({ player }) {
  inRoom.add(player);
  const state = stateOf(player);
  player.getPacketSender().sendSubInterface(OVERLAY_HUD_UID, HUD, 1);
  syncCoffer(player);
  syncContents(player);
  Machinery.sync(player, true);
  for (const load of state.conveyor) {
    if (!belt.some((entry) => entry.player === player && entry.load === load)) spawnLoad(player, load);
  }
  const hasBars = Object.values(state.bars).some((count) => count > 0);
  setDispenser(player, hasBars ? DISPENSER_COOL : DISPENSER_EMPTY);
  smelt(player);
}

function leaveRoom({ player }) {
  retire(player);
  cancelTake(player);
  inRoom.delete(player);
  waitingToTake.delete(player);
  Machinery.leave(player);
  player.getPacketSender().closeSubInterface(OVERLAY_HUD_UID);
}

function logout({ player }) {
  // Smelt a landed load before the save: on return the coffer may be empty or another load on the belt.
  waitingToTake.delete(player);
  if (landedLoads.delete(player)) smelt(player, true);
  skipBeltQuestion.delete(player);
  retire(player);
  pendingRelease.delete(player);
  cancelTake(player);
  inRoom.delete(player);
  Machinery.leave(player);
  pouring.delete(player);
  const state = player.getAttribute(STATE_ATTRIBUTE);
  // Wiki: coal alone on the belt is lost on logout; mixed loads remain on the belt.
  if (Array.isArray(state?.conveyor) && state.conveyor.every((load) => load?.item === core.ItemIdentifiers.COAL)) state.conveyor = [];
  for (const ore of belt.filter((entry) => entry.player === player)) {
    if (ore.npc) pluginApi.removeNpc(ore.npc);
    belt.splice(belt.indexOf(ore), 1);
  }
}

function stairs({ player, objectId }) {
  const to = STAIRS.get(objectId);
  if (!to) return false;
  if (objectId === FURNACE_ENTRANCE_STAIRS) {
    const request = { player, key: "giant_dwarf", started: false };
    pluginApi.emitCustomEvent("quest:is-started", request);
    if (request.started !== true) {
      player.sendMessage("You need to start The Giant Dwarf to enter Keldagrim.");
      return;
    }
  }
  player.moveTo(new core.Location(to[0], to[1], 0));
}

function openAnvilGate({ player, objectId }) {
  if (objectId !== ANVIL_GATE || smithingLevel(player) >= FREE_SMITHING_LEVEL) return false;
  pluginApi.emitCustomEvent("npc-dialogue:start", {
    player, npcId: core.NpcIdentifiers.JORZIK, variant: JORZIK_GATE_VARIANT, handled: false,
  });
}

// --- The coffer.

// Money and ore decisions are valid only for the interaction that asked the question.
// Check before packet routing: selecting a multi prompt otherwise closes a replacement bank.
const decisions = new Map();

const EMOTES = 216, PRAYER_BOOK = 541;

function actionClick(player, packet) {
  if (packet?.type === "emote") return true;
  if (packet?.type !== "widget_action") return false;
  const { groupId, childId, buttonNum } = packet;
  return groupId === EMOTES ||
    (groupId === PRAYER_BOOK && core.PrayerHandler.prayerIdForChild(childId, player) !== null) ||
    player.getQuickPrayers().constructor.isToggleClick(groupId, childId, buttonNum);
}

function snapshot(player) {
  const sender = player.getPacketSender();
  return { tile: player.getLocation().clone(), serial: player.getTeleportSerial(), mainOpens: player.getInterfaceOpens(),
    force: player.getForceMovementGeneration?.(), hold: player.getMovementQueue().getBlockMovementGeneration?.(),
    opens: sender.getInterruptibleInterfaceOpens(), mount: sender.getSubInterfaceAt(CHATBOX_TARGET) };
}

function interrupted(player, entry, packet) {
  return gone(player) || player.isLeavingWorld?.() ||
    player.getForceMovementGeneration?.() !== entry.force ||
    player.getMovementQueue().getBlockMovementGeneration?.() !== entry.hold ||
    player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT) ||
    player.getTeleportSerial() !== entry.serial || !player.getLocation().equals(entry.tile) ||
    player.getMovementQueue().size() > 0 || packet?.type === "move" || packet?.type === "interface_close" ||
    (packet?.type === "varp_transmit" && packet.varpId === RUN_TOGGLE) ||
    player.getInterfaceOpens() !== entry.mainOpens || actionClick(player, packet);
}

function releaseQuestion(player, entry) {
  decisions.delete(player);
  if (entry.bars) clearEmptyDispenser(player);
  if (entry.busyWrite !== undefined) releaseBusy(player, entry.busyWrite);
}

// Some teleports and obstacles take movement without writing busy. Let them finish
// before releasing our bit, unless another writer (including a packed varp) took it.
function releaseBusy(player, write) {
  pendingRelease.delete(player);
  const sender = player.getPacketSender();
  if (!player.isRegistered() || sender.getBusyWrites() !== write) return;
  if (player.isTeleportingReturn() || player.getMovementQueue().isMovementBlocked()) {
    pendingRelease.set(player, write);
    return;
  }
  sender.sendVarbit(BUSY, 0);
}

function retire(player) {
  const entry = decisions.get(player);
  if (!entry) return;
  releaseQuestion(player, entry);
  const sender = player.getPacketSender();
  if (entry.action) {
    if (player.getEnteredAmountAction() !== entry.action) return;
    if (player.getEnteredSyntaxAction() || sender.getInterruptibleInterfaceOpens() !== entry.opens) {
      player.setEnteredAmountAction(null);
    } else sender.abortInputPrompt();
    return;
  }
  if (sender.getChatboxOwner() === entry.owner) {
    // An unrendered chatbox has no mount. Never close a later rendered replacement.
    if (!entry.mount && sender.getSubInterfaceAt(CHATBOX_TARGET)) {
      if (player.getDialogueManager().getOwner() === entry.owner) player.getDialogueManager().reset();
      return;
    }
    sender.closeChatboxFor(entry.owner, entry.mount);
  }
  entry.cancel?.();
}

const nextPage = (event) => onNextLine(event, listMounts.get(event.player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET)));

function checkDecision(event) {
  const { player, packet, clickedMount } = event;
  const entry = decisions.get(player);
  const group = packet?.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet?.type === "widget_action" ? packet.groupId : null;
  if (packet?.type === "dialogue_amount" && event.clickedAmount !== undefined &&
      (entry?.action || amountActions.has(event.clickedAmount)) && event.clickedAmount !== player.getEnteredAmountAction()) {
    event.handled = true;
    return;
  }
  const answer = group === ITEM_STATEMENT || group === STATEMENT;
  const speech = group === CHAT_LEFT || group === CHAT_RIGHT;
  const next = (answer || speech) && nextPage(event);
  if (!next && clickedMount !== undefined && ((answer && entry?.receipt) ||
      ((answer || speech) && dialogueMounts.has(clickedMount))) &&
      clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET)) {
    event.handled = true;
    return;
  }
  if (!entry) return;
  const sender = player.getPacketSender();
  const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
  const opens = sender.getInterruptibleInterfaceOpens();
  const sameBox = sender.getChatboxOwner() === entry.owner;
  if ((entry.busyWrite !== undefined && sender.getBusyWrites() !== entry.busyWrite) ||
      interrupted(player, entry, packet) || opens !== entry.opens || mount !== entry.mount ||
      (entry.action ? player.getEnteredAmountAction() !== entry.action || player.getEnteredSyntaxAction()
        : !sameBox || sender.hasInputPrompt())) return retire(player);
  if (entry.receipt && answer && group === sender.getChatboxGroupId()) {
    event.handled = true;
    return retire(player);
  }
}

// Native pages bypass interface:opened. Pin the next page before another queued reply.
function continueForeman(event) {
  const { player, groupId, clickedMount } = event;
  if (groupId !== CHAT_LEFT && groupId !== CHAT_RIGHT) return;
  const entry = decisions.get(player);
  if (!entry?.cancel || entry.mount?.groupId !== groupId || player.getDialogueManager().getOwner() !== entry.owner) return;
  event.handled = true;
  if (!nextPage(event) && clickedMount !== undefined && clickedMount !== entry.mount) return;
  player.getDialogueManager().handleResume(event.buttonId, event.action);
  rememberPage(player, entry);
}

function rememberPage(player, entry) {
  const sender = player.getPacketSender();
  if (!entry || decisions.get(player) !== entry || sender.getChatboxOwner() !== entry.owner) return;
  entry.opens = sender.getInterruptibleInterfaceOpens();
  entry.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
  if (!entry.mount || entry.mount.groupId === OPTIONS) return;
  dialogueMounts.add(entry.mount);

  // Play redraws the current line without a Continue or a menu selection.
  const manager = player.getDialogueManager(), line = manager.getCurrent();
  if (!line || manager.getOwner() !== entry.owner || entry.line === line) return;
  entry.line = line;
  const redisplay = line.redisplay;
  line.redisplay = function redisplayPage(viewer) {
    redisplay.call(this, viewer);
    if (viewer === player && manager.getCurrent() === line && manager.getOwner() === entry.owner) {
      rememberPage(player, entry);
    }
  };
}

function question(player, title, ...pairs) {
  retire(player);
  const sender = player.getPacketSender(), owner = {};
  function beforeSelect() {
    checkDecision({ player });
    if (decisions.get(player)?.owner !== owner) return false;
    releaseQuestion(player, decisions.get(player));
    return true;
  }
  if (sender.withChatboxOwner(owner, () =>
    core.MultiChatboxPrompt.showPrompt("BlastFurnace", player, title, pairs, beforeSelect))) {
    const entry = { ...snapshot(player), owner };
    decisions.set(player, entry);
    return entry;
  }
}

function useCoffer({ player }) {
  // Other minigames' "Coffer" locs (Bounty Hunter) fall through to their own handlers.
  const location = player.getLocation();
  if (location.getX() < ROOM.minX || location.getX() > ROOM.maxX ||
      location.getY() < ROOM.minY || location.getY() > ROOM.maxY || location.getZ() !== 0) return false;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "blast-furnace-coffer", resume: () => useCoffer({ player }) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (stateOf(player).coffer === 0 && coins(player) === 0) {
    coinsStatement(player, "There are no coins in the coffer or your inventory.");
    return;
  }
  // Empty coffer, rev 241 aaf0f478 t66-73. The deposit title counts carried coins.
  // Wiki: Coffer (Blast Furnace). Withdrawals work on any world.
  const options = [];
  if (Machinery.automated()) {
    options.push("Deposit coins.", () => askAmount(player, "Deposit", coins(player), depositCoins));
  } else if (!stateOf(player).coffer) {
    coinsStatement(player, "You can only deposit coins on a Blast Furnace world.");
    return;
  }
  if (stateOf(player).coffer > 0) {
    // Withdrawal wording inferred from Deposit. Read the balance when selected, after any tick charges.
    options.push("Withdraw coins.", () => askAmount(player, "Withdraw", stateOf(player).coffer, withdrawCoins));
  }
  question(player, "Select an option", ...options, "Cancel", () => {});
}

function askAmount(player, verb, available, then) {
  const title = `${verb} how much? (${core.Misc.insertCommasToNumber(String(available))} coins)`;
  const action = {
    execute(amount) {
      checkDecision({ player });
      if (decisions.get(player)?.action !== action) return;
      decisions.delete(player);
      then(player, Math.floor(Number(amount)));
    },
  };
  amountActions.add(action);
  player.setEnteredAmountAction(action);
  player.getPacketSender().sendEnterAmountPrompt(title);
  decisions.set(player, { ...snapshot(player), action });
}

const FURNACE_HELPER_SCRIPT = 6665;
const PUT_DOWN_SOUND = 2739;
const ORE_IN_FURNACE_SOUND = 1054;
const COFFER_SOUND = 2115;
/** The deposit box's coin pile: coins_100, the obj live draws whatever the total. */
const COINS_100 = 1001;

function depositCoins(player, amount) {
  if (!Machinery.automated()) return;
  const count = Math.min(amount, coins(player), Number.MAX_SAFE_INTEGER - stateOf(player).coffer);
  if (!(count > 0)) return;
  player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, count);
  stateOf(player).coffer += count;
  syncCoffer(player);
  // A deposit sounds synth 2115 and shows the new total in an item box with coins_100 (1001):
  // rsprox.com a9829b21d13e470c8fb74998389a0c03 t792, aaf0f478a9954e2ea02b5c8ce10c21a0 (rev 241).
  player.getPacketSender().sendClientScript(FURNACE_HELPER_SCRIPT, 1).sendSound(COFFER_SOUND);
  receipt(player, new core.ItemStatementDialogue(0, COINS_100,
    `The coffer now contains ${core.Misc.insertCommasToNumber(String(stateOf(player).coffer))} coins.`));
}

function withdrawCoins(player, amount) {
  const state = stateOf(player);
  const wanted = Math.min(amount, state.coffer);
  if (!(wanted > 0)) return;
  // What the coin stack can still hold; the coffer keeps the rest.
  const count = player.getInventory().getAddableAmount(new core.Item(core.ItemIdentifiers.COINS, wanted));
  if (count <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  state.coffer -= count;
  player.getInventory().addItem(new core.Item(core.ItemIdentifiers.COINS, count));
  syncCoffer(player);
}

// --- The foreman's fee, through his transcript.

function wearingCharm(player) {
  return equipped(player, core.Equipment.RING_SLOT) === core.ItemIdentifiers.RING_OF_CHAROS_A_;
}

function foremanCondition({ player, npcId, text, stepId }) {
  if (npcId !== core.NpcIdentifiers.BLAST_FURNACE_FOREMAN) return null;
  const level = player.getSkillManager().getMaxLevel(core.Skill.SMITHING);
  const fee = stepId === CHARM_COIN_CONDITION ? CHARM_FEE : FOREMAN_FEE;
  const answers = {
    "If the player has at least 60 Smithing:": level >= FREE_SMITHING_LEVEL,
    "If the player has less than 60 Smithing:": level < FREE_SMITHING_LEVEL,
    "If the player has fewer than 2,500 coins on them:": coins(player) < FOREMAN_FEE,
    "If the player has 2,500 or more coins on them:": coins(player) >= FOREMAN_FEE,
    "If the player does not have enough coins:": coins(player) < fee,
    "If the player is wearing the Ring of Charos(a):": wearingCharm(player),
    // Chromium ingots (The Giant Dwarf's sequel content) are not in this server.
    "If the player has discovered how to smith chromium ingots:": false,
  };
  return Object.hasOwn(answers, text) ? answers[text] : null;
}

/** "Okay, you can use the furnace for ten minutes." is where the fee is paid. */
function foremanPaid(request) {
  const { player, npcId, text } = request;
  if (npcId !== core.NpcIdentifiers.BLAST_FURNACE_FOREMAN || !String(text).startsWith(FOREMAN_OK_LINE)) return;
  // Playback builds several lines at once. Charge only when the permit line is reached.
  request.before = () => collectFee(player, text.includes("four humans"));
}

function collectFee(player, charm) {
  const fee = charm ? CHARM_FEE : FOREMAN_FEE;
  if (freeSmithing(player)) return statement(player, "You no longer need to pay the foreman.");
  if (charm && !wearingCharm(player)) return statement(player, "You are no longer wearing the ring of charos (a).");
  if (coins(player) < fee) return statement(player, "You don't have enough coins.");
  player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, fee);
  stateOf(player).permitUntil = Date.now() + FOREMAN_PERMIT_MS;
}

function startForeman({ player, npc }, variant) {
  retire(player);
  let entry;
  function beforeSelect() {
    checkDecision({ player });
    return !!entry && decisions.get(player) === entry;
  }
  const request = { player, npc, npcId: core.NpcIdentifiers.BLAST_FURNACE_FOREMAN, variant,
    beforeSelect, afterSelect: () => rememberPage(player, entry), handled: false };
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  const owner = player.getPacketSender().getChatboxOwner();
  if (request.handled && owner) {
    entry = { ...snapshot(player), owner, cancel: request.cancel };
    decisions.set(player, entry);
    rememberPage(player, entry);
  }
  return request.handled;
}

function payForeman(event) {
  return startForeman(event, "right-click-pay-option");
}

function talkForeman(event) {
  return startForeman(event, "standard-dialogue");
}

// --- The conveyor belt and the melting pot.

function primaryTotal(state) {
  return ORES.filter((ore) => ore.primary).reduce((sum, ore) => sum + oreTotal(state, ore.item), 0);
}

function oreTotal(state, item) {
  return (state.ores[item] ?? 0) + state.conveyor.filter((load) => load.item === item)
    .reduce((sum, load) => sum + load.count, 0);
}

function oreRoom(state, ore) {
  if (!ore.primary) return SECONDARY_LIMIT - oreTotal(state, ore.item);
  const room = PRIMARY_LIMIT - primaryTotal(state);
  return ore.item === core.ItemIdentifiers.NICKEL_ORE
    ? Math.min(room, NICKEL_LIMIT - oreTotal(state, ore.item)) : room;
}

function spawnLoad(player, load) {
  const ore = ORES.find((ore) => ore.item === load.item);
  const tile = Math.min(load.tiles, BELT_TILES);
  const npc = pluginApi.spawnNpc({ id: ore.npc, x: BELT_START[0], y: BELT_START[1] - tile, z: 0, wanderRadius: 0 });
  npc?.setScriptedMovement?.(true);
  belt.push({ player, npc, load });
}

/** A t123: the helper precedes the question, and the sound waits for acceptance. */
function askBelt(player) {
  const sender = player.getPacketSender();
  sender.sendClientScript(FURNACE_HELPER_SCRIPT, 1);
  const entry = question(player, "Add all your ore to the furnace?",
    "Yes", () => putOre(player, null, "confirmed"),
    "Yes, and don't ask again.", () => {
      if (putOre(player, null, "confirmed")) skipBeltQuestion.add(player);
    },
    "No", () => {});
  if (!entry) return;
  if (!sender.getVarbit(BUSY) || pendingRelease.get(player) === sender.getBusyWrites()) {
    pendingRelease.delete(player);
    sender.sendVarbit(BUSY, 1);
    entry.busyWrite = sender.getBusyWrites();
  }
}

/** Re-read the inventory, permit, balance and capacity on either positive answer. */
function putOre(player, onlyItemId = null, mode = "direct") {
  const state = stateOf(player);
  if (Machinery.automated() && state.coffer === 0) {
    coinsStatement(player, "You must put money in the coffer to pay the workers.");
    return;
  }
  if (!freeSmithing(player) && Date.now() >= state.permitUntil) {
    statement(player, "You must ask the foreman's permission before using the blast furnace.");
    return;
  }
  if (Object.values(state.bars).some((count) => count >= BAR_LIMIT)) {
    statement(player, "You should collect your bars before making any more.");
    return;
  }
  const inventory = player.getInventory();
  const ores = ORES.filter((ore) => (onlyItemId === null || ore.item === onlyItemId) &&
    inventory.getAmount(ore.item) > 0);
  if (!ores.length) {
    statement(player, "You don't have anything suitable for putting into the blast furnace.");
    return;
  }
  if (mode === "ask" && !skipBeltQuestion.has(player)) return askBelt(player);
  let moved = false;
  let overflow = false;
  for (const ore of ores) {
    if (smithingLevel(player) < ore.level) {
      player.sendMessage(`You need to have level ${ore.level} smithing to put ${itemName(ore.item).toLowerCase()} on the conveyor belt.`);
      continue;
    }
    const held = inventory.getAmount(ore.item);
    const count = Math.min(held, oreRoom(state, ore));
    if (count < held) overflow = true;
    if (count <= 0) continue;
    inventory.deleteNumber(ore.item, count);
    // A t126: the confirmed load first appears at y=4965. A direct load starts at 4966.
    const load = { item: ore.item, count, tiles: mode === "confirmed" && Machinery.automated() ? 1 : 0 };
    state.conveyor.push(load);
    spawnLoad(player, load);
    moved = true;
  }
  if (overflow) {
    statement(player, "You should make sure all your ore smelts before adding any more.");
  } else if (moved) {
    // rsprox rev 241/242 (17 recordings, e.g. 1001645 tick 126); Leagues rev 227-234 said "All your ore ...".
    spam(player, "Your ore goes onto the conveyor belt.");
  }
  if (moved) {
    // e5f91789 t164 and 24d1d2a7 t52: once for placing the load.
    if (mode !== "confirmed") player.getPacketSender().sendClientScript(FURNACE_HELPER_SCRIPT, 1);
    player.getPacketSender().sendSound(PUT_DOWN_SOUND);
    syncContents(player);
  }
  return moved;
}

function putOreOnBelt({ player }) {
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "blast-furnace-belt", resume: () => putOreOnBelt({ player }) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return;
  putOre(player, null, "ask");
}

function useOreOnBelt({ player, itemId }) {
  if (core.ItemDefinition.forId(itemId).isNoted()) {
    statement(player, "There would be no point in smelting that.");
    return;
  }
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "blast-furnace-belt", resume: () => useOreOnBelt({ player, itemId }) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return;
  putOre(player, itemId);
}

function checkPot({ player }) {
  const { ores } = stateOf(player);
  // Prompt wording is ours; no live capture of this menu yet.
  question(player, "Melting pot",
    "Check contents.", () => listPages(player, ORES.map((ore) => `${itemName(ore.item)}: ${ores[ore.item] ?? 0}`)),
    "Empty the furnace.", () => question(player, "Destroy all ore in the furnace?",
      "Yes, destroy it.", () => emptyPot(player), "No.", () => {}),
    "Cancel.", () => player.getPacketSender().sendInterfaceRemoval());
}

function emptyPot(player) {
  landedLoads.delete(player);
  // An early Take waits for the ore that was just thrown away.
  waitingToTake.delete(player);
  stateOf(player).ores = {};
  stateOf(player).conveyor = [];
  for (const ore of [...belt]) {
    if (ore.player !== player) continue;
    if (ore.npc) pluginApi.removeNpc(ore.npc);
    belt.splice(belt.indexOf(ore), 1);
  }
  syncContents(player);
}

function barXp(player, bar) {
  const Items = core.ItemIdentifiers;
  if (bar.barId !== Items.GOLD_BAR) return bar.xp;
  const gauntlets = [Items.GOLDSMITH_GAUNTLETS].includes(equipped(player, core.Equipment.HANDS_SLOT));
  // The Smithing cape's perk, which the max cape has too (Wiki: Smithing cape), as at an ordinary furnace.
  const cape = { player, skill: "SMITHING", result: false };
  pluginApi.emitCustomEvent("skillcape:has-perk", cape);
  return gauntlets || cape.result === true ? bar.xp + GOLDSMITH_GAUNTLETS_BONUS_XP : bar.xp;
}

/** Turns the pot's ore into bars, up to 28 of each in the dispenser, and pours them. */
function smelt(player, automatedLoad = false) {
  // A load that has landed is smelted whatever is still on the belt behind it. Anything else waits for the belt.
  if (landedLoads.has(player) || !automatedLoad && stateOf(player).conveyor.length) return;
  // A load that landed was paid for, even if the coffer is emptied before its bars are made.
  if (!Machinery.canSmelt() || Machinery.automated() && !automatedLoad && stateOf(player).coffer === 0) return;
  const state = stateOf(player);
  let made = false;
  for (const bar of BARS) {
    const room = BAR_LIMIT - (state.bars[bar.barId] ?? 0);
    const count = Math.min(room, ...bar.ingredients.map(([id, amount]) => Math.floor((state.ores[id] ?? 0) / amount)));
    if (count <= 0) continue;
    // Catalyst is consumed for coal bars actually made, after the dispenser limit.
    const inventory = player.getInventory();
    const catalyst = usesCoal(bar) ? Math.min(count, inventory.getAmount(core.ItemIdentifiers.SMITHING_CATALYST)) : 0;
    if (catalyst) inventory.deleteNumber(core.ItemIdentifiers.SMITHING_CATALYST, catalyst);
    for (const [id, amount] of bar.ingredients) state.ores[id] -= amount * count;
    state.bars[bar.barId] = (state.bars[bar.barId] ?? 0) + count;
    player.getSkillManager().addExperiences(core.Skill.SMITHING, barXp(player, bar) * (count + catalyst));
    made = true;
  }
  if (!made) return;
  syncContents(player);
  Machinery.contribution();
  pouring.set(player, 0);
  setDispenser(player, DISPENSER_POURING);
  const dispenser = core.MapObjects.get(BAR_DISPENSER, new core.Location(...BAR_DISPENSER_TILE, 0), null);
  if (dispenser) player.getPacketSender().sendObjectAnimation(dispenser, new core.Animation(LAVA_FLOW_ANIMATION));
  // A gloved smith already at the dispenser cools the bars as they are made, one bar or many
  // (aaf0f478 t168, 4b72f2d7 t66). One who arrives later cools them in takeBars.
  if (automatedLoad && waitingToTake.has(player) && wearsColdGloves(player)) pourFinished(player);
}

// --- The bar dispenser.

function wearsColdGloves(player) {
  const Items = core.ItemIdentifiers;
  return [Items.ICE_GLOVES, Items.SMITHS_GLOVES_I_].includes(equipped(player, core.Equipment.HANDS_SLOT));
}

function cool(player) {
  pouring.delete(player);
  setDispenser(player, DISPENSER_COOL);
}

/** Cold gloves cool bars already made on the Take itself (779bb087: last step t2081, cooled t2082). */
function coolPour(player) {
  if (Machinery.automated() && dispenserState(player) === DISPENSER_POURING && wearsColdGloves(player)) cool(player);
}

/**
 * Whether the player's belt load will pour bars once it lands: the belt runs, the coffer pays, and
 * the pot plus the belt hold a whole recipe (as `smelt` would make it). Coal or tin alone, a
 * stopped belt or an empty coffer pour nothing, so Take answers at once.
 */
function barsComing(player) {
  const state = stateOf(player);
  if ((!state.conveyor.length && !landedLoads.has(player)) || !Machinery.beltRunning() || !Machinery.canSmelt()) return false;
  if (Machinery.automated() && state.coffer === 0) return false;
  const ores = { ...state.ores };
  for (const load of state.conveyor) ores[load.item] = (ores[load.item] ?? 0) + load.count;
  return BARS.some((bar) => (state.bars[bar.barId] ?? 0) < BAR_LIMIT &&
    bar.ingredients.every(([id, amount]) => (ores[id] ?? 0) >= amount));
}

/** A skillmulti reply is routed before dialogue hooks. Retire only our own menu before that dispatch. */
const takeMenus = new Map();
const RUN_TOGGLE = 173;
const CHATBOX_TARGET = (162 << 16) | 568;

function cancelTake(player) {
  const entry = takeMenus.get(player);
  if (!entry) return;
  takeMenus.delete(player);
  if (entry.busyWrite !== undefined) releaseBusy(player, entry.busyWrite);
  if (player.getCreationMenu() !== entry.menu) return;
  const sender = player.getPacketSender();
  if (sender.getSubInterfaceAt(CHATBOX_TARGET) === entry.mount) sender.closeCreationMenu();
  else player.setCreationMenu(null); // A replacement dialogue already owns the chatbox.
}

function checkWait({ player, packet }) {
  const wait = waitingToTake.get(player);
  if (!wait) return;
  const sender = player.getPacketSender();
  if (interrupted(player, wait, packet) || sender.hasInputPrompt() ||
      sender.getInterruptibleInterfaceOpens() !== wait.opens ||
      sender.getSubInterfaceAt(CHATBOX_TARGET) !== wait.mount) waitingToTake.delete(player);
}

function checkTake(event) {
  const { player, packet, clickedMount } = event;
  checkWait({ player, packet });
  const entry = takeMenus.get(player);
  if (packet?.type === "dialogue_continue" && packet.widgetId >>> 16 === SKILLMULTI && clickedMount !== undefined &&
      (entry || menuMounts.has(clickedMount)) && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET)) {
    // Still retire an interrupted menu when a statement has covered its mount.
    event.handled = true;
  }
  if (!entry) return;
  const sender = player.getPacketSender();
  if (player.getCreationMenu() !== entry.menu ||
      (entry.busyWrite !== undefined && sender.getBusyWrites() !== entry.busyWrite) ||
      interrupted(player, entry, packet) || sender.hasInputPrompt() ||
      sender.getInterruptibleInterfaceOpens() !== entry.opens ||
      sender.getSubInterfaceAt(CHATBOX_TARGET) !== entry.mount) cancelTake(player);
}

function stopTakes() {
  waitingToTake.clear();
  for (const player of decisions.keys()) retire(player);
  for (const player of takeMenus.keys()) cancelTake(player);
}

function takeBars({ player }) {
  if (player.isLeavingWorld?.()) return;
  if (decisions.get(player)?.receipt) retire(player);
  coolPour(player);
  const state = stateOf(player);
  const coming = !Object.values(state.bars).some((count) => count > 0) && barsComing(player);
  if (dispenserState(player) === DISPENSER_POURING || coming) {
    waitingToTake.set(player, snapshot(player));
    return;
  }
  waitingToTake.delete(player);
  if (dispenserState(player) === DISPENSER_HOT) {
    if (!wearsColdGloves(player)) {
      statement(player, "The bars are still molten! You need to cool them down.");
      return;
    }
    cool(player);
  }
  const bars = TAKE_ORDER.filter((id) => (state.bars[id] ?? 0) > 0);
  if (!bars.length) {
    setDispenser(player, DISPENSER_EMPTY);
    statement(player, "The dispenser doesn't contain any bars.");
    return;
  }
  if (player.getInventory().getFreeSlots() === 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  // A lone bar goes straight to the receipt (4b72f2d7 t72, 779bb087 t2082).
  // One free slot alone does not make the stored quantity one.
  if (bars.length === 1 && state.bars[bars[0]] === 1) return take(player, bars[0], 1);
  const maxAmount = Math.min(player.getInventory().getFreeSlots(), Math.max(...bars.map((id) => state.bars[id])));
  // rsprox rev 241/242: "What would you like to take?" when several metals wait (1001645 tick 168).
  const title = bars.length > 1 ? "What would you like to take?" : "How many would you like to take?";
  const menu = new core.CreationMenu(title, bars, {
    execute: (barId, amount) => take(player, barId, amount),
  }, { mode: 17, maxAmount });
  const sender = player.getPacketSender();
  sender.sendCreationMenu(menu);
  if (player.getCreationMenu?.() === menu) {
    const entry = { menu, ...snapshot(player), writes: sender.getBusyWrites() };
    if (entry.mount) menuMounts.add(entry.mount);
    takeMenus.set(player, entry);
  }
}

function take(player, barId, amount) {
  if (player.isLeavingWorld?.() || !Number.isSafeInteger(amount) || amount <= 0) return;
  // A later load can pour while the menu is open.
  coolPour(player);
  if (dispenserState(player) === DISPENSER_POURING) return;
  if (dispenserState(player) === DISPENSER_HOT) {
    if (!wearsColdGloves(player)) return;
    cool(player);
  }
  const state = stateOf(player);
  const count = Math.min(amount, state.bars[barId] ?? 0, player.getInventory().getFreeSlots());
  if (count <= 0) return;
  state.bars[barId] -= count;
  player.getInventory().addItem(new core.Item(barId, count));
  // `blast-furnace:bars-taken` { player, itemId, amount }: bars out of the dispenser ("Smelt 100 Mithril Bars").
  pluginApi.emitCustomEvent("blast-furnace:bars-taken", { player, itemId: barId, amount: count });
  syncContents(player);
  const menu = takeMenus.get(player);
  takeMenus.delete(player);
  const name = itemName(barId).toLowerCase();
  // rsprox 1001645 tick 170, 1001957, 1001962: a single bar is "one".
  const quantity = count === 1 ? `one ${name}` : `${count} ${name}s`;
  receipt(player, new core.StatementDialogue(0, `You take ${quantity} from the dispenser.`), true);
  const box = decisions.get(player);
  if (menu?.busyWrite !== undefined) {
    if (box?.bars) box.busyWrite = menu.busyWrite;
    else releaseBusy(player, menu.busyWrite);
  }
  // Ore held back by a full dispenser smelts now there's room.
  smelt(player);
}

function checkDispenser({ player, clickType }) {
  // The empty dispenser (loc 9093) labels op1 "Check", but live answers op1 as Take in every state:
  // rsprox rev 241/242, 894 op1 clicks in 17 recordings open the take menu when the bars arrive or
  // say "The dispenser doesn't contain any bars." (e.g. 1001645 tick 164, 1001943 tick 72).
  if (clickType === 1) return takeBars({ player });
  const { bars } = stateOf(player);
  listPages(player, BARS.map((bar) => `${bar.name}: ${bars[bar.barId] ?? 0}`));
}

/**
 * Swaps one `fromId` for `toId` in its own slot (the used slot when it holds one), keeping the item's meta:
 * a preset bucket (PvP presets) stays a preset copy.
 */
function swapBucket(inventory, fromId, toId, slot) {
  const at = Number.isInteger(slot) && inventory.getItems()[slot]?.getId() === fromId ? slot : inventory.getSlotForItemId(fromId);
  if (at < 0) return false;
  const meta = inventory.getItems()[at].getMeta?.();
  inventory.setItem(at, new core.Item(toId, 1, meta)).refreshItems();
  return true;
}

/** Bucket of water on the dispenser (generic hook: the dispenser's base loc has no name). */
function coolWithWater(event) {
  const { player, objectId, itemId } = event;
  if (objectId !== BAR_DISPENSER || itemId !== core.ItemIdentifiers.BUCKET_OF_WATER) return;
  event.handled = true;
  const recipients = [...new Set([player, ...inRoom])].filter((other) =>
    dispenserState(other) === DISPENSER_HOT &&
    other.getLocation().isWithinDistance(new core.Location(...BAR_DISPENSER_TILE, 0), 5));
  if (!recipients.length) {
    player.sendMessage("Nothing interesting happens.");
    return;
  }
  player.performAnimation(new core.Animation(THROW_WATER_ANIMATION));
  swapBucket(player.getInventory(), core.ItemIdentifiers.BUCKET_OF_WATER, core.ItemIdentifiers.BUCKET, event.slot);
  player.getPacketSender().sendSound(COOL_BARS_SOUND);
  spam(player, "You throw the water over the bars.");
  for (const recipient of recipients) cool(recipient);
}

function fillBucket({ player, slot }) {
  const inventory = player.getInventory();
  const Items = core.ItemIdentifiers;
  if (!inventory.contains(Items.BUCKET)) {
    player.sendMessage("You need a bucket to fill.");
    return;
  }
  player.performAnimation(new core.Animation(FILL_ANIMATION));
  player.getPacketSender().sendSound(FILL_SOUND);
  swapBucket(inventory, Items.BUCKET, Items.BUCKET_OF_WATER, slot);
  spam(player, "You fill the bucket from the sink.");
}

function readGauge({ player }) {
  Machinery.contribute(player);
  player.getPacketSender().sendInterface(TEMPERATURE_GAUGE_INTERFACE);
}

// --- The furnace's clock: the coffer, the belt and the dispensers.

function tickBelt() {
  if (!belt.length) return;
  const landed = new Set();
  for (const ore of [...belt]) {
    if (!Machinery.beltRunning() || Machinery.automated() && stateOf(ore.player).coffer === 0) {
      // Ours: drop a wait for the stalled load, but preserve a wait for bars already pouring.
      if (!pouring.has(ore.player)) waitingToTake.delete(ore.player);
      continue;
    }
    ore.load.tiles++;
    if (ore.load.tiles <= BELT_TILES) {
      ore.npc?.teleportInView(new core.Location(BELT_START[0], BELT_START[1] - ore.load.tiles, 0));
      continue;
    }
    // rsprox 105653: the fall plays the tick after the last step, with the ore standing still. Sent
    // with that step, it played while the client was still walking the ore, a tile short of the
    // pot (issue 7629).
    if (ore.load.tiles === BELT_TILES + 1) {
      ore.npc?.performAnimation(new core.Animation(ORE_FALL_ANIMATION));
      continue;
    }
    if (ore.npc) pluginApi.removeNpc(ore.npc);
    belt.splice(belt.indexOf(ore), 1);
    const state = stateOf(ore.player);
    state.conveyor.splice(state.conveyor.indexOf(ore.load), 1);
    state.ores[ore.load.item] = (state.ores[ore.load.item] ?? 0) + ore.load.count;
    // Several ore types from the same click ride separate NPCs.
    if (!landed.has(ore.player)) ore.player.getPacketSender().sendSound(ORE_IN_FURNACE_SOUND);
    landed.add(ore.player);
    syncContents(ore.player);
    if (Machinery.automated()) {
      landedLoads.add(ore.player);
      continue;
    }
    if (belt.some((other) => other.player === ore.player)) continue;
    smelt(ore.player);
    // The load landed without pouring (a full dispenser, a stalled furnace): an early Take has
    // nothing left to wait for, so a later pour doesn't open the menu unasked.
    if (!pouring.has(ore.player)) waitingToTake.delete(ore.player);
  }
}

function tickDispensers() {
  for (const [player, ticks] of pouring) {
    pouring.set(player, ticks + 1);
    if (ticks + 1 === POUR_TICKS) pourFinished(player);
    if (ticks + 1 === POUR_TICKS + COOL_TICKS) cool(player);
  }
}

/**
 * The bars land hot. rsprox rev 241/242 (17 recordings, all with ice gloves worn): varbit 936 goes
 * 1, 2, 3 for the wearer, 2 and 3 in the same tick or one tick apart, so cold gloves see them
 * cooled at once, and a Take clicked early opens its menu when they are.
 */
function pourFinished(player) {
  setDispenser(player, DISPENSER_HOT);
  if (wearsColdGloves(player)) cool(player);
  checkWait({ player });
  if (!waitingToTake.delete(player)) return;
  // Ours: a dialogue or interface opened meanwhile is left alone.
  if (player.getDialogueManager().isActive?.() || (player.getInterfaceId?.() ?? -1) >= 0) return;
  takeBars({ player });
}

// Busy rises on the tick after the menu or direct receipt appears. A newer
// write, including an unchanged packed bit, belongs to a different action.
function markBusy(player, entry) {
  const sender = player.getPacketSender();
  if (entry.busyWrite !== undefined || sender.getBusyWrites() !== entry.writes || sender.getVarbit(BUSY)) return;
  sender.sendVarbit(BUSY, 1);
  entry.busyWrite = sender.getBusyWrites();
}

function tickCoffers() {
  if (!Machinery.automated()) return;
  for (const player of inRoom) {
    const state = stateOf(player);
    if (state.coffer === 0) continue;
    state.coffer = Math.max(0, state.coffer - COFFER_PER_TICK);
    syncCoffer(player);
  }
}

/** Dispensers before the belt, so bars poured this tick start counting next tick. */
function tick() {
  for (const [player, write] of [...pendingRelease]) releaseBusy(player, write);
  for (const player of decisions.keys()) checkDecision({ player });
  for (const player of waitingToTake.keys()) checkWait({ player });
  for (const player of takeMenus.keys()) checkTake({ player });
  for (const [player, entry] of takeMenus) markBusy(player, entry);
  for (const [player, entry] of decisions) if (entry.bars) markBusy(player, entry);
  Machinery.tick();
  tickDispensers();
  for (const player of landedLoads) {
    landedLoads.delete(player);
    smelt(player, true);
    // Coal that lands first pours nothing: an early Take still waits for the ore behind it.
    if (!pouring.has(player) && !barsComing(player)) waitingToTake.delete(player);
  }
  tickCoffers();
  tickBelt();
  for (const player of inRoom) {
    Machinery.sync(player);
    if (!Machinery.automated() && !belt.some((ore) => ore.player === player)) smelt(player);
  }
}

function registerArea() {
  class BlastFurnaceArea extends core.Area {
    postEnter(mobile) { if (mobile.isPlayer()) enterRoom({ player: mobile }); }
    postLeave(mobile, logout) { if (mobile.isPlayer()) leaveRoom({ player: mobile }); }
    canAttack(attacker, target) { return attacker.isPlayer() && target.isPlayer() ? false : null; }
  }
  pluginApi.registerArea(new BlastFurnaceArea([new core.Boundary(ROOM.minX, ROOM.maxX, ROOM.minY, ROOM.maxY, 0)]));
}

function start() {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1); }
    execute() { tick(); }
  })());
}

function attachFurnace(api) {
  init(api);
  Machinery.attach(api);
  registerArea();
  api.persistAttribute(STATE_ATTRIBUTE);
  api.onServerStartup(start);
  api.onServerShutdown(stopTakes);
  api.onCustomEvent("player:input", checkDecision);
  api.onInterfaceActionClick(continueForeman);
  api.onCustomEvent("interface:opened", checkDecision);
  api.onCustomEvent("player:input", checkTake);
  api.onCustomEvent("interface:opened", checkTake);
  api.onPlayerLogout(logout);
  api.onObjectInteraction("Stairs", { "Climb-down": stairs, "Climb-up": stairs });
  api.onObjectInteraction("Gate", { Open: openAnvilGate });
  api.onObjectInteraction("Coffer", { Use: useCoffer });
  api.onObjectInteraction("Conveyor belt", { "Put-ore-on": putOreOnBelt });
  api.onObjectInteraction("Melting Pot", { Check: checkPot });
  api.onObjectInteraction("Bar dispenser", { Take: takeBars, Check: checkDispenser });
  api.onObjectInteraction("Temperature gauge", { Read: readGauge });
  api.onObjectInteraction("Sink", { "Fill-bucket": fillBucket });
  api.onItemOnObject("Bucket", "Sink", fillBucket);
  api.onItemOnObject("Coal", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Tin ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Copper ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Iron ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Silver ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Gold ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Mithril ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Adamantite ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Runite ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Lead ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject("Nickel ore", "Conveyor belt", useOreOnBelt);
  api.onItemOnObject(coolWithWater);
  api.onNpcInteraction("Blast Furnace Foreman", { Pay: payForeman, "Talk-to": talkForeman });
  api.onNpcDialogueCondition(foremanCondition);
  api.onCustomEvent("npc-dialogue:line", foremanPaid);
}

module.exports = attachFurnace;
Object.assign(module.exports, { oresOf, barsOf, COFFER_PER_TICK, FREE_SMITHING_LEVEL, FOREMAN_FEE, PRIMARY_LIMIT, SECONDARY_LIMIT, VARBIT_COFFER, VARBIT_DISPENSER, DISPENSER_COOL, BAR_DISPENSER_TILE });
module.exports._test = { init, tick, stateOf, putOre, smelt, takeBars, take, fillBucket, foremanCondition, foremanPaid, enterRoom, leaveRoom, logout, coolWithWater, stairs, checkPot, useOreOnBelt, checkDispenser, depositCoins };
