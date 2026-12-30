"use strict";

const { died } = require("../../world/Landing");
const { api, CacheDefinitions, CountdownTask, ItemDefinition, Location, Skill, TaskManager, TeleportHandler, Wilderness } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const Portals = require("./Portals.Construction");
const Estate = require("./Estate.Construction");
const Menu = require("./Menu.Construction");
const Scrying = require("./Scrying.Construction");

// The portal nexus (rsprox captures, cache enums 1375/1377 and their structs, Wiki):
// - Destinations are enum 1377 (id -> struct: name 660, runes 664-671 already x1000, Magic level
//   673, alternate 679, e.g. Varrock -> Grand Exchange 151). A player's slots are varbits
//   poh_nexus_tele_<n> and poh_nexus_left_click; interfaces work on their _temp copies, with
//   poh_nexus_id the nexus tier (1 marble, 2 gilded, 3 crystalline). Guests use the house owner's
//   slots and left-click (Wiki: Player-owned house, Guest access); diary alternates still check
//   the guest's own rewards. Live does not send a guest poh_nexus_tele_<n> or poh_nexus_left_click
//   on enter or leave (rsprox 229/02529, 229/02530, 236/03951): the loc op name and, with the
//   Teleport Menu, the _temp copies carry the owner's destinations.
// - Teleport Menu opens telenexus_teleport (17) after toplevel_mainmodal_open (2524, -1, -1);
//   resume_pausebutton on rows1/key_listeners picks
//   slot sub (0-based), on rows2/extra_key_listeners the alternates Grand Exchange, Seers' Village
//   and Yanille. The teleport is instant, landing where the spell would (its 5x5 square for the
//   standard spellbook's; captured landings).
// - Scry Mode (options_layer 3 sets poh_nexus_tele_scry_mode; the menu opens again and the nexus
//   icon, nexus_model, becomes clickable): a pick views the destination as the scrying pool does,
//   and the icon views the house's portal. Building mode refuses it ("You cannot use the scrying
//   function while in building mode."); a Wilderness destination only says how many players are
//   there (Wiki: Portal nexus).
// - Configuration opens telenexus (19) after the same 2524 (-1, -1). Dragging a slotted row onto the portal (left_click_layer)
//   makes it the left-click destination and left_click_options 2/3 picks it or its alternate;
//   left_text clears it ("Drag from the slotted list to the portal to set the left click
//   destination."); Done saves the temp varbits, clears poh_nexus_id and closes (captured), or,
//   when the slots changed, the client shows the cost panel and Confirm saves. Live draws that
//   cost list with script 149 on confirm_details / inventory 619 (rsprox 238/04248 tick 27).
//   When the slot sums match, Done if_closes and sends if_button1 on telenexus_donebutton in
//   the same tick (230/02894 tick 3829, 02895 ticks 2371 and 2385). A plain close discards
//   (230/02894 ticks 777-779 and 4160-4162; 238/04248 ticks 396-399). The world option is the
//   loc op override, not a varbit rewrite: house loads send the nexus with ops={0=Grand Exchange}
//   (4248). With no destination live hides op1 (opflags 0b11110: 230/02894 tick 3830).
//   Removing: a slotted row dropped on the non-slotted panel (list1) empties that temp slot and
//   leaves the rows after it in place; Confirm saves the slots closed up (rsprox 230/02894 ticks
//   849-850 and 927, 238/04248 line 9437). Adding (non_slotted row i is enum 1375's i-th
//   destination) puts it in the first free slot whichever row it is dropped on, and dragging one
//   slotted row onto another swaps the two (rsprox 230/02894, ticks 692-693 for the swap). Adding
//   costs 1,000x the spell's runes from the inventory on Done, needs its Magic level, and removing
//   refunds nothing (Wiki). A drop without the runes is refused at once ("To use X as a
//   destination: You need ...", rsprox 238/04248) and changes no slot.
//   Marble holds 4, gilded 8, crystalline 41 (Wiki). Rev 238+ enables configuration rows 1-41
//   and Teleport Menu rows 0-40 (rsprox 238/04248, 239/04260); rev 230 used 1-31 and 0-30.
//   Boat is enum 1375/1377 id 41 (struct 6423, alternate Last Boat 191 / struct 1187). Adding it
//   is captured (239/04260 tick 45: rune refusal). Using Boat or Last Boat from the nexus is not
//   in any local or public recording: they go to the player's own boat as the spell does (Wiki;
//   BoatTeleport.Sailing), leaving at once as every other pick does.
const MENU = Ids.iface("telenexus_teleport"), CONFIG = Ids.iface("telenexus");
// toplevel_mainmodal_open (-1, -1), run before either nexus modal as live does (rsprox 2890, 2966,
// 4248, 4260): a modal before it (the bank's -2) can leave the main modal stretched.
const MAIN_MODAL_OPEN = 2524;
const ROWS = 13, KEYS = 8, ALT_ROWS = 17, ALT_KEYS = 7, OPTIONS_LAYER = 10, NEXUS_MODEL = 3;
// options_layer's two buttons: teleport (Ours: it turns Scry Mode off) and Scry Mode.
const TELEPORT_MODE = 2, SCRY_MODE = 3;
// telenexus by component name: the rev 241 ids moved (Done was 9, now 15; the list layers shifted too).
const child = (name) => Ids.component(`telenexus:${name}`) & 0xffff;
const LEFT_CLICK_LAYER = child("click_layer"), LEFT_TEXT = child("click_text"), LEFT_CLICK_OPTIONS = child("radio_button_options");
const DONE = child("telenexus_donebutton"), CONFIRM = child("telenexus_confirm");
const NON_SLOTTED = child("non_slotted_list"), CONFIRM_DETAILS = child("confirm_details"), SLOTTED = child("slotted_list");
// The slotted list's panel. With no row under the cursor (an empty list, or below the last row) a
// drop lands here with no slot (65535): seen from a live client dragging onto an empty gilded nexus.
const SLOTTED_PANEL = child("list2");
// The non-slotted list's panel: a slotted row dropped here is removed (rsprox 238/04248 line 9437).
const NON_SLOTTED_PANEL = child("list1");
const COST_INV = 619;
const SCRY = Ids.varbit("poh_nexus_tele_scry_mode");
const NEXUS_ID = Ids.varbit("poh_nexus_id"), LEFT = Ids.varbit("poh_nexus_left_click"), LEFT_TEMP = Ids.varbit("poh_nexus_left_click_temp");
// The 45 slots: poh_nexus_tele_<n>, and the interfaces' poh_nexus_tele_<n>_temp copies.
const SLOT_VARBITS = Array.from({ length: 45 }, (_, index) => Ids.varbit(`poh_nexus_tele_${index + 1}`));
const TEMP_VARBITS = Array.from({ length: 45 }, (_, index) => Ids.varbit(`poh_nexus_tele_${index + 1}_temp`));
const TIERS = { MARBLE_PORTAL_NEXUS: { id: 1, slots: 4 }, GILDED_PORTAL_NEXUS: { id: 2, slots: 8 }, CRYSTALLINE_PORTAL_NEXUS: { id: 3, slots: 41 } };
// rows2: the alternates. The Grand Exchange and Seers' Village land in the squares of their spells'
// alternate options (SpellTeleports); Yanille on its captured tile.
const ALTERNATES = [[151, [3163, 3478, 0], "varrock teleport"], [154, [2726, 3484, 0], "camelot teleport"], [156, [2583, 3095, 0]]];
// Crystalline holds 41 destinations (Wiki; cache enum 1375). Live rev 238+ flags that many rows.
const CONFIG_ROWS = 41, MENU_ROWS = 40;
// Troll Stronghold and Weiss are not spellbook teleports, so houseDestinations has no landing.
// Wiki (Portal chamber): Troll Stronghold lands outside the cave entrance; Weiss uses the icy
// basalt landing (BasaltTeleports, captured). Roof landings for 73 Agility and the hard Fremennik
// Diary are not applied here.
const HOUSE_LANDINGS = {
  "troll stronghold teleport": [2845, 3694, 0],
  "weiss teleport": [2846, 3940, 0],
};
// Struct names that differ from the spells' destination names.
const SPELL_NAMES = {
  "marim": "ape atoll", "lunar isle": "moonclan", "waterbirth island": "waterbirth", "fenken' castle": "fenkenstrain's castle",
  "barbarian outpost": "barbarian", "port khazard": "khazard", "ape atoll dungeon": "ape atoll dungeon",
};
const STATE_ATTRIBUTE = "construction:nexus";
/** Ours: Scry Mode is kept across logins. */
const SCRY_ATTRIBUTE = "construction:nexus-scry";
/** rsprox captures (Remove on the nexus), shown before the usual confirmation (docs/construction.md). */
const REMOVAL_WARNING = "<col=800000>Warning:<col=000000> If you remove this nexus you will have to pay for your<br><col=000000>upgrades and teleports to be used again.";
const ROOM_REMOVAL_WARNING = "<col=800000>Warning:<col=000000> If you remove this room you will have to pay for your<br><col=000000>teleports to be used in the nexus again.";
const LEFT_CLICK_DELAY_TICKS = 2;
const PAUSEBUTTON = 1, OP1 = 1 << 1, OP10 = 1 << 10, DEPTH5 = 5 << 17, DRAG_TARGET = 1 << 20;

const ALTERNATE_DIARIES = new Map([[151, ["varrock", ["medium", "hard", "elite"]]],
  [154, ["kandarin", ["hard", "elite"]]], [156, ["ardougne", ["hard", "elite"]]]]);

/** Match the viewer's reward checks in client script 2664, including higher tiers. */
function available(player, id, slots) {
  const diary = ALTERNATE_DIARIES.get(id);
  if (!diary) return true;
  const base = [...destinations().values()].find(destination => destination.alternate === id);
  if (!base || !slots.includes(base.id)) return false;
  return diary[1].some(tier => {
    const request = { player, diary: diary[0], tier, claimed: false };
    api.emitCustomEvent("diary:is-reward-claimed", request);
    return request.claimed;
  });
}

let destinationsById = null;

/** Every destination from the cache, with where the spell lands. */
function destinations() {
  if (destinationsById) return destinationsById;
  const spells = Portals.houseDestinations();
  destinationsById = new Map();
  for (const [id, struct] of CacheDefinitions.getEnumValues(1377)) {
    const params = CacheDefinitions.getStructParams(struct);
    const name = String(params.get(660) ?? "");
    // Boat / Last Boat are not house-spell destinations (cache names; Wiki: Teleport to Boat).
    const boat = name.toLowerCase() === "boat", lastBoat = name.toLowerCase() === "last boat";
    const spellName = boat ? "teleport to boat" : lastBoat ? "last boat"
      : `${SPELL_NAMES[name.toLowerCase()] ?? name.toLowerCase()} teleport`;
    const spell = spells.find(data => data.name === spellName);
    const runes = [[664, 668], [665, 669], [666, 670], [667, 671]]
      .map(([item, amount]) => [params.get(item), params.get(amount)]).filter(([item]) => item != null);
    const alternate = ALTERNATES.find(([altId]) => altId === id);
    destinationsById.set(id, {
      id, name, spellName, runes, level: Number(params.get(673) ?? 1), alternateOf: alternate?.[2],
      alternate: params.get(679) != null ? [...CacheDefinitions.getEnumValues(1377)].find(([, s]) => s === params.get(679))?.[0] : undefined,
      boat: boat || lastBoat,
      tile: alternate ? new Location(...alternate[1])
        : spell?.destination ?? (HOUSE_LANDINGS[spellName] ? new Location(...HOUSE_LANDINGS[spellName]) : null),
    });
  }
  return destinationsById;
}

function nexusAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const tier = furniture && TIERS[furniture.buildableKey];
  return tier ? { house, furniture, tier } : null;
}

/** Whose nexus this player is using: the house owner's while they stand in a house (Wiki: guests use the host's portals). */
function nexusOwner(player) {
  return House.houseFor(player)?.owner ?? player;
}

/** The house owner's slots and left-click destination; older saves kept destination names on the nexus. */
function stateOf(player, furniture) {
  const owner = nexusOwner(player);
  let state = owner.getAttribute(STATE_ATTRIBUTE);
  if (!state) {
    const names = furniture?.destinations ?? [];
    const slots = names.map(name => [...destinations().values()].find(data => data.spellName === name)?.id).filter(Boolean);
    state = { slots, left: 0 };
    owner.setAttribute(STATE_ATTRIBUTE, state);
  }
  return state;
}

/** The slots a player in `house` should see: the owner's, or empty when the owner has none saved. */
function houseNexusState(house) {
  return house?.owner?.getAttribute(STATE_ATTRIBUTE) ?? { slots: [], left: 0 };
}

function sendState(player, slots, left, varbits, leftVarbit) {
  const sender = player.getPacketSender();
  varbits.forEach((varbit, index) => sender.sendVarbit(varbit, slots[index] ?? 0));
  sender.sendVarbit(leftVarbit, left ?? 0);
}

function teleportTo(player, house, id) {
  if (!available(player, id, stateOf(player).slots)) return;
  const destination = destinations().get(id);
  player.getPacketSender().sendInterfaceRemoval();
  if (destination?.boat && teleportToBoat(player, house, destination)) return;
  if (!destination?.tile) return player.sendMessage("That destination isn't available yet.");
  if (!TeleportHandler.checkReqs(player, destination.tile)) return;
  const tile = destination.alternateOf
    ? Portals.landingTile(destination.alternateOf, destination.tile, true)
    : Portals.landingTile(destination.spellName, destination.tile);
  house.exitHouse(player, tile);
  api.emitCustomEvent("construction:portal", { player, destination: destination.spellName });
}

/** Boat asks which of the player's own boats, a guest's too; Last Boat goes straight to one. */
function teleportToBoat(player, house, { spellName }) {
  const request = { player, lastBoat: spellName === "last boat", handled: false, travel: (landing) => {
    // The choice can outlast the visit: the house may have closed or the player been expelled.
    if (House.houseFor(player) !== house) return false;
    house.exitHouse(player, landing);
    api.emitCustomEvent("construction:portal", { player, destination: spellName });
    return true;
  } };
  api.emitCustomEvent("sailing:nexus-teleport", request);
  return request.handled;
}

const scryMode = (player) => player.getAttribute(SCRY_ATTRIBUTE) === 1;

/** Scry Mode's pick: view destination `id`, or the house's portal when it is null. */
function scryTo(player, house, id) {
  player.getPacketSender().sendInterfaceRemoval();
  if (house.buildingMode) return player.sendMessage("You cannot use the scrying function while in building mode.");
  if (id === null) return Scrying.look(player, house, Scrying.entranceName(house), Estate.houseExit(house.save));
  const destination = destinations().get(id);
  if (!destination?.tile) return player.sendMessage("That destination isn't available yet.");
  if (Wilderness.isInLocation(destination.tile)) return player.sendMessage(Scrying.adventurers(player, destination.tile));
  const name = Scrying.viewName(destination.name);
  Scrying.look(player, house, name, Scrying.viewTile(name, destination.tile));
}

/** A destination the owner has removed since the menu opened is no longer usable. */
function stillConfigured(player, session, id) {
  const slots = stateOf(player, session.furniture).slots;
  if (slots.includes(id)) return true;
  const base = [...destinations().values()].find(data => data.alternate === id);
  return Boolean(base && slots.includes(base.id));
}

function pick(player, session, id) {
  if (!stillConfigured(player, session, id)) return;
  if (!available(player, id, stateOf(player, session.furniture).slots)) return;
  if (scryMode(player)) scryTo(player, session.house, id);
  else teleportTo(player, session.house, id);
}

/**
 * rsprox captures ("Teleport" on poh_nexus_portal_3 and _league_5, rev 228-239): the player faces
 * the portal and leaves two ticks after arriving, with poh_nexus_id set to the portal's tier. A
 * click meanwhile stops it. A pick in the Teleport Menu leaves at once.
 */
function teleport(event) {
  const found = nexusAt(event);
  if (!found) return false;
  const player = event.player;
  const state = stateOf(player, found.furniture);
  if (!state.left) return openMenu(player, found), true;
  // Ours: no recording of a guest whose diary cannot use the owner's left-click alternate.
  // Open the Teleport Menu, as for a nexus with no left-click, rather than doing nothing.
  if (!available(player, state.left, state.slots)) return openMenu(player, found), true;
  player.setPositionToFace(new Location(event.location.x, event.location.y, event.location.z));
  TaskManager.submit(new CountdownTask(player.getIndex(), LEFT_CLICK_DELAY_TICKS, () => {
    if (died(player) || House.houseFor(player) !== found.house) return;
    player.getPacketSender().sendVarbit(NEXUS_ID, found.tier.id);
    teleportTo(player, found.house, state.left);
  }));
  return true;
}

function teleportMenu(event) {
  const found = nexusAt(event);
  if (!found) return false;
  openMenu(event.player, found);
  return true;
}

const open = new WeakMap();

function openMenu(player, found) {
  const state = stateOf(player, found.furniture);
  const sender = player.getPacketSender();
  sender.sendVarbit(NEXUS_ID, found.tier.id);
  sendState(player, state.slots, state.left, TEMP_VARBITS, LEFT_TEMP);
  sender.sendVarbit(SCRY, scryMode(player) ? 1 : 0);
  sender.sendInterfaceScript(MAIN_MODAL_OPEN, [-1, -1]);
  sender.sendInterface(MENU);
  for (const [child, end] of [[ROWS, MENU_ROWS], [KEYS, MENU_ROWS], [ALT_ROWS, 2], [ALT_KEYS, 2]]) sender.sendInterfaceFlagsRange((MENU << 16) | child, 0, end, PAUSEBUTTON);
  sender.sendInterfaceFlagsRange((MENU << 16) | OPTIONS_LAYER, 2, 3, PAUSEBUTTON);
  if (scryMode(player)) sender.sendInterfaceFlagsRange((MENU << 16) | NEXUS_MODEL, -1, -1, PAUSEBUTTON);
  // The open menu keeps the slots it was filled with; a later owner save must not retarget a row.
  open.set(player, { ...found, mode: "menu", slots: [...state.slots], left: state.left });
}

function configuration(event) {
  const found = nexusAt(event);
  if (!found) return false;
  const player = event.player;
  if (found.house.owner !== player) {
    // Guest Configuration: poh_nexus_id is the nexus tier and "This is not your portal to
    // configure." (the same line as the guest exit-portal refusal).
    player.getPacketSender().sendVarbit(NEXUS_ID, found.tier.id);
    return player.sendMessage("This is not your portal to configure."), true;
  }
  const state = stateOf(player, found.furniture);
  const session = { ...found, mode: "config", slots: [...state.slots], left: state.left };
  open.set(player, session);
  const sender = player.getPacketSender();
  sender.sendVarbit(NEXUS_ID, found.tier.id);
  sendConfig(player, session);
  sender.sendInterfaceScript(MAIN_MODAL_OPEN, [-1, -1]);
  sender.sendInterface(CONFIG);
  sender.sendInterfaceFlagsRange((CONFIG << 16) | SLOTTED, 1, CONFIG_ROWS, DEPTH5 | DRAG_TARGET);
  sender.sendInterfaceFlagsRange((CONFIG << 16) | NON_SLOTTED, 1, CONFIG_ROWS, DEPTH5);
  sender.sendInterfaceFlagsRange((CONFIG << 16) | LEFT_CLICK_OPTIONS, 0, 3, OP1);
  // Live draws inventory 619 on confirm_details (rsprox 238/04248 tick 27, 239/04260 tick 39).
  sender.sendInterfaceScript(149, [(CONFIG << 16) | CONFIRM_DETAILS, COST_INV, 6, 5, 0, -1, "", "", "", "", ""]);
  sender.sendInterfaceFlagsRange((CONFIG << 16) | CONFIRM_DETAILS, 0, 29, OP10);
  return true;
}

/** The temp slots and the runes the new destinations will cost (the cost inventory). */
function sendConfig(player, session) {
  sendState(player, session.slots, session.left, TEMP_VARBITS, LEFT_TEMP);
  const cost = costOf(player, session);
  player.getPacketSender().sendInventory(COST_INV, Math.max(1, cost.length), cost.map(([id, amount]) => ({ id, amount })));
}

function costOf(player, session) {
  const paid = new Set(stateOf(player, session.furniture).slots);
  const total = new Map();
  for (const id of session.slots) {
    if (paid.has(id)) continue;
    for (const [item, amount] of destinations().get(id)?.runes ?? []) total.set(item, (total.get(item) ?? 0) + amount);
  }
  return [...total];
}

/** The runes of `destination`'s cost the inventory holds too few of. */
function missingRunes(player, destination) {
  const inventory = player.getInventory();
  return (destination?.runes ?? []).filter(([item, amount]) => inventory.getAmount(item) < amount);
}

/**
 * rsprox 238/04248 (rev 238, normal world 367): "To use Waterbirth Island as a destination:<br>You
 * need 1000 x law runes.<br>..." with every rune of the cost listed, the player holding none (rev
 * 230's 230/02894 said "law rune."). Ours: with some runes held, only the short ones are listed,
 * each at its full amount.
 */
function runesRefusal(destination, missing) {
  const lines = missing.map(([item, amount]) => `You need ${amount} x ${ItemDefinition.forId(item).getName().toLowerCase()}s.<br>`);
  return `To use ${destination.name} as a destination:<br>${lines.join("")}`;
}

function menuClick(event, session) {
  const player = event.player;
  const sub = event.action;
  if (event.childId === ROWS || event.childId === KEYS) {
    const id = session.slots[sub];
    if (id) pick(player, session, id);
  } else if (event.childId === ALT_ROWS || event.childId === ALT_KEYS) {
    // Client script 2674 allocates alternate rows in configured slot order, retaining
    // hidden placeholders for locked choices (rather than compacting eligible rows).
    const alternates = session.slots
      .map(id => destinations().get(id)?.alternate).filter(id => id != null);
    const alternate = alternates[sub];
    if (alternate) pick(player, session, alternate);
  } else if (event.childId === NEXUS_MODEL) {
    if (scryMode(player)) scryTo(player, session.house, null);
  } else if (event.childId === OPTIONS_LAYER && (sub === TELEPORT_MODE || sub === SCRY_MODE)) {
    // The menu opens again in the chosen mode.
    player.setAttribute(SCRY_ATTRIBUTE, sub === SCRY_MODE ? 1 : 0);
    openMenu(player, session);
  }
}

function configClick(event, session) {
  const player = event.player;
  if (event.childId === LEFT_TEXT) {
    if (!session.left) player.sendMessage("Drag from the slotted list to the portal to set the left click destination.");
    session.left = 0;
  } else if (event.childId === LEFT_CLICK_OPTIONS) {
    const base = [...destinations().values()].find(data => data.id === session.left || data.alternate === session.left);
    if (base && (event.slot ?? event.action) === 3 && base.alternate && available(player, base.alternate, session.slots)) session.left = base.alternate;
    else if (base && (event.slot ?? event.action) === 2) session.left = base.id;
  } else if (event.childId === DONE) {
    return doneClicked(player, session);
  } else if (event.childId === CONFIRM) {
    return done(player, session);
  }
  sendConfig(player, session);
}

/** Client script 2659 compares the sum of the temp slot varbits with the saved ones. */
function slotsUnchanged(player, session) {
  const sum = (slots) => slots.reduce((total, id) => total + id, 0);
  return sum(session.slots) === sum(stateOf(player, session.furniture).slots);
}

/**
 * Done (client script telenexus_okbutton_click): equal slot sums if_close and send the Done
 * button in the same tick; different, the client shows the cost panel and waits for Confirm.
 * The Done packet is what saves a reorder or left-click. A transmitted Done still saves.
 */
function doneClicked(player, session) {
  if (slotsUnchanged(player, session)) return done(player, session);
}

/** Done: pay for new destinations (inventory runes, the spell's Magic level), then save. */
function done(player, session) {
  if (session.house.owner !== player || !Portals.current(player, session.house, session.furniture)) {
    if (open.get(player) === session) open.delete(player);
    // TSPS fallback; the exact retail stale-session wording is not established.
    player.sendMessage("This nexus is no longer available for configuration.");
    // Nothing is left to configure: the panel closes as a saved configuration's does.
    player.getPacketSender().sendVarbit(NEXUS_ID, 0);
    player.getPacketSender().sendInterfaceRemoval();
    return;
  }
  if (!available(player, session.left, session.slots)) return;
  const slots = session.slots.filter(Boolean);
  const added = slots.filter(id => !stateOf(player, session.furniture).slots.includes(id));
  for (const id of added) {
    const destination = destinations().get(id);
    if (destination && !mayConfigureNexusDestination(player, destination)) return;
  }
  const magic = player.getSkillManager().getMaxLevel(Skill.MAGIC);
  const tooHigh = added.map(id => destinations().get(id)).find(data => data && data.level > magic);
  if (tooHigh) return player.sendMessage(`You need a Magic level of ${tooHigh.level} to add ${tooHigh.name}.`);
  const cost = costOf(player, session);
  const inventory = player.getInventory();
  if (cost.some(([item, amount]) => inventory.getAmount(item) < amount)) {
    return player.sendMessage("You don't have the runes to add those destinations. (Combination runes, pouches and staffs cannot be used.)");
  }
  for (const [item, amount] of cost) inventory.delete(item, amount);
  // Removed slots close up on saving, the temp copies too (rsprox 230/02894 tick 927).
  const state = { slots, left: session.left };
  player.setAttribute(STATE_ATTRIBUTE, state);
  sendState(player, state.slots, state.left, SLOT_VARBITS, LEFT);
  sendState(player, state.slots, state.left, TEMP_VARBITS, LEFT_TEMP);
  player.getPacketSender().sendVarbit(NEXUS_ID, 0);
  player.getPacketSender().sendInterfaceRemoval();
  applyLeftClickOp(player);
  syncHouseNexus(session.house, player);
  open.delete(player);
}

/**
 * Wiki (Portal nexus): directing needs the same Magic level and quest as the spell. Boat is
 * Teleport to Boat (Pandemonium). The nexus refusal text for that quest is not captured; the
 * portal chamber's "direct this teleport" line is reused.
 */
function mayConfigureNexusDestination(player, destination) {
  if (destination.boat) {
    const query = { player, key: "pandemonium", complete: false };
    api.emitCustomEvent("quest:is-complete", query);
    if (query.complete === true) return true;
    const unlock = { player, name: "teleport to boat", unlocked: false };
    api.emitCustomEvent("magic:spell-unlocked", unlock);
    if (unlock.unlocked === true) return true;
    player.sendMessage("You need to complete Pandemonium to direct this teleport.");
    return false;
  }
  return Portals.mayConfigureHouseDestination(player, destination.spellName);
}

function interfaceClick(event) {
  const session = open.get(event.player);
  if (!session || (event.groupId !== MENU && event.groupId !== CONFIG)) return;
  event.handled = true;
  if (House.houseFor(event.player) !== session.house) return;
  if (event.groupId === MENU && session.mode === "menu") menuClick(event, session);
  else if (event.groupId === CONFIG && session.mode === "config") configClick(event, session);
}

/** player:widget-action drags in the configuration: onto the portal, between slots, to and from the lists. */
function drag(request) {
  const session = open.get(request.player);
  const packet = request.packet;
  if (!session || session.mode !== "config" || packet?.sourceWidgetId >>> 16 !== CONFIG) return;
  request.handled = true;
  const from = packet.sourceWidgetId & 0xffff, to = packet.targetWidgetId & 0xffff;
  const player = request.player;
  if (from === SLOTTED && to === LEFT_CLICK_LAYER) {
    const id = session.slots[packet.sourceSlot - 1];
    if (id) session.left = id;
  } else if (from === SLOTTED && to === SLOTTED) {
    const [a, b] = [packet.sourceSlot - 1, packet.targetSlot - 1];
    if (session.slots[a] && b >= 0 && b < session.slots.length) [session.slots[a], session.slots[b]] = [session.slots[b], session.slots[a]];
  } else if (from === SLOTTED && (to === NON_SLOTTED || to === NON_SLOTTED_PANEL)) {
    // The slot empties and the rows after it stay put until Confirm closes them up.
    const index = packet.sourceSlot - 1, id = session.slots[index];
    if (!id) return;
    session.slots[index] = 0;
    if (session.left === id || destinations().get(id)?.alternate === session.left) session.left = 0;
  } else if (from === NON_SLOTTED && (to === SLOTTED || to === SLOTTED_PANEL)) {
    const id = CacheDefinitions.getEnumValues(1375).get(packet.sourceSlot);
    if (!id || session.slots.includes(id)) return;
    if (session.slots.filter(Boolean).length >= session.tier.slots) return player.sendMessage(`This nexus can only hold ${session.tier.slots} destinations.`);
    // Without the destination's runes in the inventory the drop is refused and no slot changes
    // (rsprox 238/04248 ticks 209 and 371, 230/02894 tick 277, 239/04260 tick 45; normal world 367).
    // A destination already paid for on this nexus (removed and dropped back this session) costs
    // nothing at Done, so it needs no runes here either.
    const destination = destinations().get(id);
    const paid = stateOf(player, session.furniture).slots.includes(id);
    const missing = paid ? [] : missingRunes(player, destination);
    if (missing.length) return player.sendMessage(runesRefusal(destination, missing));
    // It takes the first free slot whichever row it is dropped on (230/02894: drops on rows 10, 8, 9
    // and 10 each filled the first free slot). Ours: a removed slot's gap counts as free.
    const gap = session.slots.indexOf(0);
    if (gap >= 0) session.slots[gap] = id;
    else session.slots.push(id);
  }
  sendConfig(player, session);
}

/** Removing the nexus warns that its paid destinations are lost (Wiki: Portal Nexus). */
function warnOfRemoval(removal) {
  if (TIERS[removal.furniture?.buildableKey]) removal.warning = REMOVAL_WARNING;
}

/** So does removing the room the nexus stands in. */
function warnOfRoomRemoval(removal) {
  if (removal.warning) return;
  if (Object.values(removal.room?.furnitureByLocation ?? {}).some(entry => TIERS[entry.buildableKey])) removal.warning = ROOM_REMOVAL_WARNING;
}

/** Runes are paid again when a nexus is rebuilt after it or its room was removed (Wiki: Portal Nexus). */
function forgetDestinations({ player, house, furniture, room }) {
  const nexus = furniture ? TIERS[furniture.buildableKey]
    : Object.values(room?.furnitureByLocation ?? {}).some(entry => TIERS[entry.buildableKey]);
  if (!nexus || !player.getAttribute(STATE_ATTRIBUTE)) return;
  player.setAttribute(STATE_ATTRIBUTE, { slots: [], left: 0 });
  sendState(player, [], 0, SLOT_VARBITS, LEFT);
  applyLeftClickOp(player);
  syncHouseNexus(house ?? House.houseFor(player), player);
}

/**
 * Live house loads send the nexus loc three times; the last packet overrides op1 with the
 * saved left-click destination name (rsprox 238/04248: ops={0=Grand Exchange}). Cache locs
 * stay "Teleport". Other ops keep their cache names: Configuration (op 3) still works after
 * that override. With no destination live hides op1 (opflags 0b11110: 230/02894 tick 3830,
 * 02895 ticks 27 and 2386). After Save & Close live resends the nexus with the new name
 * (230/02894 ticks 927 and 1484, 02895 tick 2371).
 */
function applyLeftClickOp(player) {
  const house = House.houseFor(player);
  if (!house?.furnitureObjects) return;
  const state = houseNexusState(house);
  const left = state.left ?? 0;
  const name = left ? destinations().get(left)?.name : null;
  for (const object of house.furnitureObjects) {
    const at = object.getLocation();
    const furniture = house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, object.getId(), object.getType());
    if (!furniture || !TIERS[furniture.buildableKey]) continue;
    if (name) player.getPacketSender().sendObject(object, { 0: name });
    else player.getPacketSender().sendObject(object, undefined, 0x1e);
  }
}

/** After the owner saves or clears the nexus, guests already in the house see the new destinations and left-click. */
function syncHouseNexus(house, except) {
  if (!house?.getPlayers) return;
  for (const occupant of house.getPlayers()) {
    if (occupant !== except) applyLeftClickOp(occupant);
  }
}

/** The Teleport Menu stops chat input (its key listeners); the configuration doesn't (rsprox captures). */
function restoreChatInput({ player, interfaceId }) {
  if (interfaceId === MENU) Menu.restoreChatInput(player);
}

function attachNexus(api) {
  api.persistAttribute(STATE_ATTRIBUTE, null);
  api.persistAttribute(SCRY_ATTRIBUTE, 0);
  api.onCustomEvent("construction:furniture-removing", warnOfRemoval);
  api.onCustomEvent("construction:room-removing", warnOfRoomRemoval);
  api.onCustomEvent("construction:furniture-removed", forgetDestinations);
  api.onCustomEvent("construction:room-removed", forgetDestinations);
  api.onInterfaceActionClick(interfaceClick);
  api.onCustomEvent("player:widget-action", drag);
  api.onCustomEvent("interface:close", ({ player }) => {
    const session = open.get(player);
    if (!session) return;
    // Live Done sends close_modal then if_button1 on telenexus_donebutton in the same tick
    // (230/02894 tick 3829). Keep the configuration session until that Done arrives; a close
    // without it discards (230/02894 ticks 777-779 and 4160-4162; 238/04248 ticks 396-399).
    if (session.mode === "config") {
      session.pendingClose = true;
      TaskManager.submit(new CountdownTask(player, 1, () => {
        const current = open.get(player);
        if (current === session && current.pendingClose) open.delete(player);
      }));
      return;
    }
    open.delete(player);
  });
  api.onCustomEvent("interface:closed", (event) => {
    restoreChatInput(event);
    const session = open.get(event.player);
    // A server close of the configuration window drops the session, unless the client's
    // close_modal is waiting for Done in this tick. A chatbox close is a different interface.
    if (event.interfaceId === CONFIG && session?.mode === "config" && !session.pendingClose) open.delete(event.player);
  });
  api.onPlayerLogin(({ player }) => {
    const state = player.getAttribute(STATE_ATTRIBUTE);
    if (state) sendState(player, state.slots, state.left, SLOT_VARBITS, LEFT);
    if (scryMode(player)) player.getPacketSender().sendVarbit(SCRY, 1);
    applyLeftClickOp(player);
  });
}

/**
 * Portals.useHousePortal hands a directed frame's place-named ops here (Varrock and Grand Exchange,
 * Camelot and Seers' Village, Watchtower and Yanille). The alternate needs the same diary reward as
 * from the nexus.
 */
function framePortalOption(event, furniture, option) {
  const { player } = event;
  const directed = furniture.destinations?.[0];
  const base = [...destinations().values()].find(data => data.spellName === directed);
  const destination = [base, destinations().get(base?.alternate)].find(data => data?.name.toLowerCase() === option);
  if (!destination) return false;
  if (!available(player, destination.id, [base.id])) {
    // SpellTeleports' diary refusal, as captured for the Varrock alternate.
    const [diary, tiers] = ALTERNATE_DIARIES.get(destination.id);
    const named = `${tiers.slice(0, -1).join(", ")} or ${tiers.at(-1)}`;
    player.sendMessage(`You must complete the ${named} tier of the ${diary[0].toUpperCase()}${diary.slice(1)} achievement diary to use this feature.`);
    return true;
  }
  const landing = destination.alternateOf
    ? Portals.landingTile(destination.alternateOf, destination.tile, true)
    : Portals.landingTile(destination.spellName, destination.tile);
  Portals.travelThroughPortal(player, player.getPrivateArea(), furniture, directed, destination.spellName, destination.tile, landing);
  return true;
}

/** Portals.useHousePortal hands the nexus's ops here. */
function nexusOption(event, action) {
  if (action === "teleport") return teleport(event);
  if (action === "teleport menu") return teleportMenu(event);
  if (action === "configuration") return configuration(event);
  return false;
}

Object.assign(module.exports, { attachNexus, nexusOption, framePortalOption, applyLeftClickOp, STATE_ATTRIBUTE, REMOVAL_WARNING, ROOM_REMOVAL_WARNING, destinations, available });
