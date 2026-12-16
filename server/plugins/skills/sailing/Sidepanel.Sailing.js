// The sailing sidepanel's description of a boat (its facility hotspots, part tiers, stats and
// resistances) and the panel itself, shared by boarding and the shipyard. Values follow live
// OSRS captures (docs/sailing-osrs-reference.md).
const {
  VARBIT,
  VARP_SIDEPANEL_BOAT_TYPE,
  VARP_SIDEPANEL_DEFENCE,
  SIDEPANEL_GROUP,
  SIDEPANEL_FACILITIES_CHILD,
  COMBAT_TAB_UID,
  SCRIPT_SIDEPANEL_INIT,
  SCRIPT_SIDEBUTTON_SWITCH,
  setVarbit,
} = require("./SailingContent.Sailing");
const { boatStats, partTiers } = require("./BoatParts.Sailing");
const { facilitiesOf } = require("./BoatFacilities.Sailing");

/** Hotspots 0-10 from 19156 (SIDEPANEL_FACILITY_HOTSPOT0); a sloop's 11 and 12 at 20185-20186. */
const HOTSPOT_VARBITS = [
  ...Array.from({ length: 11 }, (_, hotspot) => VARBIT.SIDEPANEL_FACILITY_HOTSPOT0 + hotspot),
  20185,
  20186,
];
/** The sidepanel's part tier varbits, by boatParts.partTiers field (helm is its steering). */
const PART_VARBITS = {
  sail: VARBIT.SIDEPANEL_FACILITY_SAIL,
  steering: VARBIT.SIDEPANEL_FACILITY_HELM,
  keel: VARBIT.SIDEPANEL_FACILITY_KEEL,
  hull: VARBIT.SIDEPANEL_FACILITY_HULL,
  trim: VARBIT.SIDEPANEL_FACILITY_TRIM,
  /** `sailing_sidepanel_facility_flag` and `_brazier`. */
  flag: 19169,
  brazier: 19170,
};
/** The sidepanel's resistance varbits, by stat. */
const RESISTANCE_VARBITS = {
  stormResistance: VARBIT.SIDEPANEL_BOAT_STORMRESISTANCE,
  rapidResistance: VARBIT.SIDEPANEL_BOAT_RAPIDRESISTANCE,
  fetidWaterResistance: VARBIT.SIDEPANEL_BOAT_FETIDWATER_RESISTANT,
  crystalFleckedResistance: VARBIT.SIDEPANEL_BOAT_CRYSTALFLECKED_RESISTANT,
  /** `sailing_sidepanel_boat_tangledkelp_resistant`: set by an adamant helm or better. */
  tangledKelpResistance: 19254,
  /** `sailing_sidepanel_boat_icyseas_resistant`: set by the eternal brazier. */
  icySeasResistance: 19255,
};
const STAT_VARBITS = {
  hitpoints: [VARBIT.SIDEPANEL_BOAT_HP_MAX, VARBIT.SIDEPANEL_BOAT_HP],
  baseSpeed: [VARBIT.SIDEPANEL_BOAT_BASESPEED],
  speedCap: [VARBIT.SIDEPANEL_BOAT_SPEEDCAP],
  speedBoostDuration: [VARBIT.SIDEPANEL_BOAT_SPEEDBOOST_DURATION],
  acceleration: [VARBIT.SIDEPANEL_BOAT_ACCELERATION],
};
/** Every varbit describeBoat sets, to clear when the panel goes. */
const DESCRIPTION_VARBITS = [
  ...HOTSPOT_VARBITS,
  ...Object.values(PART_VARBITS),
  ...Object.values(RESISTANCE_VARBITS),
  ...Object.values(STAT_VARBITS).flat(),
];

/**
 * The sidepanel's "View Combat Options" is built at runtime inside 937:1 (script 8715, from
 * the panel's onLoad 8710 via 8712), from several pieces; OSRS enables op 1 on its slots 0-12.
 */
const VIEW_COMBAT_OPTIONS_CHILD = 1;
const VIEW_COMBAT_OPTIONS_MAX_SLOT = 12;
const IF_EVENT_OP1 = 1 << 1;
const IF_EVENT_OP1_TO_OP4 = IF_EVENT_OP1 | (1 << 2) | (1 << 3) | (1 << 4);
const IF_EVENT_TGTNPC = 1 << 12;
const IF_EVENT_TGTPLAYER = 1 << 14;
/**
 * Over the facility rows, a layer (937:26) that targets an NPC; over the crew list, one (937:10,
 * slots 0-1) that targets a player. Live enables both with the panel.
 */
const FACILITIES_NPC_TARGET_CHILD = 26;
const CREW_PLAYER_TARGET_CHILD = 10;
const CREW_PLAYER_TARGET_MAX_SLOT = 1;
/**
 * The crew picker (937:20, a slot per facility slot), its Back button (937:29, 0-11) and the crew
 * tab's radio buttons (937:38, 0-3), as live enables them with the panel (rsprox: every boarding).
 */
const CREW_PICKER_CHILD = 20;
const CREW_PICKER_BACK_CHILD = 29;
const CREW_PICKER_BACK_MAX_SLOT = 11;
const CREW_RADIO_BUTTONS_CHILD = 38;
const CREW_RADIO_BUTTONS_MAX_SLOT = 3;

/**
 * The panel's three tabs (937:33-35) and sailing_sidepanel_tabs, the one shown. Boarding shows
 * the facilities, a shipyard visit the stats.
 */
const VARBIT_SIDEPANEL_TABS = 19152;
const SIDEPANEL_TAB = { FACILITIES: 0, STATS: 1, CREW: 2 };
const TAB_CHILDREN = { 33: SIDEPANEL_TAB.FACILITIES, 34: SIDEPANEL_TAB.STATS, 35: SIDEPANEL_TAB.CREW };

/** A tab button shows its tab, aboard, off a boat and in the shipyard alike. */
function clickTab(event) {
  if (event.groupId !== SIDEPANEL_GROUP || !Object.hasOwn(TAB_CHILDREN, event.childId)) return;
  event.handled = true;
  setVarbit(event.player, VARBIT_SIDEPANEL_TABS, TAB_CHILDREN[event.childId]);
}

/**
 * A boat's stats: from its parts in the cache, with any the cache doesn't hold (the captured
 * per-style defence) from its type in boats.json.
 */
function statsOf(type, owned) {
  return { ...type.stats, ...boatStats(owned) };
}

/** The varbits describing a boat: facility hotspots, part tiers, stats and resistances. */
function describeBoat(type, owned) {
  const values = {};
  const facilities = facilitiesOf(owned);
  HOTSPOT_VARBITS.forEach((varbit, hotspot) => { values[varbit] = facilities[hotspot] ?? 0; });
  const tiers = partTiers(owned);
  const stats = statsOf(type, owned);
  for (const [part, varbit] of Object.entries(PART_VARBITS)) values[varbit] = tiers[part] ?? 0;
  for (const [stat, varbit] of Object.entries(RESISTANCE_VARBITS)) values[varbit] = stats[stat] ?? 0;
  for (const [stat, varbits] of Object.entries(STAT_VARBITS)) {
    for (const varbit of varbits) values[varbit] = stats[stat] ?? 0;
  }
  // The bar shows what's left of the hitpoints after the damage taken.
  values[VARBIT.SIDEPANEL_BOAT_HP] = Math.max(0, (stats.hitpoints ?? 0) - (owned.damage ?? 0));
  return values;
}

/** The varps describing a boat: its type and defence stats. */
function boatVarps(type, owned) {
  const varps = { [VARP_SIDEPANEL_BOAT_TYPE]: type.sidepanelBoatType };
  const stats = statsOf(type, owned);
  for (const [stat, varp] of Object.entries(VARP_SIDEPANEL_DEFENCE)) varps[varp] = stats[stat] ?? 0;
  return varps;
}

/** A supplied ship has a UI description, not an owned boat's saved parts or slot. */
function describeSuppliedBoat(profile, hitpoints, maxHitpoints) {
  const values = Object.fromEntries(DESCRIPTION_VARBITS.map(id => [id, 0]));
  const stats = profile.stats ?? {};
  for (const [stat, varbits] of Object.entries(STAT_VARBITS)) {
    for (const varbit of varbits) values[varbit] = stats[stat] ?? 0;
  }
  for (const [stat, varbit] of Object.entries(RESISTANCE_VARBITS)) values[varbit] = stats[stat] ?? 0;
  values[VARBIT.SIDEPANEL_BOAT_HP_MAX] = maxHitpoints;
  values[VARBIT.SIDEPANEL_BOAT_HP] = Math.max(0, Math.min(maxHitpoints, hitpoints));
  return values;
}

function suppliedBoatVarps(profile) {
  const values = { [VARP_SIDEPANEL_BOAT_TYPE]: profile.sidepanelBoatType };
  for (const [stat, varp] of Object.entries(VARP_SIDEPANEL_DEFENCE)) values[varp] = profile.stats?.[stat] ?? 0;
  return values;
}

function clearBoatVarps(player) {
  const sender = player.getPacketSender();
  sender.sendConfig(VARP_SIDEPANEL_BOAT_TYPE, -1);
  for (const varp of Object.values(VARP_SIDEPANEL_DEFENCE)) sender.sendConfig(varp, 0);
}

/**
 * Mounts the sidepanel on the combat tab, with the varbits bundled so its onLoad sees them.
 * Without a boat type (off a boat) there are no facility or crew picker slots to enable.
 */
function openSidepanel(player, type, varbits, varps) {
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_SIDEPANEL_INIT, [player.getDisplayName(), 1, "", 1]);
  sender.sendInterfaceScript(SCRIPT_SIDEBUTTON_SWITCH, [0]);
  sender.sendSubInterface(COMBAT_TAB_UID, SIDEPANEL_GROUP, 1, { varbits, varps });
  sender.sendInterfaceFlagsRange(
    (SIDEPANEL_GROUP << 16) | VIEW_COMBAT_OPTIONS_CHILD, 0, VIEW_COMBAT_OPTIONS_MAX_SLOT, IF_EVENT_OP1);
  if (type) {
    sender.sendInterfaceFlagsRange(
      (SIDEPANEL_GROUP << 16) | SIDEPANEL_FACILITIES_CHILD, 0, type.sidepanelFacilitySlots, IF_EVENT_OP1_TO_OP4);
    sender.sendInterfaceFlagsRange(
      (SIDEPANEL_GROUP << 16) | FACILITIES_NPC_TARGET_CHILD, 0, type.sidepanelFacilitySlots, IF_EVENT_TGTNPC);
    sender.sendInterfaceFlagsRange((SIDEPANEL_GROUP << 16) | CREW_PICKER_CHILD, 0, type.sidepanelFacilitySlots, IF_EVENT_OP1);
  }
  sender.sendInterfaceFlagsRange(
    (SIDEPANEL_GROUP << 16) | CREW_PICKER_BACK_CHILD, 0, CREW_PICKER_BACK_MAX_SLOT, IF_EVENT_OP1);
  if (type) {
    sender.sendInterfaceFlagsRange(
      (SIDEPANEL_GROUP << 16) | CREW_PLAYER_TARGET_CHILD, 0, CREW_PLAYER_TARGET_MAX_SLOT, IF_EVENT_TGTPLAYER);
  }
  sender.sendInterfaceFlagsRange(
    (SIDEPANEL_GROUP << 16) | CREW_RADIO_BUTTONS_CHILD, 0, CREW_RADIO_BUTTONS_MAX_SLOT, IF_EVENT_OP1);
}

module.exports = { describeBoat, boatVarps, describeSuppliedBoat, suppliedBoatVarps,
  clearBoatVarps, openSidepanel, clickTab, DESCRIPTION_VARBITS, HOTSPOT_VARBITS,
  VARBIT_SIDEPANEL_TABS, SIDEPANEL_TAB };
