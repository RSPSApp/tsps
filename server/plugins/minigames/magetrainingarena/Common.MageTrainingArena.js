/**
 * Mage Training Arena: what the units share - the plugin api, plugins/minigames/data/
 * mage-training-arena.json with its gameval names resolved to cache ids, Pizazz Points (saved
 * per player, capped per type), the overlays and messages.
 */
const fs = require("fs");
const path = require("path");

const POINT_TYPES = ["telekinetic", "alchemist", "enchantment", "graveyard"];
const POINTS_ATTRIBUTE = (type) => `mage-training-arena:${type}-points`;
const HAT_GIVEN_ATTRIBUTE = "mage-training-arena:hat-given";
/** Bones to Peaches bought from the Rewards Guardian: the Graveyard lets it be cast. */
const PEACHES_UNLOCKED_ATTRIBUTE = "mage-training-arena:bones-to-peaches";
/** (161 << 16) | 8: the toplevel's overlay slot, as other minigame HUDs. */
const OVERLAY_HUD_UID = (161 << 16) | 8;

let api = null;
let core = null;
let data = null;
let ids = null;
const rooms = new Map();

// The garden is within the map envelope used by the bot. The HUD belongs
// inside doorway 10721, along the stairs and passage to the portal room.
// Cache 243 collision and world 619 t2335-2352 (see the hall note).
const HALL_INTERIOR = [
  [3361, 3365, 3300, 3302],
  [3357, 3369, 3303, 3307],
  [3362, 3364, 3308, 3313],
  [3359, 3367, 3314, 3322],
];

function resolve(names, lookup, kind) {
  const out = {};
  for (const [key, name] of Object.entries(names)) {
    if (key.startsWith("_")) continue;
    const id = lookup(name);
    if (id === null || id === undefined) throw new Error(`[MageTrainingArena] unknown ${kind} ${name}`);
    out[key] = id;
  }
  return out;
}

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  rooms.clear();
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "mage-training-arena.json"), "utf8"));
  const cache = core.CacheDefinitions;
  ids = {
    npcs: resolve(data.names.npcs, (name) => cache.getNpcId(name), "npc"),
    locs: resolve(data.names.locs, (name) => cache.getLocId(name), "loc"),
    items: resolve(data.names.items, (name) => cache.getObjId(name), "item"),
    varbits: resolve(data.names.varbits, (name) => cache.getVarbitId(name), "varbit"),
    interfaces: resolve(data.names.interfaces, (name) => cache.getInterfaceId(name), "interface"),
    components: resolve(data.names.components, (name) => cache.getComponentId(name), "component"),
  };
}

/** Runs `action` once, `ticks` game ticks from now. */
function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function message(key, values = {}) {
  return data.messages[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
}

/** A number as live writes them in the rooms' lines: "2,528", "36,608" (rsprox 1757). */
const formatNumber = (value) => Number(value).toLocaleString("en-GB");

/** A message box (229), as the Graveyard's and Alchemists' deposits and the leaving summaries are (rsprox 1757). */
function mesbox(player, text) {
  core.StatementDialogue.send(player, text);
}

/** A filtered game message (chat type 105), as live sends the rooms' smaller lines (rsprox 1757). */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

/** Whether the message box is up: the deposit's "dialogue box" the Wiki's break leaves open. Other chatboxes don't count. */
function boxOpen(player) {
  return (player.getPacketSender().getChatboxGroupId?.() ?? -1) === ids.interfaces.messageBox;
}

/** "3 blood runes, 3 death runes and 4 water runes": the runes given, in `order`, as the leaving summaries list them. */
function runeList(given, order) {
  const parts = order.filter((rune) => given[rune] > 0).map((rune) => `${given[rune]} ${rune} rune${given[rune] === 1 ? "" : "s"}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

/** Gives the runes to the pack, or the floor when they don't fit. */
function giveRunes(player, given) {
  const { Item, ItemOnGroundManager } = core;
  for (const [rune, amount] of Object.entries(given)) {
    const id = ids.items[rune];
    const inventory = player.getInventory();
    // A free slot cannot take the excess of an existing stack. Check each
    // kind separately as a previous rune may have taken the last free slot.
    const room = inventory.getAddableAmount(new Item(id, amount));
    if (room > 0) inventory.adds(id, room);
    if (room < amount) {
      const excess = new Item(id, amount - room);
      ItemOnGroundManager.registerLocation(player, excess, player.getLocation().clone());
    }
  }
}

/** Magic XP, returning what the player actually gained (the world's and a league's rates included). */
function gainMagicXp(player, amount) {
  const skills = player.getSkillManager();
  const before = skills.getExperience?.(core.Skill.MAGIC);
  skills.addExperiences(core.Skill.MAGIC, amount);
  const after = skills.getExperience?.(core.Skill.MAGIC);
  return typeof before === "number" && typeof after === "number" ? Math.round((after - before) * 10) / 10 : amount;
}

/**
 * Clue scrolls and caskets aren't allowed in any of the rooms (Wiki: Mage_Training_Arena); a scroll box is clue
 * scrolls in a box. A clue bottle, nest or geode isn't one until opened, and the Wiki doesn't name them.
 */
const CLUE_ITEM = /^(clue scroll|scroll box|casket|reward casket) \(/i;

function carriesClue(player) {
  return (player.getInventory().getItems?.() ?? []).some((item) => {
    const id = item?.getId?.() ?? -1;
    return id > 0 && CLUE_ITEM.test(core.ItemDefinition.forId(id)?.getName?.() ?? "");
  });
}

/** A room's portal refuses a player carrying a clue scroll or casket; true when refused. */
function refuseClues(player) {
  if (!carriesClue(player)) return false;
  player.sendMessage(message("noClues"));
  return true;
}

const toLocation = ([x, y, z]) => new core.Location(x, y, z ?? 0);

/** Whether a tile is inside [minX, maxX, minY, maxY, z?] (any of `levels` when given). */
function inBox(location, [minX, maxX, minY, maxY, z], levels = null) {
  const x = location.getX();
  const y = location.getY();
  const plane = location.getZ();
  if (levels ? !levels.includes(plane) : plane !== (z ?? 0)) return false;
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

// --- Pizazz Points

function points(player, type) {
  return Math.max(0, Number(player.getAttribute(POINTS_ATTRIBUTE(type))) || 0);
}

/** "You can't hold any more Telekinetic Pizazz Points." for a point type. */
const capLine = (type) => message("pointsCapped", { type: type[0].toUpperCase() + type.slice(1) });

/** Adds (or with a negative amount, spends) points, up to the type's cap; returns what changed. */
function addPoints(player, type, amount) {
  const cap = data.points.caps[type];
  const before = points(player, type);
  const after = Math.max(0, Math.min(cap, before + Math.floor(amount)));
  player.setAttribute(POINTS_ATTRIBUTE(type), after);
  refreshHat(player);
  if (after !== before) refreshLobbyPoint(player, type);
  if (amount > 0 && after === cap && before + amount > cap) player.sendMessage(capLine(type));
  return after - before;
}

/**
 * A player already at a room's cap may still go in, warned first (Wiki: Pizazz_points). No capture
 * has the warning, so it is the cap's own line; true when it was sent.
 */
function warnIfCapped(player, type) {
  if (points(player, type) < data.points.caps[type]) return false;
  player.sendMessage(capLine(type));
  return true;
}

/** A room's award: the points after "minigame:points" (a league's tier passive multiplies them), added. */
function awardPoints(player, type, amount) {
  const award = { player, minigame: "mage-training-arena", points: amount };
  api.emitCustomEvent("minigame:points", award);
  return addPoints(player, type, award.points);
}

/** The hat for these points: energised at 300 of each type, full at 600 (Wiki: Progress_hat). */
function hatFor(player) {
  const lowest = Math.min(...POINT_TYPES.map((type) => points(player, type)));
  if (lowest >= data.points.hatFull) return ids.items.hatFull;
  if (lowest >= data.points.hatEnergised) return ids.items.hatEnergised;
  return ids.items.hatDull;
}

const hatIds = () => [ids.items.hatDull, ids.items.hatEnergised, ids.items.hatFull];

/** The hat carried or worn shows the points: it brightens as they grow, and dulls when spent. */
function refreshHat(player) {
  const want = hatFor(player);
  const inventory = player.getInventory();
  for (const id of hatIds()) {
    if (id === want || !inventory.contains(id)) continue;
    inventory.deleteNumber(id, 1);
    inventory.adds(want, 1);
  }
  const { Equipment, Item } = core;
  const equipment = player.getEquipment?.();
  const head = equipment?.get?.(Equipment.HEAD_SLOT);
  if (head && hatIds().includes(head.getId()) && head.getId() !== want) {
    equipment.set(Equipment.HEAD_SLOT, new Item(want, 1));
    equipment.refreshItems?.();
    player.getUpdateFlag?.()?.flag?.(core.Flag?.APPEARANCE);
  }
}

function ownsHat(player) {
  return core.Bank.owns(player, hatIds());
}

// --- Overlays

// A maze may open its HUD before the hall's leave hook runs. A different
// activity may also have reused the same slot, even with the same group.
const hallDisplays = new WeakMap();
const roomDisplays = new WeakMap();

function sendOverlay(player, interfaceId) {
  const sender = player.getPacketSender();
  const overlays = interfaceId === ids.interfaces.lobby ? hallDisplays : roomDisplays;
  const mount = sender.mountSubInterface(OVERLAY_HUD_UID, interfaceId, 1);
  if (sender.getSubInterfaceAt(OVERLAY_HUD_UID) === mount) overlays.set(player, mount);
}

const LOBBY_TOTAL = {
  telekinetic: "lobbyTelekinetic",
  alchemist: "lobbyAlchemist",
  enchantment: "lobbyEnchantment",
  graveyard: "lobbyGraveyard",
};

// The shop reads varps, but the hall underneath it has four text widgets.
// Spending points must update those too, without reopening a covered HUD.
function refreshLobbyPoint(player, type) {
  const mount = hallDisplays.get(player);
  if (!mount || player.getPacketSender().getSubInterfaceAt(OVERLAY_HUD_UID) !== mount) return;
  player.getPacketSender().sendString(formatNumber(points(player, type)), ids.components[LOBBY_TOTAL[type]]);
}

function closeOverlay(player, overlays = roomDisplays) {
  const mount = overlays.get(player);
  if (!mount) return;
  overlays.delete(player);
  player.getPacketSender().closeSubInterfaceMount(mount);
}

function closeHallDisplay(player) {
  closeOverlay(player, hallDisplays);
}

function registerRoom(name, area) {
  rooms.set(name, area);
  api.registerArea(area);
}

function roomAt(player) {
  for (const [name, area] of rooms) if (inBox(player.getLocation(), data[name].bounds, data[name].levels ?? null)) return area;
  return null;
}

/** The arena is a safe activity, including for Hardcore Ironmen (Wiki). */
function keepItemsOnDeath(event) {
  if (roomAt(event.player)) event.shouldDrop = false;
}

function respawnInHall(event) {
  const area = roomAt(event.player);
  if (!area) return;
  event.handled = true;
  if (area === rooms.get("graveyard")) addPoints(event.player, "graveyard", -10);
  // Clear room-only items and settle its rewards before the respawn is saved.
  area.leave(event.player, false);
  if (event.player.getArea() === area) event.player.setArea(null);
  event.player.moveTo(toLocation(data.lobby.arrive));
}

function attach(api) {
  api.onShouldDropItemsOnDeath(keepItemsOnDeath);
  api.onPlayerDeath(respawnInHall);
}

module.exports = {
  init, later, attach, registerRoom, roomAt, message, formatNumber, mesbox, spam, boxOpen, runeList, giveRunes, gainMagicXp, carriesClue, refuseClues,
  toLocation, inBox, points, addPoints, warnIfCapped, awardPoints, hatFor, hatIds, refreshHat, ownsHat, sendOverlay, refreshLobbyPoint, closeHallDisplay, closeOverlay,
  HALL_INTERIOR, POINT_TYPES, POINTS_ATTRIBUTE, HAT_GIVEN_ATTRIBUTE, PEACHES_UNLOCKED_ATTRIBUTE,
  get api() { return api; },
  get core() { return core; },
  get data() { return data; },
  get ids() { return ids; },
};
