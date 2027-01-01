const { Boundary } = require("../../src/main/typescript/elvarg/game/model/Boundary");
const { ItemIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const AtmosphereOverlay = require("./AtmosphereOverlay");

const DARKNESS_TICKS_ATTRIBUTE = "darkness:no-light-ticks";
// OSRS Wiki Light sources: warning after 9 seconds (15 ticks), insects after 18 (30 ticks),
// then 1 damage every tick until the player leaves or lights a source.
const DARKNESS_WARNING_TICKS = 15;
const DARKNESS_SWARM_TICKS = 30;
// The first bite is two ticks after the line, then one a tick (rsprox 3199 ticks 10419-10423, 3015 ticks 1111-1115).
const DARKNESS_BITE_DELAY = 2;
// insect_swarm with each line, then insect_bites every tick from the one after the second line. None is sent on the tick the
// darkness ends (rsprox 3199 ticks 10404-10423, 3015 ticks 1096-1115; both end by leaving, not with a light).
const INSECT_SWARM_SOUND = 1582;
const INSECT_BITES_SOUND = 1581;
const DARKNESS_WARNING_MESSAGE = "You hear tiny insects skittering over the ground...";
const DARKNESS_SWARM_MESSAGE = "Tiny biting insects swarm all over you!";

// OSRS Wiki Light sources table, lit variants only. Carried sources light a dark area from
// the inventory (or equipped); worn lamps only work while equipped. The Firemaking cape (and
// the ordinary max cape) works from either.
const CARRIED_LIGHT_SOURCE_IDS = new Set([
  // OSRS Wiki, Kandarin headgear 1: "When worn or in the player's inventory: Functions as a
  // light source". Every tier; it is also kept on Drop as the last light (Wiki changes, 18 May 2017).
  ItemIds.KANDARIN_HEADGEAR_1,
  ItemIds.KANDARIN_HEADGEAR_2,
  ItemIds.KANDARIN_HEADGEAR_3,
  ItemIds.KANDARIN_HEADGEAR_4,
  ItemIds.BRUMA_TORCH,
  ItemIds.BRUMA_TORCH_2,
  ItemIds.BRUMA_TORCH_OFF_HAND_,
  ItemIds.LIT_TORCH,
  ItemIds.LIT_CANDLE,
  ItemIds.LIT_BLACK_CANDLE,
  ItemIds.CANDLE_LANTERN_3, // lit white candle lantern
  ItemIds.CANDLE_LANTERN_6, // lit black candle lantern
  ItemIds.OIL_LAMP_3, // lit oil lamp
  ItemIds.OIL_LANTERN_3, // lit oil lantern
  ItemIds.BULLSEYE_LANTERN_3, // lit bullseye lantern
  ItemIds.SAPPHIRE_LANTERN_3, // lit sapphire lantern
  ItemIds.EMERALD_LANTERN_2, // lit emerald lantern
  ItemIds.JAR_OF_LIGHT, // "The jar also acts as a light source"
  ItemIds.CLUE_COMPASS, // Raging Echoes; "This item also acts as a light source"
  ItemIds.MINING_HELMET, // lit mining helmet (OSRS Wiki, Mining helmet: it needn't be worn for its light)
]);

/** The capes on the Light sources table, including the ordinary worn max cape. */
const CAPE_LIGHT_SOURCE_IDS = new Set([ItemIds.FIREMAKING_CAPE, ItemIds.FIREMAKING_CAPE_T_, ItemIds.MAX_CAPE, ItemIds.MAX_CAPE_3]);

const EQUIPPED_LIGHT_SOURCE_IDS = new Set([
  // Charged abyssal lanterns (every log colour/type; unlit 26822 has no light).
  ItemIds.ABYSSAL_LANTERN_NORMAL_LOGS_,
  ItemIds.ABYSSAL_LANTERN_NORMAL_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_BLUE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_BLUE_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_RED_LOGS_,
  ItemIds.ABYSSAL_LANTERN_RED_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_WHITE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_WHITE_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_PURPLE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_PURPLE_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_GREEN_LOGS_,
  ItemIds.ABYSSAL_LANTERN_GREEN_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_OAK_LOGS_,
  ItemIds.ABYSSAL_LANTERN_OAK_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_WILLOW_LOGS_,
  ItemIds.ABYSSAL_LANTERN_WILLOW_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_MAPLE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_MAPLE_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_YEW_LOGS_,
  ItemIds.ABYSSAL_LANTERN_YEW_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_BLISTERWOOD_LOGS_,
  ItemIds.ABYSSAL_LANTERN_BLISTERWOOD_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_MAGIC_LOGS_,
  ItemIds.ABYSSAL_LANTERN_MAGIC_LOGS__2,
  ItemIds.ABYSSAL_LANTERN_REDWOOD_LOGS_,
  ItemIds.ABYSSAL_LANTERN_REDWOOD_LOGS__2,
]);

// Lumbridge Swamp Caves, excluding the light-optional Chasm of Tears to the north (Juna and
// the light creatures sit at y~9516) and Dorgesh-Kaan to the south.
const LUMBRIDGE_SWAMP_CAVES_BOUNDS = [new Boundary(3136, 3264, 9536, 9600, 0)];
// The Mole Hole under Falador Park (Wiki, Light source: "Light source required"; Mole Hole: a
// light source is not required after the player has built a Fire of Eternal Light there,
// my2arm_fire_mole). The bounds are GiantMole's Look-inside lair.
const MOLE_HOLE_BOUNDS = [new Boundary(1720, 1795, 5120, 5250, 0)];
// Cache world-map area 15 (mosleharmless_cave): region (58,146) and
// regions (58..59,147), plane 0. The south-east map square is not this cave.
const MOS_LE_HARMLESS_CAVE_BOUNDS = [
  new Boundary(3712, 3775, 9344, 9407, 0),
  new Boundary(3712, 3839, 9408, 9471, 0),
];
// Dorgesh-Kaan South Dungeon (Wiki: "The dungeon is dark and requires the player to have a light source"): map square
// (42,81), plane 0, which holds its cave bugs, frogs and slimes, the ladder down from the city (2715,5241), fairy ring AJQ
// and the Blocked tunnel to the Kalphite Lair (2710,5206). The cache world map has no area for it. The agility course
// on the planes above is not covered.
const DORGESH_KAAN_SOUTH_DUNGEON_BOUNDS = [new Boundary(2688, 2751, 5184, 5247, 0)];
// The genie's cavern under the crevice west of Nardah (Wiki, Light source: "The genie's cavern west of Nardah"): the whole
// cave, from the rope's foot at 3374,9305 to the genie at 3371,9320.
const GENIE_CAVERN_BOUNDS = [new Boundary(3360, 3383, 9296, 9327, 0)];
// The Lost Tribe tunnel maze and the Dorgeshuun mine under Lumbridge: rsprox.com 30e858e7 (rev 243) sets darkness_level 2
// with a lit candle on entering the tunnel (tick 2995) and keeps it through the mine (3504-3706); rsprox.net rec 3182
// (rev 232) sets 3 there without a light (tick 1178) and the insect warning (1193). Ours: the rectangle is Quest Helper's
// tunnel and mine zones; the castle cellar (x <= 3219) and the swamp caves (y <= 9600) stay outside it. No fire: rec 3182's
// player had built the Lumbridge swamp fire (my2arm_fire_lumb 1) and still got level 3 in the tunnel.
const LOST_TRIBE_TUNNEL_BOUNDS = [new Boundary(3221, 3327, 9601, 9663, 0)];
// Sophanem Dungeon (Wiki, Light sources: "Light source required"; Sophanem: it "requires a light source to traverse"),
// as rsprox 3015 and 3016 (rev 231) keep darkness_level set in it: the maze, map square (33,68) plane 2 (the bank's
// ladder lands at 2166,4409); the giant scarab's cavern, (35,67) plane 0; and the level the scarab traps drop to,
// (37,66) plane 0. Climbing back to the bank (2799,5160) sends 0 (3015 line 8439): the bank is not dark.
const SOPHANEM_DUNGEON_BOUNDS = [
  new Boundary(2112, 2175, 4352, 4415, 2),
  new Boundary(2240, 2303, 4288, 4351, 0),
  new Boundary(2368, 2431, 4224, 4287, 0),
];

/**
 * How lit a dark area is: each light source's brightness (Wiki, Light sources: "There are three levels
 * of brightness, and these will stack (for example, the brightness of three candles is equivalent to
 * the brightness of one bullseye lantern)... a brightness level above three makes no difference"),
 * per carried or worn copy. The Firemaking cape, the ordinary max cape and a built Fire of
 * Eternal Light are 3.
 */
const BRIGHTNESS = new Map([
  [ItemIds.LIT_TORCH, 1], [ItemIds.LIT_CANDLE, 1], [ItemIds.LIT_BLACK_CANDLE, 1],
  [ItemIds.CANDLE_LANTERN_3, 1], [ItemIds.CANDLE_LANTERN_6, 1],
  [ItemIds.OIL_LAMP_3, 2], [ItemIds.OIL_LANTERN_3, 2], [ItemIds.SAPPHIRE_LANTERN_3, 2],
  [ItemIds.BULLSEYE_LANTERN_3, 3], [ItemIds.EMERALD_LANTERN_2, 3],
  [ItemIds.BRUMA_TORCH, 2], [ItemIds.BRUMA_TORCH_2, 2], [ItemIds.BRUMA_TORCH_OFF_HAND_, 2],
  [ItemIds.MINING_HELMET, 2],
  [ItemIds.KANDARIN_HEADGEAR_1, 2], [ItemIds.KANDARIN_HEADGEAR_2, 2], [ItemIds.KANDARIN_HEADGEAR_3, 2], [ItemIds.KANDARIN_HEADGEAR_4, 2],
  [ItemIds.JAR_OF_LIGHT, 3], [ItemIds.CLUE_COMPASS, 2],
]);
const FULL_BRIGHTNESS = 3;

/**
 * What the player sees in the dark, as live sends it (rsprox 3015, 3199 and Leagues VI 1156, 4053,
 * 4066): varbit darkness_level (278) at 3 less the brightness, with its overlay in
 * overlay_atmosphere (3 darkness_dark, 2 darkness_medium, 1 darkness_light, 0 none), and the minimap
 * hidden (minimap_state 6719 at 2) at level 3 only. Leaving sets 0 and closes the overlay.
 */
const DARKNESS_LEVEL_VARBIT = 278;
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_HIDDEN = 2;
const DARKNESS_OVERLAYS = [null, 97, 98, 96];
// Other scenes use these same groups. Only the exact mount we opened belongs to us.
const darknessMounts = new WeakMap();

function holdDarkness(player, wanted) {
  const sender = player.getPacketSender();
  const target = AtmosphereOverlay.OVERLAY_ATMOSPHERE_UID;
  if (!sender.getSubInterfaceAt) return;
  const current = sender.getSubInterfaceAt(target);
  const mine = darknessMounts.get(player);
  if (current && current !== mine) {
    darknessMounts.delete(player);
    return;
  }
  if (current?.groupId === wanted) return;
  darknessMounts.delete(player);
  // Mounting a group also closes it at any other target where it is already open.
  if (wanted === null || sender.isSubInterfaceOpen?.(wanted)) {
    if (current) sender.closeSubInterfaceMount(current);
    return;
  }
  const mount = sender.mountSubInterface?.(target, wanted, 1);
  if (mount) darknessMounts.set(player, mount);
}

/**
 * Clears the slot for a scene's fade to dark. Only the overlay opened here goes, not another owner's of the same group;
 * the dark opens it again by itself once the scene has left the slot.
 */
function yieldOverlay(player) {
  const mine = darknessMounts.get(player);
  if (!mine) return;
  darknessMounts.delete(player);
  player.getPacketSender().closeSubInterfaceMount(mine);
}

/**
 * Each dark area, with the varbit of a Fire of Eternal Light that lights it for good, if any (Wiki: Fire of
 * Eternal Light, an inextinguishable light source in its area; FireOfEternalLight builds them).
 */
const DARK_AREAS = [
  { name: "Lumbridge Swamp Caves", bounds: LUMBRIDGE_SWAMP_CAVES_BOUNDS, fireVarbit: "my2arm_fire_lumb" },
  { name: "Mole Hole", bounds: MOLE_HOLE_BOUNDS, fireVarbit: "my2arm_fire_mole" },
  { name: "Mos Le'Harmless Cave", bounds: MOS_LE_HARMLESS_CAVE_BOUNDS, fireVarbit: "my2arm_fire_horrors" },
  { name: "Dorgesh-Kaan South Dungeon", bounds: DORGESH_KAAN_SOUTH_DUNGEON_BOUNDS },
  { name: "Genie's cavern", bounds: GENIE_CAVERN_BOUNDS },
  { name: "Lost Tribe tunnel", bounds: LOST_TRIBE_TUNNEL_BOUNDS },
  { name: "Sophanem Dungeon", bounds: SOPHANEM_DUNGEON_BOUNDS },
];

let pluginApi;

function containerHasLightSource(container, ids, excludedItem) {
  const items = container?.getItems?.() ?? [];
  for (const item of items) {
    if (item && item !== excludedItem && ids.has(item.getId())) {
      return true;
    }
  }
  return false;
}

function carriesLightCape(player, excludedInventoryItem) {
  return containerHasLightSource(player?.getInventory?.(), CAPE_LIGHT_SOURCE_IDS, excludedInventoryItem)
    || containerHasLightSource(player?.getEquipment?.(), CAPE_LIGHT_SOURCE_IDS);
}

/** The summed brightness of what the player carries and wears, at most 3. */
function brightness(player, excludedInventoryItem) {
  if (carriesLightCape(player, excludedInventoryItem)) return FULL_BRIGHTNESS;
  let total = 0;
  const count = (container, ids, excluded) => {
    for (const item of container?.getItems?.() ?? []) {
      if (item && item !== excluded && ids.has(item.getId())) total += BRIGHTNESS.get(item.getId()) ?? FULL_BRIGHTNESS;
    }
  };
  count(player?.getInventory?.(), CARRIED_LIGHT_SOURCE_IDS, excludedInventoryItem);
  const equipment = player?.getEquipment?.();
  count(equipment, CARRIED_LIGHT_SOURCE_IDS);
  count(equipment, EQUIPPED_LIGHT_SOURCE_IDS);
  return Math.min(FULL_BRIGHTNESS, total);
}

function hasLightSource(player, excludedInventoryItem) {
  if (containerHasLightSource(player?.getInventory?.(), CARRIED_LIGHT_SOURCE_IDS, excludedInventoryItem) || carriesLightCape(player, excludedInventoryItem)) {
    return true;
  }
  const equipment = player?.getEquipment?.();
  return (
    containerHasLightSource(equipment, CARRIED_LIGHT_SOURCE_IDS) ||
    containerHasLightSource(equipment, EQUIPPED_LIGHT_SOURCE_IDS)
  );
}

/** The dark area at `location`, or null where it is not dark. */
function darkAreaAt(location) {
  if (!location) return null;
  return DARK_AREAS.find((area) => area.bounds.some((bounds) => bounds.inside(location))) ?? null;
}

/** Whether the player has built the Fire of Eternal Light that lights `area` for good. */
function fireLit(player, area) {
  if (!area?.fireVarbit || !pluginApi) return false;
  const id = pluginApi.core.CacheDefinitions.getVarbitId(area.fireVarbit);
  return id != null && Number(player?.getPacketSender?.()?.getVarbit?.(id) ?? 0) === 1;
}

/** Whether the player can see in `area`: a light source of their own, or its fire built. */
function canSee(player, area, excludedInventoryItem) {
  return hasLightSource(player, excludedInventoryItem) || fireLit(player, area);
}

/** Whether the player can see at `location`; anywhere not dark always. */
function canSeeAt(player, location, excludedInventoryItem) {
  const area = darkAreaAt(location);
  return area == null || canSee(player, area, excludedInventoryItem);
}

/**
 * Whether giving up `item` (putting it out or dropping it) would leave the player unable to see where they stand:
 * they can see now, and could not without it.
 */
function wouldLeaveInDark(player, item) {
  const location = player?.getLocation?.();
  return canSeeAt(player, location) && !canSeeAt(player, location, item);
}

/**
 * Refuses giving up the last light in a dark area with `message`, as a game message (rsprox captures, local 1000134
 * ticks 341 and 370 in Lumbridge Swamp Caves: "Extinguishing the lantern/candle would leave you without a light
 * source."). Returns whether it refused.
 */
function refuseLastLight(player, item, message) {
  if (!wouldLeaveInDark(player, item)) return false;
  if (message) player.sendMessage(message);
  return true;
}

function checkExtinguish(request) {
  request.refused = refuseLastLight(request.player, request.item, request.message);
}

// rsprox captures, local 1000134 tick 372: Drop on the only lit candle in Lumbridge Swamp Caves keeps it, with this game
// message and no drop sound. So does a max cape (rsprox 3199 tick 10362).
const LAST_LIGHT_DROP_MESSAGE = "Dropping that would leave you without a light source.";

/** Drop policy: the last carried light in a dark area stays in the inventory. */
function dropLastLight(event) {
  if (refuseLastLight(event.player, event.item, LAST_LIGHT_DROP_MESSAGE)) event.handled = true;
}

function darknessTickMessage(ticks) {
  if (ticks === DARKNESS_WARNING_TICKS) {
    return DARKNESS_WARNING_MESSAGE;
  }
  if (ticks === DARKNESS_SWARM_TICKS) {
    return DARKNESS_SWARM_MESSAGE;
  }
  return null;
}

function takesDarknessDamage(ticks) {
  return ticks >= DARKNESS_SWARM_TICKS + DARKNESS_BITE_DELAY;
}

function clearDarknessTimer(player) {
  if (player.getAttribute(DARKNESS_TICKS_ATTRIBUTE) !== undefined) {
    player.setAttribute(DARKNESS_TICKS_ATTRIBUTE, undefined);
  }
}

/** The darkness level last sent to each player (0 or absent: none). */
const shownLevel = new WeakMap();

/** The level in `area`: 3 less the brightness, 0 with its fire built. */
function darknessLevel(player, area) {
  return fireLit(player, area) ? 0 : FULL_BRIGHTNESS - brightness(player);
}

/** Sends a changed level (the varbit, the minimap) and keeps its overlay in the atmosphere slot. */
function showDarkness(player, level) {
  const before = shownLevel.get(player) ?? 0;
  if (before !== level) {
    const sender = player.getPacketSender();
    sender.sendVarbit(DARKNESS_LEVEL_VARBIT, level);
    if ((before === FULL_BRIGHTNESS) !== (level === FULL_BRIGHTNESS)) {
      sender.sendVarbit(MINIMAP_STATE_VARBIT, level === FULL_BRIGHTNESS ? MINIMAP_HIDDEN : 0);
    }
    if (level === 0) shownLevel.delete(player);
    else shownLevel.set(player, level);
  }
  holdDarkness(player, DARKNESS_OVERLAYS[level]);
}

/** Out of the dark: no insects, no darkness on the screen. */
function leaveDarkness(player, { preserveChasm = false } = {}) {
  if (preserveChasm && inChasm(player.getLocation())) return;
  clearDarknessTimer(player);
  showDarkness(player, 0);
}

/** A tick in the dark; `level` where a place has its own (the braziers in Enakhra's Temple). */
function processDarkness(player, area, level = darknessLevel(player, area)) {
  showDarkness(player, level);
  if (canSee(player, area)) {
    clearDarknessTimer(player);
    return;
  }

  const ticks = (player.getAttribute(DARKNESS_TICKS_ATTRIBUTE) ?? 0) + 1;
  player.setAttribute(DARKNESS_TICKS_ATTRIBUTE, ticks);

  const message = darknessTickMessage(ticks);
  if (message) {
    player.sendMessage(message);
    player.getPacketSender().sendSoundEffect(INSECT_SWARM_SOUND, 1, 0, 0);
  } else if (ticks > DARKNESS_SWARM_TICKS) {
    player.getPacketSender().sendSoundEffect(INSECT_BITES_SOUND, 1, 0, 0);
  }
  if (takesDarknessDamage(ticks)) {
    player
      .getCombat()
      .getHitQueue()
      .addPendingDamage([new pluginApi.core.HitDamage(1, pluginApi.core.HitMask.RED)]);
  }
}

// OSRS Wiki: players cannot attack without a light source in a dark area, but can be attacked.
function canAttackInDarkness(attacker, area) {
  if (!attacker?.isPlayer?.() || canSee(attacker, area)) {
    return null;
  }
  return false;
}

/**
 * The dark-area tick and attack rule for a private copy of a dark area (an instance is a
 * PrivateArea over the same tiles, so the registered dark area never sees its players).
 */
function processDarknessAt(player) {
  const area = darkAreaAt(player.getLocation());
  if (area) processDarkness(player, area);
  else if (inChasm(player.getLocation())) showDarkness(player, Math.max(0, CHASM_DIMNESS - brightness(player)));
  else leaveDarkness(player);
}

function canAttackInDarknessAt(attacker) {
  const area = darkAreaAt(attacker?.getLocation?.());
  return area ? canAttackInDarkness(attacker, area) : null;
}

// rsprox 930052 (rev 242, members world) ticks 2734 and 2736: Attack on a cave horror in an unlit Mos Le'Harmless Cave
// sends this game message on the click's tick, once per click.
const CANT_SEE_TO_ATTACK_MESSAGE = "You can't see to attack anything!";

/**
 * The attack rule for every dark area and its private copies (the Mole Hole instance), as a refusal the core tells the
 * player on their own attack only, never when the same check runs passively. An auto-retaliation is refused without a
 * word, as IcyBreath.Wyvern does: 930052 had auto-retaliate off, so no recording shows a dark-area retaliation.
 */
function refuseAttackInDarkness(event) {
  if (canAttackInDarknessAt(event.attacker) !== false) return;
  event.allow = false;
  if (event.attacker?.getCombat?.()?.isAutoRetaliating?.() === true) return;
  event.message = CANT_SEE_TO_ATTACK_MESSAGE;
}

// rsprox.com 8fff276fa0 t141 and 7e9a566868 t104 open darkness_medium (98).
// A lit sapphire lantern clears the screen on entry (162a4e1eb2 t19336).
// Infer intermediate brightness from the stacking rule in Light sources, revision 15383277.
const CHASM_DIMNESS = 2;
// When loaded, TearsOfGuthixCave owns Juna and the game, but the
// same light persists across both areas (rsprox.com 8d970671 t14-302).
const CHASM_APPROACH = new Boundary(3200, 3250, 9472, 9535, 2);
const CHASM_CAVE = new Boundary(3251, 3261, 9514, 9520, 2);

function inChasm(location) {
  return CHASM_APPROACH.inside(location) || CHASM_CAVE.inside(location);
}

function processChasmCave({ player }) {
  processDarknessAt(player);
}

function leaveChasmCave({ player, logout }) {
  leaveDarkness(player, { preserveChasm: !logout });
}

// An actor has one area. Supply the cave ticks and exits only if the minigame is absent.
function registerChasmCave({ names }) {
  if (!names.has("TearsOfGuthix")) pluginApi.registerArea(chasmArea(pluginApi.core, CHASM_CAVE));
}

function chasmArea({ Area }, boundary) {
  // Light is optional here (Chasm of Tears, revision 15377455). Keep the screen effect
  // separate from the dark areas that prohibit attacks, refuse drops and start the swarm.
  class ChasmOfTears extends Area {
    getName() {
      return "Chasm of Tears";
    }

    process(mobile) {
      if (!mobile.isPlayer()) return;
      processDarknessAt(mobile.getAsPlayer());
    }

    postLeave(mobile, logout) {
      if (mobile.isPlayer()) leaveDarkness(mobile.getAsPlayer(), { preserveChasm: !logout });
    }
  }

  return new ChasmOfTears([boundary]);
}

function createDarkArea(api, dark) {
  class DarkArea extends api.core.Area {
    /** The insects bite every tick. */
    runsEveryTurnForBots() { return true; }

    constructor() {
      super(dark.bounds);
      this.dark = dark;
    }

    getName() {
      return dark.name;
    }

    process(mobile) {
      if (mobile.isPlayer()) {
        processDarkness(mobile.getAsPlayer(), dark);
      }
    }

    postLeave(mobile) {
      if (mobile.isPlayer()) {
        leaveDarkness(mobile.getAsPlayer());
      }
    }
  }

  return new DarkArea();
}

/**
 * An item on the Wiki's Light sources table, carried or worn. The combined max capes are not on it: of the Firemaking
 * cape they keep only the warmth (Wiki: Max cape, Variants).
 */
const isLightSource = (itemId) => [CARRIED_LIGHT_SOURCE_IDS, EQUIPPED_LIGHT_SOURCE_IDS, CAPE_LIGHT_SOURCE_IDS].some((ids) => ids.has(itemId));

module.exports = {
  name: "Darkness",
  description: "Makes Lumbridge Swamp Caves, the Mole Hole, Mos Le'Harmless Cave, the Dorgesh-Kaan South Dungeon, the genie's cavern near Nardah, the Sophanem Dungeon and the Lost Tribe tunnel and mine dark: the screen darkens by how bright your light sources are, and without a lit one the minimap goes, you are warned, then bitten by insects every tick, and cannot attack; your last light cannot be dropped there.",
  hasLightSource,
  isLightSource,
  darkAreaAt,
  canSee,
  canSeeAt,
  wouldLeaveInDark,
  refuseLastLight,
  LAST_LIGHT_DROP_MESSAGE,
  processDarkness,
  processDarknessAt,
  canAttackInDarknessAt,
  CANT_SEE_TO_ATTACK_MESSAGE,
  clearDarknessTimer,
  showDarkness,
  leaveDarkness,
  yieldOverlay,
  brightness,
  darknessLevel,
  darknessTickMessage,
  takesDarknessDamage,
  DARKNESS_WARNING_TICKS,
  DARKNESS_SWARM_TICKS,
  LUMBRIDGE_SWAMP_CAVES_BOUNDS,
  MOLE_HOLE_BOUNDS,
  register(api) {
    pluginApi = api;
    for (const dark of DARK_AREAS) api.registerArea(createDarkArea(api, dark));
    api.registerArea(chasmArea(api.core, CHASM_APPROACH));
    api.onCustomEvent("plugins:loaded", registerChasmCave);
    api.onCustomEvent("tears-of-guthix:cave-process", processChasmCave);
    api.onCustomEvent("tears-of-guthix:cave-leave", leaveChasmCave);
    api.onCustomEvent("darkness:extinguish", checkExtinguish);
    api.onItemDropPolicy(dropLastLight);
    api.onCanAttack(refuseAttackInDarkness);
    api.log("registered", {
      carriedLightSources: CARRIED_LIGHT_SOURCE_IDS.size,
      equippedLightSources: EQUIPPED_LIGHT_SOURCE_IDS.size,
      darkAreas: DARK_AREAS.map((dark) => dark.name),
    });
  },
};
