/**
 * The load-out menu, interface 971 (pvp_tut_2026_setup_interface): one tab each for the final fight (Expert), the one
 * before it (Intermediate) and Combo Eating. The client draws a tab from the pvptut_loadout_* varbits, where a slot holds
 * an item's place in the tab's list, and moves things in its own copy before it tells the server. Both have to end up
 * with the same load-out, so the rules here are its own: pvptut_loadout_menuop, _insert and _rearrange.
 */
const Common = require("./Common.PeteKayer");

const { data } = Common;
const { loadouts } = data;
const { tabs, wornSlots } = loadouts;
const LOADOUTS_ATTRIBUTE = "pete-kayer:loadouts";
const MENU = "pvp_tut_2026_setup_interface";
const MODAL = "toplevel_osrs_stretch:mainmodal";
const TAB_VARBIT = "pvptut_loadout_default_tab";
const COMBO = "combo";
const INVENTORY_SIZE = 28;
/** The slot an item is worn in, by the cache's param. A two-handed weapon has none, so it is only ever carried. */
const WORN_SLOT_PARAM = 1564;
/** Of anything the tab's limits don't name (the enum's default). */
const USUAL_LIMIT = 1;
const EXAMINE = 10;
const OP1 = 1 << 1;
const OP10 = 1 << EXAMINE;
const DRAGGED_WITHIN = (layers) => layers << 17;
const DRAG_TARGET = 1 << 20;

const cache = () => Common.core.CacheDefinitions;
const menuId = () => cache().getInterfaceId(MENU);
const component = (tab, part) => cache().getComponentId(`${MENU}:${tab.letter}${part}`);
const tabNamed = (name) => tabs.find((tab) => tab.name === name);

const listOf = (tab) => cache().getEnumValues(tab.items);
/** The item a load-out's value stands for, or -1; 0 is an empty slot. */
const itemOf = (tab, value) => (value > 0 ? Number(listOf(tab).get(value) ?? -1) : -1);
const limitOf = (tab, id) => Number(cache().getEnumValues(tab.limits).get(id) ?? USUAL_LIMIT);
/** The list the other way round: item id to its place. No list has a thing twice. */
const placesIn = (tab) => new Map([...listOf(tab)].map(([value, id]) => [Number(id), Number(value)]));
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const fits = (tab, value, slot) => cache().getItem(itemOf(tab, value))?.params?.get(WORN_SLOT_PARAM) === slot;

/**
 * Without what is over an item's limit. The client marks that, counting what is worn first (pvptut_loadout_drawloadout),
 * and asks for it to be discarded.
 */
function withinLimits(tab, { worn, inventory, spellbook }) {
  const given = new Map();
  const allowed = (value) => {
    given.set(value, (given.get(value) ?? 0) + 1);
    return given.get(value) <= limitOf(tab, itemOf(tab, value)) ? value : 0;
  };
  const slots = Object.keys(worn).map(Number).sort((a, b) => b - a);
  return { worn: Object.fromEntries(slots.map((slot) => [slot, allowed(worn[slot])])), inventory: inventory.map(allowed), spellbook };
}

/** What a tab holds until the player changes it. Wiki: the Expert, Intermediate and Combo eating kits (Equipment). */
function original(tab) {
  const places = placesIn(tab);
  const place = (name) => places.get(cache().getObjId(name)) ?? 0;
  const worn = Object.entries(tab.starts.worn).map(([name, item]) => [wornSlots[name], place(item)]);
  return { worn: Object.fromEntries(worn), inventory: tab.starts.inventory.map(place), spellbook: loadouts.startingSpellbook };
}

/** What is saved: item ids, since a place in the list is another thing once a later cache has it in another order. */
function packed(tab, { worn, inventory, spellbook }) {
  const id = (value) => Math.max(0, itemOf(tab, value));
  return { worn: Object.fromEntries(Object.entries(worn).map(([slot, value]) => [slot, id(value)])), inventory: inventory.map(id), spellbook };
}

/**
 * A saved load-out, or null for anything that isn't a whole one. A slot is empty if the cache's list no longer has its
 * item, or no longer lets it be worn there.
 */
function unpacked(tab, saved) {
  if (!isObject(saved?.worn) || !Array.isArray(saved.inventory) || saved.inventory.length !== INVENTORY_SIZE) return null;
  const places = placesIn(tab);
  // Only looked up, never compared: a damaged save can hold a value that throws when it is made a number.
  const place = (id) => places.get(id) ?? 0;
  const worn = Object.values(wornSlots).map((slot) => [slot, place(saved.worn[slot])]);
  const spellbooks = [...cache().getEnumValues(loadouts.spellbooks).values()].map(Number);
  return {
    worn: Object.fromEntries(worn.map(([slot, value]) => [slot, fits(tab, value, slot) ? value : 0])),
    inventory: saved.inventory.map(place),
    spellbook: spellbooks.includes(saved.spellbook) ? saved.spellbook : loadouts.startingSpellbook,
  };
}

/** Every saved tab, by its name. */
function savedTabs(player) {
  const saved = player.getAttribute(LOADOUTS_ATTRIBUTE);
  return isObject(saved) ? saved : {};
}

const loadoutOf = (player, tab) => unpacked(tab, savedTabs(player)[tab.name]) ?? original(tab);

function send(player, tab, loadout) {
  const prefix = `pvptut_loadout_${tab.letter}`;
  loadout.inventory.forEach((value, slot) => Common.varbit(player, `${prefix}_inv_${String(slot).padStart(2, "0")}`, value));
  for (const [name, slot] of Object.entries(wornSlots)) Common.varbit(player, `${prefix}_worn_${name}`, loadout.worn[slot] ?? 0);
  // 0 is the standard spellbook to the server, but to the client it is one not picked yet, which it calls Ancient Magicks.
  for (const name of tab.spellbookVarbits) Common.varbit(player, name, loadout.spellbook || loadouts.standardShownBy);
}

/** Opens on a tab: 0 Expert, 1 Intermediate, 2 Combo eating. */
function open(player, index = 0) {
  const sender = player.getPacketSender();
  for (const tab of tabs) send(player, tab, loadoutOf(player, tab));
  Common.varbit(player, TAB_VARBIT, index);
  sender.sendSubInterface(cache().getComponentId(MODAL), menuId(), 0);
  for (const tab of tabs) {
    sender.sendInterfaceFlagsRange(component(tab, "inventory"), 0, INVENTORY_SIZE - 1, OP1 | OP10 | DRAGGED_WITHIN(2) | DRAG_TARGET);
    for (const slot of Object.values(wornSlots)) {
      sender.sendInterfaceFlagsRange(component(tab, `slot${slot}`), 1, 1, OP1 | OP10 | DRAGGED_WITHIN(3) | DRAG_TARGET);
    }
    sender.sendInterfaceFlagsRange(component(tab, "trash"), -1, -1, DRAG_TARGET);
    sender.sendInterfaceFlagsRange(component(tab, "menu"), 1, listOf(tab).size - 1, OP1 | OP10 | DRAGGED_WITHIN(3));
    sender.sendInterfaceFlagsRange(component(tab, "spellbook_menu"), 1, cache().getEnumValues(loadouts.spellbooks).size, OP1);
  }
}

let parts;
/** The tab and part of the menu a component is, or undefined: { tab, part }, and the slot it is for if it is worn. */
function partOf(uid) {
  // Kept: looking a component up by name goes through all of them.
  parts ??= new Map(tabs.flatMap((tab) => [
    ...["inventory", "menu", "trash", "spellbook_menu"].map((part) => [component(tab, part), { tab, part }]),
    ...Object.values(wornSlots).map((slot) => [component(tab, `slot${slot}`), { tab, part: "worn", slot }]),
  ]));
  return parts.get(uid);
}

/** Everything a load-out holds, to compare it by. */
const contents = ({ worn, inventory, spellbook }) => [...Object.values(wornSlots).map((slot) => worn[slot] ?? 0), ...inventory, spellbook].join();

/** Saved only if the click changed something. It is drawn again either way: the client has moved things in its own copy. */
function change(player, tab, edit) {
  const loadout = loadoutOf(player, tab);
  const before = contents(loadout);
  edit(loadout);
  if (contents(loadout) !== before) {
    player.setAttribute(LOADOUTS_ATTRIBUTE, { ...savedTabs(player), [tab.name]: packed(tab, loadout) });
  }
  send(player, tab, loadout);
}

/** Into the first free slot from `from` on, starting again at the top. */
function add({ inventory }, value, from) {
  for (let i = 0; i < INVENTORY_SIZE; i++) {
    const slot = (from + i) % INVENTORY_SIZE;
    if (!inventory[slot]) return void (inventory[slot] = value);
  }
}

const isOpen = (player) => player.getPacketSender().isSubInterfaceOpen(menuId());

function click({ player, buttonId, slot, opId }) {
  const where = partOf(buttonId);
  if (!where || !isOpen(player)) return true;
  const { tab, part } = where;
  if (opId === EXAMINE) {
    const { inventory, worn } = loadoutOf(player, tab);
    const id = itemOf(tab, part === "menu" ? slot : part === "worn" ? worn[where.slot] : inventory[slot]);
    if (id > 0) Common.core.examineItem(player, id, 1);
  } else if (part === "menu") {
    if (itemOf(tab, slot) > 0) change(player, tab, (loadout) => add(loadout, slot, 0));
  } else if (part === "spellbook_menu") {
    const spellbook = cache().getEnumValues(loadouts.spellbooks).get(slot - 1);
    if (spellbook != null && tab.spellbookVarbits.length > 0) change(player, tab, (loadout) => void (loadout.spellbook = Number(spellbook)));
  } else {
    discard(player, tab, part === "worn" ? { worn: where.slot } : { carried: slot });
    player.getPacketSender().sendSound(loadouts.discardSound, 100, 0);
  }
  return true;
}

function discard(player, tab, { worn, carried }) {
  change(player, tab, (loadout) => {
    if (worn != null) loadout.worn[worn] = 0;
    else if (loadout.inventory[carried]) loadout.inventory[carried] = 0;
  });
}

/** From the list, onto a slot; or from one slot to another or the bin. Things stay within their tab. */
function drag(event) {
  const { player, packet } = event;
  // Every click on any widget comes by here.
  if (packet.type !== "widget_drag") return;
  const from = partOf(packet.sourceWidgetId);
  if (!from) return;
  event.handled = true;
  const to = partOf(packet.targetWidgetId);
  if (!to || to.tab !== from.tab || !isOpen(player)) return;
  const target = place(to, packet.targetSlot);
  if (from.part === "menu") {
    if (target && itemOf(from.tab, packet.sourceSlot) > 0) change(player, from.tab, (loadout) => insert(from.tab, loadout, packet.sourceSlot, target));
    return;
  }
  const source = place(from, packet.sourceSlot);
  if (!source) return;
  if (to.part === "trash") discard(player, from.tab, source.half === "worn" ? { worn: source.slot } : { carried: source.slot });
  else if (target) change(player, from.tab, (loadout) => swap(from.tab, loadout, source, target));
}

/** A slot of the load-out: which half of it, and which one. */
function place({ part, slot }, sub) {
  if (part === "worn") return { half: "worn", slot };
  return part === "inventory" && Number.isInteger(sub) && sub >= 0 && sub < INVENTORY_SIZE ? { half: "inventory", slot: sub } : null;
}

function insert(tab, loadout, value, { half, slot }) {
  if (half === "worn") {
    if (fits(tab, value, slot)) loadout.worn[slot] = value;
  } else if (itemOf(tab, loadout.inventory[slot]) > 0) add(loadout, value, slot);
  else loadout.inventory[slot] = value;
}

function swap(tab, loadout, from, to) {
  const moved = loadout[from.half][from.slot] ?? 0;
  const there = loadout[to.half][to.slot] ?? 0;
  if (!moved || (to.half === "worn" && !fits(tab, moved, to.slot))) return;
  if (there && from.half === "worn" && !fits(tab, there, from.slot)) return;
  loadout[to.half][to.slot] = moved;
  loadout[from.half][from.slot] = there;
}

/** Draws an open menu again. The server drops a click made at 0 hitpoints, but the client has acted on it by then. */
function redraw(player) {
  if (isOpen(player)) for (const tab of tabs) send(player, tab, loadoutOf(player, tab));
}

/** What a challenge hands out: { worn, inventory }, each a list of [slot, item id]. */
function kit(player, name) {
  const tab = tabNamed(name);
  const { worn, inventory } = withinLimits(tab, loadoutOf(player, tab));
  const items = (half) => Object.entries(half).map(([slot, value]) => [Number(slot), itemOf(tab, value)]).filter(([, id]) => id > 0);
  return { worn: items(worn), inventory: items(inventory) };
}

/** The spellbook a tab is set to: 0 the standard one, 1 Ancient Magicks, 2 Lunar. */
const spellbook = (player, name) => loadoutOf(player, tabNamed(name)).spellbook;

/** Everything a tab's list has to offer. */
const offered = (name) => [...listOf(tabNamed(name)).values()].map(Number).filter((id) => id > 0);

const clickable = () => tabs.flatMap((tab) => [
  ...["inventory", "menu", "spellbook_menu"].map((part) => component(tab, part)),
  ...Object.values(wornSlots).map((slot) => component(tab, `slot${slot}`)),
]);

function attachLoadouts(api) {
  api.persistAttribute(LOADOUTS_ATTRIBUTE, null);
  api.onInterfaceActionButton(clickable(), click);
  api.onCustomEvent("player:widget-action", drag);
}

module.exports = { COMBO, attachLoadouts, open, redraw, kit, spellbook, offered, _test: { LOADOUTS_ATTRIBUTE, tabs, component, menuId, loadoutOf, original } };
