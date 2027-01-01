/**
 * Charter ships (https://oldschool.runescape.wiki/w/Charter_ship), as live OSRS runs them in
 * rsprox recordings 230/350, 234/3276, 235/960, 235/3426, 235/3834, 237/1098, 237/1103 and
 * 237/1105:
 *
 * - Trader Stan and his crew are multi-NPCs on varbit chartering_previous_destination: Talk-to,
 *   Trade, Charter, and once a trip has been made "Charter-to <the last destination>" (op5).
 * - Charter opens the map (sailing_menu) in the main modal with its destination list
 *   (chartering_menu_side) in the side modal. Their client scripts draw one marker and one list
 *   row per row of cache table chartering_destinations, so a click comes back as
 *   sailing_menu:content sub 2k+1 or chartering_menu_side:list_content sub 2k for row k.
 *   The scripts hide the player's current port (the row whose inzone box holds them) and every
 *   destination script 9104 rules out; `available` is that script.
 * - Choosing a port asks "Sail to X for N coins?" unless the warning is off
 *   (settings_warning_confirmation_charter_ships); without the fare it says what it costs and
 *   offers only Choose again / Cancel. The trip takes the coins, closes the map, plays jingle
 *   171 and fades out; the minimap goes a tick later, the player lands on the ship's deck (the
 *   row's port_coord) on the third tick, the screen fades back in on the fourth and the overlay
 *   closes on the sixth. The gangplank (Ladders) takes them ashore.
 * - Death, forced movement or another teleport can interrupt a paid trip. A dying passenger
 *   stays where they fell and keeps the death's movement lock. Ours, as on the ferries: whoever
 *   leaves on the way (a logout, a lost connection, a server stop) has paid, and is on the deck
 *   when they come back.
 * - Trade and Talk-to open that port's own Trading Post: the same goods everywhere, but what is
 *   bought or sold at one port changes nothing at another (portShops). League additions
 *   (ShopStock.LeagueMode.js) go by the shop's name, so every port's copy has them.
 *
 * Fares are not in the cache (chartering_costs is empty): data/charter-ships.json is the Wiki's
 * directed fare table. A worn ring of charos(a) and Cabin Fever each halve a fare; the table's
 * Mos Le'Harmless fares already include Cabin Fever. The rum and bedsheet refusals are the
 * Trader Crewmember and Trader Stan transcripts' own lines.
 */
const fs = require("fs");
const path = require("path");
const { isThere, maySetOff, talkMaySetOff, tileOf } = require("./LastClick");

const { sceneLayers } = require("./AtmosphereOverlay");
const { gone } = require("./ScopedTalks");
const { taken } = require("./Landing");
const CHATBOX = (162 << 16) | 568;
const choices = new Map();
let shutdownCount = 0;

const TABLE = "chartering_destinations";
const ROW_PREFIX = "chartering_destination_";
const MAP_INTERFACE = "sailing_menu";
const MAP_MARKERS = "sailing_menu:content";
const SIDE_INTERFACE = "chartering_menu_side";
const SIDE_LIST = "chartering_menu_side:list_content";
const MAIN_MODAL = (161 << 16) | 16;
const SIDE_MODAL = (161 << 16) | 74;
const SIDE_MODAL_TYPE = 3;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const MODAL_BACKGROUND_SCRIPT = 917;
const RESTORE_CHAT_INPUT = 2158;
const MODAL_BACKGROUND = [-1, -1];
/** Interface event flags: op1 on every marker and list slot, two per table row. */
const OP1_FLAGS = 1 << 1;
const SLOTS_PER_ROW = 2;
const FADE_OVERLAY = 174;
const FADE_MESSAGE = (FADE_OVERLAY << 16) | 4;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const SAIL_JINGLE = 171;
const SAIL_JINGLE_LENGTH_MS = 4500;
const MINIMAP_OFF = 2;
const MINIMAP_TICKS = 1;
const LAND_TICKS = 3;
const FADE_IN_TICKS = 4;
const CLOSE_OVERLAY_TICKS = 6;

const PREVIOUS_DESTINATION_VARBIT = "chartering_previous_destination";
const CONFIRM_WARNING_VARBIT = "settings_warning_confirmation_charter_ships";
const SAILING_CONTENT_VARBIT = "content_restrict_sailing_serverside";
const MINIMAP_STATE_VARBIT = "minimap_state";
const BUSY_VARBIT = "busy";
const PREVIOUS_DESTINATION_ATTRIBUTE = "charter-ships:previous-destination";
const SKIP_CONFIRMATION_ATTRIBUTE = "charter-ships:skip-confirmation";
/** All Settings > Warnings: "Charter Ships confirmation" (on: sail without the fare question). */
const SKIP_CONFIRMATION_SETTING = 294;

const CABIN_FEVER = "cabin_fever";
const TRADING_POST_SHOP_ID = 1354; // shops.json "Trader Stan's Trading Post"
/** Each port's copy of the Trading Post is this plus its table row: clear of shops.json, custom shops and plugin shops. */
const PORT_SHOP_BASE_ID = 900000;
const TRADERS = ["Trader Crewmember", "Trader crewmember", "Trader Stan"];
const CHARTER_TO = "Charter-to ";
const CURRENT_PORT_VARIANT = "right-click-charter-to-current-location";
const RUM_OBJS = ["karamja_rum", "tbwt_banana_in_karamja_rum", "tbwt_sliced_banana_in_karamja_rum"];
const BEDSHEET_OBJ = "ahoy_bedsheet";
const ECTO_BEDSHEET_OBJ = "ahoy_bedsheetgreen";

/**
 * Client script 9104 (port, destination) by row: what the destination needs, and the ports it
 * can't be reached from. Tempestus and Barracuda HQ are never offered; Crandor only during
 * Dragon Slayer I, where the crew refuse it.
 */
const RULES = {
  portsarim: { notFrom: ["musapoint", "pandemonium", "piscarilius", "landsend"] },
  mosleharmless: { needs: [{ varp: "fever_quest", min: 140 }, { varp: "priestperil", min: 61 }], notFrom: ["portphasmatys"] },
  musapoint: { notFrom: ["portsarim", "pandemonium"] },
  portphasmatys: { needs: [{ varp: "priestperil", min: 61 }], notFrom: ["mosleharmless"] },
  shipyard: { needs: [{ varp: "mm_main", min: 2 }, { varp: "grandtree", min: 160 }] },
  porttyras: { needs: [{ varp: "regicide_quest", min: 15 }] },
  prifddinas: { needs: [{ varbit: "sote", min: 200 }] },
  piscarilius: { needs: [{ varbit: "zeah_playerhasvisited", min: 1 }], notFrom: ["portsarim", "landsend"] },
  landsend: { needs: [{ varbit: "zeah_playerhasvisited", min: 1 }], notFrom: ["portsarim", "piscarilius"] },
  fortis: { needs: [{ varbit: "varlamore_visited", min: 1 }] },
  aldarin: { needs: [{ varbit: "varlamore_visited", min: 1 }], notFrom: ["sunsetcoast"] },
  sunsetcoast: { needs: [{ varbit: "varlamore_visited", min: 1 }], notFrom: ["aldarin"] },
  tempestus: { never: true },
  crandor: { needs: [{ varp: "dragonquest", min: 2, max: 9 }] },
  pandemonium: { needs: [{ varbit: "sailing_intro", min: 16 }], notFrom: ["portsarim", "musapoint"] },
  summer_shore: { needs: [{ varbit: "tt", min: 12 }] },
  red_rock: { needs: [{ varbit: "trr", min: 12 }] },
  barracuda_hq: { never: true },
  deepfin_point: { needs: [{ varbit: "deepfin_point_visited", min: 1 }] },
  port_roberts: { needs: [{ varbit: "port_roberts_visited", min: 1 }] },
};
const CRANDOR = "crandor";
/** The Great Conch's port, The Summer Shore (Wiki: The Great Conch), as the cache's charter row. */
const GREAT_CONCH_PORT = "summer_shore";

let core = null;
let pluginApi = null;
let rows = null;
let fareData = null;
/** Each player's voyage under way ({ landing, landed }); a second trip waits until it ends. */
const voyages = new Map();
/** The trader each player is chartering with ({ npc, npcId }), for their lines, and the tile they asked on (`from`). */
const traders = new WeakMap();

function loadFares() {
  const file = path.join(__dirname, "data", "charter-ships.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  return { fares: data.fares ?? {}, cabinFeverIncluded: new Set(data.cabinFeverIncluded ?? []) };
}

function fares() {
  fareData ??= loadFares();
  return fareData;
}

function coord(packed) {
  return { x: (packed >>> 14) & 0x3fff, y: packed & 0x3fff, z: (packed >>> 28) & 0x3 };
}

/** The table's rows in row order, as the client scripts walk them. */
function destinations() {
  if (rows) return rows;
  const { CacheDefinitions } = core;
  const table = CacheDefinitions.getDbTableId(TABLE);
  const column = (name) => CacheDefinitions.getDbColumn(table, name);
  const [id, name, inlineName, port, zone, restricted] = [
    column(`${ROW_PREFIX}id`), column(`${ROW_PREFIX}name`), column(`${ROW_PREFIX}inline_name`),
    column(`${ROW_PREFIX}port_coord`), column(`${ROW_PREFIX}inzone`), column("restricted_content"),
  ];
  rows = CacheDefinitions.getDbTableRows(table).map((row, index) => {
    const [low, high] = row.column(zone).map((value) => coord(Number(value)));
    return {
      index,
      slug: String(CacheDefinitions.getDbRowName(row.id) ?? "").slice(ROW_PREFIX.length),
      id: row.int(id),
      name: row.string(name),
      inlineName: row.string(inlineName) || row.string(name),
      deck: row.int(port) ? coord(row.int(port)) : null,
      zone: low && high && (low.x || high.x) ? { low, high } : null,
      restricted: row.int(restricted) === 1,
    };
  });
  return rows;
}

function rowBySlug(slug) {
  return destinations().find((row) => row.slug === slug) ?? null;
}

function varbit(player, name) {
  const id = core.CacheDefinitions.getVarbitId(name);
  return id == null ? 0 : player.getPacketSender().getVarbit(id);
}

function setVarbit(player, name, value) {
  const id = core.CacheDefinitions.getVarbitId(name);
  if (id != null) player.getPacketSender().sendVarbit(id, value);
}

function varp(player, name) {
  const id = core.CacheDefinitions.getVarpId(name);
  return id == null ? 0 : player.getPacketSender().getVarp(id);
}

/** Client script 7334: the port whose zone holds the tile, or null. */
function portAt(location) {
  if (!location?.getX) return null;
  const [x, y, z] = [location.getX(), location.getY(), location.getZ?.() ?? 0];
  return destinations().find(({ zone }) => zone && z === zone.low.z
    && x >= zone.low.x && x <= zone.high.x && y >= zone.low.y && y <= zone.high.y) ?? null;
}

function meets(player, need) {
  const value = need.varp ? varp(player, need.varp) : varbit(player, need.varbit);
  return value >= need.min && (need.max == null || value <= need.max);
}

/** Client script 9104: whether the map offers `destination` from `port`. */
function available(player, port, destination) {
  if (!destination) return false;
  if ((port?.restricted || destination.restricted) && varbit(player, SAILING_CONTENT_VARBIT) !== 1) return false;
  const rule = RULES[destination.slug] ?? {};
  if (rule.never) return false;
  if (port && rule.notFrom?.includes(port.slug)) return false;
  return (rule.needs ?? []).every((need) => meets(player, need));
}

function wearingCharosRing(player) {
  const ringId = Number(player.getEquipment?.()?.get?.(core.Equipment.RING_SLOT)?.getId?.() ?? -1);
  return ringId === core.ItemIdentifiers.RING_OF_CHAROS_A_;
}

function questComplete(player, key) {
  const request = { player, key, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** The Wiki fare from one port to another, before discounts; null without a route. */
function fareBetween(from, to) {
  const fare = fares().fares[`${from}|${to}`];
  return Number.isFinite(fare) ? fare : null;
}

/** Wiki: a ring of charos(a) or Cabin Fever halves the fare, both quarter it. */
function fareFor(player, port, destination) {
  const base = port && destination ? fareBetween(port.name, destination.name) : null;
  if (base == null) return null;
  let multiplier = 1;
  if (wearingCharosRing(player)) multiplier /= 2;
  const included = fares().cabinFeverIncluded;
  if (!included.has(port.name) && !included.has(destination.name) && questComplete(player, CABIN_FEVER)) multiplier /= 2;
  return Math.floor(base * multiplier);
}

function formatCoins(amount) {
  return amount.toLocaleString("en-US");
}

function hasAny(player, names) {
  const inventory = player.getInventory();
  return names.some((name) => {
    const id = core.CacheDefinitions.getObjId(name);
    return id != null && inventory.contains(id);
  });
}

/** What a refusal condition in the traders' transcripts is about, by its prose. */
function refusalCarried(player, text) {
  const value = String(text).toLowerCase();
  if (value.includes("does not have")) return null;
  if (value.includes("ectoplasm")) return hasAny(player, [ECTO_BEDSHEET_OBJ]);
  if (value.includes("bedsheet")) return hasAny(player, [BEDSHEET_OBJ]);
  if (value.includes("rum")) return hasAny(player, RUM_OBJS);
  return null;
}

function carriesRefused(player) {
  return hasAny(player, [...RUM_OBJS, BEDSHEET_OBJ, ECTO_BEDSHEET_OBJ]);
}

/** The first condition in the steps (depth first) whose test passes. */
function findCondition(steps, test) {
  for (const step of steps ?? []) {
    if (step?.type === "condition" && test(step)) return step;
    for (const nested of [step?.steps, ...(step?.options ?? []).map((option) => option.steps)]) {
      const found = findCondition(nested, test);
      if (found) return found;
    }
  }
  return null;
}

/** The trader as this player sees them: the multi-NPC's variant carries the name and lines. */
function traderOf(event) {
  return { npc: event.npc ?? null, npcId: event.definition?.getId?.() ?? event.npcId ?? event.npc?.getId?.(), from: tileOf(event.player) };
}

// Only explicit refusals and Charter-to's current-port question belong to us.
// Ordinary Talk-to and group 219 keep their existing dialogue consumers.
const crewTalks = new Map();
const crewMounts = new WeakSet();
/** How many amount and text prompts each player has answered: one answered within a tick is never seen armed. */
const promptAnswers = new WeakMap();
const NPC_LINE = 231, PLAYER_LINE = 217, STATEMENT = 229, ITEM_BOX = 193;
const CREW_BOXES = new Set([NPC_LINE, PLAYER_LINE, STATEMENT, ITEM_BOX]);

/**
 * Whether the player could still be in the talk begun here. An ordinary window (All Settings, equipment stats, the XP
 * drops setup) leaves the chatbox up beside it, so it ends nothing. An answered prompt has had the chatbox since, and the bank has the player.
 */
function checkpoint(player) {
  const queue = player.getMovementQueue();
  const from = tileOf(player), serial = player.getTeleportSerial(), casts = player.getTeleportStarts();
  const force = player.getForceMovementGeneration?.(), block = queue.getBlockMovementGeneration?.();
  const answers = promptAnswers.get(player);
  const stops = shutdownCount;
  return () => stops === shutdownCount && !core.Server?.isShuttingDown() && !gone(player)
    && !player.isLeavingWorld?.() && !player.isForceMoving?.() && !queue.isMovementBlocked()
    && force === player.getForceMovementGeneration?.() && block === queue.getBlockMovementGeneration?.()
    && serial === player.getTeleportSerial() && casts === player.getTeleportStarts() && isThere(player, { from })
    && answers === promptAnswers.get(player)
    && player.getInterfaceId() !== core.Bank.MAIN_INTERFACE_ID && !player.getCreationMenu();
}

function pinCrewBox(player, talk) {
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() !== talk.owner) return false;
  talk.mount = sender.getSubInterfaceAt(CHATBOX);
  if (!talk.mount) return false;
  if (CREW_BOXES.has(talk.mount.groupId)) crewMounts.add(talk.mount);
  talk.valid = checkpoint(player);
  return true;
}

function endCrewTalk(player) {
  const talk = crewTalks.get(player);
  if (!talk) return;
  crewTalks.delete(player);
  // A creation menu can replace the physical mount but leave our logical owner.
  player.getPacketSender().closeChatboxFor(talk.owner, talk.mount);
  talk.cancel();
  talk.task.stop();
}

function currentCrewBox(player, talk) {
  const sender = player.getPacketSender();
  return talk.valid() && sender.getChatboxOwner() === talk.owner && sender.getSubInterfaceAt(CHATBOX) === talk.mount;
}

function startCrewTalk(request) {
  const { player } = request;
  endCrewTalk(player);
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  if (!request.cancel) return request.handled === true;
  const owner = player.getDialogueManager().getOwner();
  const talk = { owner, cancel: request.cancel };
  if (!owner || !pinCrewBox(player, talk)) return request.handled === true;
  crewTalks.set(player, talk);
  talk.task = new (class extends core.Task {
    constructor() { super(1, talk, false); }
    execute() {
      if (!currentCrewBox(player, talk)) endCrewTalk(player);
    }
  })();
  core.TaskManager.submit(talk.task);
  return true;
}

function continueCrewBox(event) {
  const { player, groupId, clickedMount } = event;
  const talk = crewTalks.get(player);
  if (!talk || !CREW_BOXES.has(groupId) || groupId !== talk.mount.groupId) return;
  if (!currentCrewBox(player, talk)) return endCrewTalk(player);
  event.handled = true;
  if (clickedMount !== undefined && clickedMount !== talk.mount) return;
  player.getDialogueManager().handleResume(event.buttonId, event.slot ?? event.action);
  if (crewTalks.get(player) === talk && !pinCrewBox(player, talk)) endCrewTalk(player);
}

function guardCrewReply(input) {
  const { player, packet, clickedMount } = input;
  const talk = crewTalks.get(player);
  if (talk && !currentCrewBox(player, talk)) endCrewTalk(player);
  if (clickedMount === undefined || (packet?.type !== "dialogue_continue" && packet.type !== "widget_action")) return;
  const group = packet.widgetId >>> 16;
  if (!CREW_BOXES.has(group)) return;
  const current = player.getPacketSender().getSubInterfaceAt(CHATBOX);
  if (clickedMount !== current && (crewMounts.has(clickedMount)
      || (current?.groupId === group && crewMounts.has(current)))) input.handled = true;
}

/** Plays the trader's lines from the transcript condition `test` picks; false if none played. */
function playCondition(player, trader, test) {
  const request = {
    player,
    npc: trader?.npc ?? null,
    npcId: trader?.npcId,
    select: (steps) => findCondition(steps, test)?.steps ?? [],
    handled: false,
  };
  return startCrewTalk(request);
}

/** Rum or a bedsheet stops a charter with the trader's own refusal. */
function refuseCargo(player, trader) {
  if (!carriesRefused(player)) return false;
  return playCondition(player, trader, (step) => refusalCarried(player, step.text) === true);
}

function sendFade(player, out, scope) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  const sender = player.getPacketSender();
  sender.sendString("", FADE_MESSAGE);
  const mount = sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  pluginApi.emitCustomEvent("boss-hud:reset", { player, scope });
  return mount;
}

function mapInterface() {
  return core.CacheDefinitions.getInterfaceId(MAP_INTERFACE);
}

// A reply can arrive before the next task tick, or after a covering window has closed.
function rememberChoice(player, choice) {
  const sender = player.getPacketSender();
  Object.assign(choice, {
    forceGeneration: player.getForceMovementGeneration?.() ?? 0,
    blockGeneration: player.getMovementQueue().getBlockMovementGeneration?.() ?? 0,
    trader: traders.get(player), serial: player.getTeleportSerial(), casts: player.getTeleportStarts(),
    main: sender.getSubInterfaceAt(MAIN_MODAL), chat: sender.getSubInterfaceAt(CHATBOX),
    opens: sender.getInterruptibleInterfaceOpens(), mainOpens: player.getInterfaceOpens(),
  });
  choices.set(player, choice);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, false); }
    execute() {
      if (!currentChoice(player, choice)) return this.stop();
      if (choice.side && !choice.checked) {
        choice.checked = true;
        claimBusy(player, choice);
      }
    }
    stop() {
      if (choices.get(player) === choice) retireChoice(player);
      super.stop();
    }
  })());
}

function currentChoice(player, choice) {
  if (!choice || choices.get(player) !== choice) return false;
  const sender = player.getPacketSender();
  return !core.Server?.isShuttingDown() && !gone(player) && !player.isLeavingWorld?.()
    && !player.isForceMoving?.() && !player.getMovementQueue().isMovementBlocked()
    && (player.getForceMovementGeneration?.() ?? 0) === choice.forceGeneration
    && (player.getMovementQueue().getBlockMovementGeneration?.() ?? 0) === choice.blockGeneration
    && player.getTeleportSerial() === choice.serial && player.getTeleportStarts() === choice.casts
    && traders.get(player) === choice.trader && choice.trader?.from.equals(player.getLocation())
    && sender.getInterruptibleInterfaceOpens() === choice.opens && player.getInterfaceOpens() === choice.mainOpens
    && !sender.hasInputPrompt() && !player.getCreationMenu()
    && sender.getSubInterfaceAt(CHATBOX) === choice.chat && sender.getSubInterfaceAt(MAIN_MODAL) === choice.main
    && (choice.side
      ? player.getInterfaceId() === mapInterface() && (!choice.main || choice.main.groupId === mapInterface())
        && sender.getSubInterfaceAt(SIDE_MODAL) === choice.side && sender.getChatboxGroupId() < 0 && !choice.chat
      : player.getInterfaceId() < 0 && !choice.main && sender.getChatboxOwner() === choice);
}

function claimBusy(player, owner) {
  const sender = player.getPacketSender();
  if (varbit(player, BUSY_VARBIT) || sender.isBusyModal() || player.getInterfaceId() === core.Bank.MAIN_INTERFACE_ID) return;
  setVarbit(player, BUSY_VARBIT, 1);
  owner.write = sender.getBusyWrites();
}

function finishBusy(player, owner) {
  const sender = player.getPacketSender();
  if (owner.write !== sender.getBusyWrites() || sender.isBusyModal() || player.getInterfaceId() === core.Bank.MAIN_INTERFACE_ID) return true;
  if (player.isTeleportingReturn() || (!player.isDyingReturn() && player.getMovementQueue().isMovementBlocked())) return false;
  setVarbit(player, BUSY_VARBIT, 0);
  return true;
}

function releaseBusy(player, owner) {
  if (finishBusy(player, owner)) return;
  // A teleport can hand movement straight to an obstacle without either writing busy.
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, owner, false); }
    execute() {
      if (!player.isRegistered() || finishBusy(player, owner)) this.stop();
    }
  })());
}

function retireChoice(player) {
  const choice = choices.get(player);
  if (!choice) return;
  choices.delete(player);
  const sender = player.getPacketSender();
  if (!choice.side) {
    // A covering interface can replace the mount without ending the native dialogue.
    const manager = player.getDialogueManager();
    if (manager.getOwner() === choice) manager.reset();
    return sender.closeChatboxFor(choice, choice.chat);
  }
  sender.closeSubInterfaceMount(choice.side);
  const main = sender.getSubInterfaceAt(MAIN_MODAL);
  if (main === choice.main && (!main || main.groupId === mapInterface()) && player.getInterfaceOpens() === choice.mainOpens) {
    if (main) sender.closeSubInterfaceMount(main);
    if (player.getInterfaceId() === mapInterface()) player.setInterfaceId(-1);
  }
  releaseBusy(player, choice);
}

function beforeReply(input) {
  const { player, packet } = input;
  if ((packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") && player.getPacketSender().hasInputPrompt()) {
    promptAnswers.set(player, (promptAnswers.get(player) ?? 0) + 1);
    retireChoice(player);
  }
  guardCrewReply(input);
}

function openMap(player) {
  if (voyages.has(player) || player.isLeavingWorld?.() || core.Server?.isShuttingDown()) return;
  retireChoice(player);
  const sender = player.getPacketSender();
  // The server has Sailing, so the six Sailing ports are on the map.
  setVarbit(player, SAILING_CONTENT_VARBIT, 1);
  const markers = core.CacheDefinitions.getComponentId(MAP_MARKERS);
  const list = core.CacheDefinitions.getComponentId(SIDE_LIST);
  const last = destinations().length * SLOTS_PER_ROW - 1;
  sender.sendClientScript(MODAL_BACKGROUND_SCRIPT, ...MODAL_BACKGROUND);
  sender.sendInterface(mapInterface());
  const side = sender.mountSubInterface(SIDE_MODAL, core.CacheDefinitions.getInterfaceId(SIDE_INTERFACE), SIDE_MODAL_TYPE);
  sender.sendInterfaceFlagsRange(markers, 0, last, OP1_FLAGS);
  sender.sendInterfaceFlagsRange(list, 0, last, OP1_FLAGS);
  rememberChoice(player, { side });
}

function setPreviousDestination(player, destination) {
  player.setAttribute(PREVIOUS_DESTINATION_ATTRIBUTE, destination.id);
  setVarbit(player, PREVIOUS_DESTINATION_VARBIT, destination.id);
}

function aboard(player, voyage) {
  return !taken(player) && !player.getForceMovement() && isThere(player, { from: voyage.origin })
    && voyage.casts === player.getTeleportStarts();
}

function releaseVoyage(player, voyage) {
  if (voyage.released) return;
  voyage.released = true;
  if (voyage.hidden && varbit(player, MINIMAP_STATE_VARBIT) === MINIMAP_OFF) setVarbit(player, MINIMAP_STATE_VARBIT, 0);
  const movement = player.getMovementQueue();
  if (!player.isDyingReturn() && movement.getBlockMovementGeneration() === voyage.hold) movement.setBlockMovement(false);
  releaseBusy(player, voyage);
}

function cancelVoyage(player) {
  const voyage = voyages.get(player);
  if (!voyage) return;
  voyages.delete(player);
  releaseVoyage(player, voyage);
  voyage.layers.close();
}

/** Any teleport but the voyage's own landing ends it, wherever it sends the passenger. */
function voyageInterrupted(mobile) {
  retireChoice(mobile);
  const voyage = mobile.isPlayer?.() ? voyages.get(mobile) : undefined;
  if (voyage && !voyage.landing) cancelVoyage(mobile);
}

/** Puts the passenger on the deck of the port they paid for. */
function land(player, voyage) {
  const { from, to } = voyage;
  voyage.landed = true;
  voyage.landing = true;
  player.moveTo(new core.Location(to.deck.x, to.deck.y, to.deck.z));
  voyage.landing = false;
  pluginApi.emitCustomEvent("charter-ships:arrived", { player, from, to, fromPort: from?.name, toPort: to.name });
}

/** A passenger who leaves on the way (a logout, a lost connection) lands at once: the fare is paid. */
function landNow({ player }) {
  endCrewTalk(player);
  retireChoice(player);
  traders.delete(player);
  const voyage = voyages.get(player);
  if (!voyage) return;
  if (!voyage.landed && aboard(player, voyage)) land(player, voyage);
  cancelVoyage(player);
}

/** A server stop saves the passengers without a logout. They land first, free to play on if it is called off. */
function landEveryone() {
  shutdownCount++;
  for (const player of [...crewTalks.keys()]) endCrewTalk(player);
  for (const player of [...choices.keys()]) landNow({ player });
  for (const player of [...voyages.keys()]) landNow({ player });
}

/**
 * The captured trip: pay, fade out, land on the deck on the third tick, fade back in. Its ticks
 * act only while the voyage is still the player's own and they are alive and logged in.
 */
function sail(player, destination, fare, dontAskAgain = false) {
  if (voyages.has(player)) return;
  if (player.isLeavingWorld?.() || !maySetOff(player, { from: traders.get(player)?.from })) {
    return;
  }
  // The fare was worked out when the question was asked; a ring of charos taken off since makes it dearer, so
  // ask again at the fare it is now rather than charge the old one. Away from any port there is no fare to charge.
  const port = portOf(player);
  // The map's own rule (script 9104) is asked again too: a quest stage, a visit or the port the player now
  // stands at can have changed since the destination was picked, and the question doesn't settle it.
  if (destination === port || !available(player, port, destination)) {
    return;
  }
  const now = fareFor(player, port, destination);
  if (now === null) return;
  if (now !== fare) {
    // Never skipped or settled by the earlier answer: the player has not seen this fare yet.
    offerFare(player, destination, now, { reask: true });
    return;
  }
  const inventory = player.getInventory();
  if (inventory.getAmount(core.ItemIdentifiers.COINS) < fare) {
    offerFare(player, destination, fare);
    return;
  }
  // The deck must be a place the passenger may go before the fare is taken: a league area still locked refuses
  // here ("You haven't unlocked that area yet.") rather than taking the coins and sending them back on landing
  // (Wiki: Charter ship). Only the destination is asked (TeleportHandler.destinationAllowed): a voyage is no teleport,
  // so it leaves a teleblock running, as before.
  if (!core.TeleportHandler.destinationAllowed(player, new core.Location(destination.deck.x, destination.deck.y, destination.deck.z))) {
    return;
  }
  const voyage = {
    landing: false, landed: false, from: port, to: destination,
    origin: tileOf(player), casts: player.getTeleportStarts(), layers: sceneLayers(player), hud: {},
  };
  voyages.set(player, voyage);
  setPreviousDestination(player, destination);
  if (dontAskAgain) setSkipConfirmation(player, true);
  inventory.deleteNumber(core.ItemIdentifiers.COINS, fare);
  inventory.refreshItems?.();
  const sender = player.getPacketSender();
  sender.sendTypedMessage(core.ChatType.SPAM, `You pay ${formatCoins(fare)} coins and sail to ${destination.inlineName}.`);
  sender.sendJingle(SAIL_JINGLE, SAIL_JINGLE_LENGTH_MS, { silenceFirst: true });
  voyage.layers.darken(() => sendFade(player, true, voyage.hud));
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true).reset();
  voyage.hold = movement.getBlockMovementGeneration();
  let tick = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      if (voyages.get(player) !== voyage) {
        this.stop();
        return;
      }
      if (!player.isRegistered() || taken(player) || (!voyage.landed && !aboard(player, voyage))) return this.stop();
      tick++;
      if (tick === MINIMAP_TICKS) {
        if (!varbit(player, MINIMAP_STATE_VARBIT)) {
          setVarbit(player, MINIMAP_STATE_VARBIT, MINIMAP_OFF);
          voyage.hidden = true;
        }
        claimBusy(player, voyage);
      }
      if (tick === LAND_TICKS) {
        land(player, voyage);
      }
      if (tick === FADE_IN_TICKS) {
        releaseVoyage(player, voyage);
        voyage.layers.lift(() => sendFade(player, false, voyage.hud), false);
      }
      if (tick >= CLOSE_OVERLAY_TICKS) this.stop();
    }

    /** Stopped from outside while still under way, the voyage is cancelled, not landed. */
    stop() {
      if (voyages.get(player) === voyage) cancelVoyage(player);
      super.stop();
    }
  })());
}

function skipConfirmation(player) {
  return player.getAttribute(SKIP_CONFIRMATION_ATTRIBUTE) === true;
}

function setSkipConfirmation(player, skip) {
  player.setAttribute(SKIP_CONFIRMATION_ATTRIBUTE, skip);
  setVarbit(player, CONFIRM_WARNING_VARBIT, skip ? 1 : 0);
}

function confirmationSettingClicked(request) {
  if (request.settingId !== SKIP_CONFIRMATION_SETTING) return;
  request.handled = true;
  setSkipConfirmation(request.player, !skipConfirmation(request.player));
}

/** The tick each re-asked fare question was opened on, so a click already in flight on that tick is not its answer. */
const reaskedAt = new WeakMap();

/**
 * Live's prompts: the fare question, or (short of coins) just what it costs. `reask` marks a question opened
 * because the fare changed after the player answered: it is always shown (even with "don't ask again" on), and
 * ignores an answer arriving on the tick it opened, which can only be a second click aimed at the old question.
 */
function offerFare(player, destination, fare, { reask = false, fromMap = false } = {}) {
  // The map restores chat before the question (5ed5d2d9 t11526), or on direct payment
  // (dcbee996 t699). Neither a later Yes nor Charter-to closes another map.
  retireChoice(player);
  if (fromMap) player.getPacketSender().sendClientScript(RESTORE_CHAT_INPUT);
  const cancel = () => {};
  function ask(title, ...options) {
    const choice = {};
    // Native options reach interface hooks before resume. MultiChatboxPrompt consumes
    // the option before those hooks can compare the mount recorded at enqueue time.
    const manager = player.getDialogueManager();
    const question = new core.OptionDialogue(0, {
      executeOption(index) {
        if (!currentChoice(player, choice)) {
          if (choices.get(player) === choice) retireChoice(player);
          return;
        }
        choices.delete(player);
        player.getPacketSender().sendInterfaceRemoval();
        options[index - 1][1]();
      },
    }, ...options.map(([label]) => label)).setTitle(title);
    manager.startDialogues(new core.DialogueChainBuilder().add(question), choice);
    if (manager.getOwner() === choice) rememberChoice(player, choice);
  }
  const chooseAgain = () => openMap(player);
  if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < fare) {
    // Script 58 on cb49e38e t23102 and 557a43e9 t517 differs from the crew transcript.
    ask(`You need ${formatCoins(fare)} coins to sail to ${destination.name}.`,
      ["Choose again.", chooseAgain],
      ["Cancel.", cancel]);
    return;
  }
  if (!reask && skipConfirmation(player)) {
    sail(player, destination, fare);
    return;
  }
  if (reask) reaskedAt.set(player, core.World.getProcessCycle());
  const answer = (dontAskAgain) => {
    if (reask && reaskedAt.get(player) === core.World.getProcessCycle()) {
      offerFare(player, destination, fare, { reask: true });
      return;
    }
    sail(player, destination, fare, dontAskAgain);
  };
  ask(`Sail to ${destination.name} for ${formatCoins(fare)} coins?`,
    ["Yes.", () => answer(false)],
    ["Choose again.", chooseAgain],
    ["Yes, and don't ask again.", () => answer(true)],
    ["Cancel.", cancel]);
}

/** The port the player is chartering from: their own tile's, else the trader's they spoke to. */
function portOf(player) {
  return portAt(player.getLocation()) ?? portAt(traders.get(player)?.npc?.getLocation?.());
}

/** A destination picked on the map or list, or by Charter-to. */
function choose(player, destination, fromMap = false) {
  if (voyages.has(player) || player.isLeavingWorld?.() || !destination) return false;
  const trader = traders.get(player) ?? null;
  const port = portOf(player);
  if (destination === port || !available(player, port, destination)) return false;
  if (destination.slug === CRANDOR) {
    retireChoice(player);
    if (fromMap) player.getPacketSender().sendClientScript(RESTORE_CHAT_INPUT);
    playCondition(player, trader, (step) => /crandor/i.test(step.text ?? ""));
    return true;
  }
  const fare = fareFor(player, port, destination);
  if (fare == null) return false;
  offerFare(player, destination, fare, { fromMap });
  return true;
}

/** Charter: the map, unless the player carries rum or a bedsheet. */
function charter(event) {
  const { player } = event;
  const trader = traderOf(event);
  if (refuseCargo(player, trader)) return true;
  traders.set(player, trader);
  openMap(player);
  return true;
}

/** Charter-to <port>: straight to the last destination; at that port the crew ask why. */
function charterToLast(event) {
  const { player, definition, clickType } = event;
  const label = definition?.getActions?.()?.[clickType - 1];
  if (!TRADERS.includes(definition?.getName?.()) || !String(label ?? "").startsWith(CHARTER_TO)) return;
  event.handled = true;
  const trader = traderOf(event);
  if (refuseCargo(player, trader)) return;
  traders.set(player, trader);
  const previous = Number(player.getAttribute(PREVIOUS_DESTINATION_ATTRIBUTE) ?? 0);
  const destination = destinations().find((row) => row.id === previous && row.id !== 0);
  if (destination && destination === portAt(player.getLocation())) {
    const request = { player, npc: trader.npc, npcId: trader.npcId, variant: CURRENT_PORT_VARIANT, exact: true, handled: false };
    if (startCrewTalk(request)) return;
  }
  if (!choose(player, destination)) openMap(player);
}

/** A marker on the map (sub 2k+1) or a row of the list (sub 2k) for table row k. */
function chooseOnMap(event) {
  const buttonId = Number(event.buttonId ?? 0);
  const component = ((event.groupId ?? (buttonId >>> 16)) << 16) | (event.childId ?? (buttonId & 0xffff));
  const markers = core.CacheDefinitions.getComponentId(MAP_MARKERS);
  const list = core.CacheDefinitions.getComponentId(SIDE_LIST);
  if (component !== markers && component !== list) return;
  event.handled = true;
  const { player } = event;
  const choice = choices.get(player);
  if (!choice?.side) return;
  const mount = component === markers ? choice.main : choice.side;
  if (mount && "clickedMount" in event && event.clickedMount !== mount) return;
  if (!currentChoice(player, choice)) return retireChoice(player);
  const destination = destinations()[Math.floor(Number(event.slot ?? -1) / SLOTS_PER_ROW)];
  choose(player, destination, true);
}

function answerFare(event) {
  if (event.buttonId !== core.OptionDialogue.OPTIONS_WIDGET_ID) return;
  const { player } = event;
  const choice = choices.get(player);
  if (!choice || choice.side) return;
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() !== choice || sender.getSubInterfaceAt(CHATBOX) !== choice.chat) return;
  const manager = player.getDialogueManager();
  if (manager.getOwner() !== choice) return;
  event.handled = true;
  if (choice.chat && "clickedMount" in event && event.clickedMount !== choice.chat) return;
  manager.handleResume(event.buttonId, event.slot ?? event.action);
}

// The world click closes the map before the walk to the shop. Only a trader's Trade
// requests the recorded restore (cb49e38e t23112), never a generic modal teardown.
function tradeFromMap({ player, packet, handled }) {
  if (handled || packet.type !== "npc_option") return;
  const choice = choices.get(player);
  if (!choice?.side || !currentChoice(player, choice)) return;
  const definition = core.World.getNpcs().get(packet.index)?.getCurrentDefinition(player);
  if (TRADERS.includes(definition?.getName()) && definition.getActions()[packet.clickType - 1] === "Trade") {
    choice.tradeCycle = core.World.getProcessCycle();
  }
}

/** Closing the map closes its list and frees the player. */
function mapClosed({ player, interfaceId }) {
  const choice = choices.get(player);
  if (!choice?.side || interfaceId !== mapInterface()) return;
  retireChoice(player);
  const sender = player.getPacketSender();
  if (choice.tradeCycle !== undefined && choice.tradeCycle === core.World.getProcessCycle() && !sender.hasInputPrompt() && !sender.hasModalInterface()) {
    sender.sendClientScript(RESTORE_CHAT_INPUT);
  }
}

/** Talk-to's "Charter ship" step (crew) or charter map step (Trader Stan) opens the map. */
function transcriptOpensMap(event) {
  if (!TRADERS.includes(event.definition?.getName?.())) return;
  const opens = (event.action === "open_interface" && event.target === "Charter ship") || /charter map/i.test(event.text ?? "");
  if (!opens || !talkMaySetOff(event)) return;
  event.handled = true;
  event.end = true;
  const { player } = event;
  const trader = traderOf(event);
  traders.set(player, trader);
  const valid = checkpoint(player);
  // The conversation closes the chatbox as it ends, so the map opens the tick after.
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      // A newer main modal owns this target; do not replace it with the old map.
      const sender = player.getPacketSender();
      if (valid() && !sender.hasInputPrompt() && traders.get(player) === trader && !sender.hasModalInterface() && player.getInterfaceId() < 0) openMap(player);
    }
  })());
}

/** Talk-to's prose conditions: what the player carries; the map itself handles Crandor. */
function answerTranscriptCondition({ player, definition, text }) {
  if (!TRADERS.includes(definition?.getName?.())) return null;
  const value = String(text).toLowerCase();
  // "What brings you all the way out here?" is only asked of the crew at the Great Conch.
  if (value === "at the great conch") return portAt(player.getLocation?.())?.slug === GREAT_CONCH_PORT;
  if (value.includes("does not have")) return !carriesRefused(player);
  if (value.includes("crandor")) return false;
  return refusalCarried(player, text);
}

/** shops.json binds only some of the cache's crewmember variants; every one of them trades. */
function openTradingPost({ player }) {
  return core.ShopManager.open(player, TRADING_POST_SHOP_ID);
}

/**
 * A Trading Post for every port, each with its own stock, for the shop loader: "There is a separate shop instance at each
 * of the charter ship locations", all with the same goods (Wiki: Trader Stan's Trading Post, revision 15361626).
 * rsprox.net 3467 opens Port Sarim's as inventory trader_stan_shop, 1695 the Cothon's as trader_shop_fortis.
 */
function portShops() {
  const file = path.join(core.GameConstants.DEFINITIONS_DIRECTORY, "shops.json");
  const base = JSON.parse(fs.readFileSync(file, "utf8")).find((shop) => shop.id === TRADING_POST_SHOP_ID);
  if (!base) return [];
  return destinations().filter((port) => port.zone)
    .map((port) => ({ ...base, id: PORT_SHOP_BASE_ID + port.index, npcInteractions: [] }));
}

/** The Trading Post, however it is opened (Trade, Talk-to), is the one of the port the player is at. */
function openPortShop(event) {
  if (event.shopId !== TRADING_POST_SHOP_ID) return;
  const port = portAt(event.player.getLocation?.());
  if (port && core.ShopManager.open(event.player, PORT_SHOP_BASE_ID + port.index, true)) event.allow = false;
}

function restore({ player }) {
  if (!player) return;
  setVarbit(player, PREVIOUS_DESTINATION_VARBIT, Number(player.getAttribute(PREVIOUS_DESTINATION_ATTRIBUTE) ?? 0));
  if (skipConfirmation(player)) setVarbit(player, CONFIRM_WARNING_VARBIT, 1);
}

function start(api) {
  core = api.core;
  pluginApi = api;
}

module.exports = {
  name: "CharterShips",
  description: "Charter ship crew: pay a fare to sail between ports on the map, or trade with them, with Ring of Charos discounts and Sailing ports.",
  members: true,
  _test: {
    destinations, portAt, portOf, available, fareBetween, fareFor, choose, sail, offerFare, openMap,
    charter, charterToLast, chooseOnMap, mapClosed, transcriptOpensMap, answerTranscriptCondition, confirmationSettingClicked,
    traders, portShops,
    reset: () => { rows = null; fareData = null; },
    PREVIOUS_DESTINATION_ATTRIBUTE, SKIP_CONFIRMATION_ATTRIBUTE,
  },
  register(api) {
    start(api);
    api.persistAttribute(PREVIOUS_DESTINATION_ATTRIBUTE, 0);
    api.persistAttribute(SKIP_CONFIRMATION_ATTRIBUTE, false);
    api.onPlayerLogin(restore);
    api.onPlayerLogout(landNow);
    api.onServerShutdown(landEveryone);
    api.onCustomEvent("settings:setting-clicked", confirmationSettingClicked);
    api.core.Mobile.onBeforeTeleport(voyageInterrupted);
    api.registerDefinitionSource("shops", { name: "charter-ships", load: portShops });
    api.onCanShop(openPortShop);
    api.onNpcsInteraction(TRADERS, { Charter: charter, Trade: openTradingPost });
    api.onNpcInteraction(charterToLast);
    api.onCustomEvent("player:input", beforeReply);
    api.onCustomEvent("player:world-input", tradeFromMap);
    api.onInterfaceActionClick(chooseOnMap);
    api.onInterfaceActionClick(answerFare);
    api.onInterfaceActionClick(continueCrewBox);
    api.onCustomEvent("interface:closed", mapClosed);
    api.onCustomEvent("npc-dialogue:action", transcriptOpensMap);
    api.onNpcDialogueCondition(answerTranscriptCondition);
  },
};
