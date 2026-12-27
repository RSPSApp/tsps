const { inDelayedAction } = require("./EquipmentStats.plugin");
let PrayerHandler;
let core;
let pluginApi;

// OpenRune cache names: component.wornitems:deathkeep and interface.deathkeep.
const OPEN_ITEMS_KEPT_ON_DEATH_BUTTON = (387 << 16) | 5;
const ITEMS_KEPT_ON_DEATH_INTERFACE_ID = 4;
const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
const ITEMS_KEPT_VALUE_COMPONENT = (ITEMS_KEPT_ON_DEATH_INTERFACE_ID << 16) | 18;
const ITEMS_KEPT_SETTINGS_COMPONENT = (ITEMS_KEPT_ON_DEATH_INTERFACE_ID << 16) | 12;
const DEATH_ITEMS_INVENTORY_ID = 584;
const DEATH_ITEM_STATE_INVENTORY_ID = 468;
const DEATH_INVENTORY_CAPACITY = 50;
// Clientscript 974 uses these otherwise unrelated object IDs as item-state markers: kept;
// to the gravestone, with the item's grave fee plus one as the count; lost to the killer, or
// dropped where the player dies; and deleted (any other marker). Two more are kept as well, in
// clientscript 977's words: "a downgraded version of this item" (recorded: a locked infernal max
// cape with the PvP toggle on, rsprox 1463), and the same where "its ornament kit will be lost".
const KEPT_ITEM_STATE = 323;
const DOWNGRADED_ITEM_STATE = 343;
const KIT_LOST_ITEM_STATE = 7532;
const GRAVE_ITEM_STATE = 367;
const LOST_ITEM_STATE = 1991;
const DELETED_ITEM_STATE = 368;
// Wiki: Items Kept on Death: the looting bag "disappears completely"; its contents drop.
const LOOTING_BAG = "Looting bag";
// Priced at face value in the guide risk value.
const CURRENCY = new Set(["Coins", "Platinum token"]);
// Recorded in Pest Control (rsprox 4030 t29).
const SAFE_AREA = "You're in a <col=ff0000>safe area</col>.<br>If you die you will keep all the items you brought with you.";
// Ours, as no recording shows either: a gravestone and a retrieval service, or two services, in one short warning. The two
// recorded ones together take seven lines, which push the last toggle over the guide risk value: there is room for four.
const GRAVE_AND_SERVICE = "Some of your items are held in a gravestone and an item retrieval service. If you <col=ffffff>die again</col> before collecting them, those in the service will be <col=ff0000>deleted</col>, and your items will usually be added to <col=ffffff>the same gravestone</col>, with any overflow <col=ff0000>permanently lost</col>.";
const TWO_SERVICES = "You have items stored in more than one item retrieval service.<br>If you <col=ffffff>die again</col> before collecting those items, they will be <col=ff0000>deleted</col>, and cannot be retrieved.";
const FINISH_FIRST = "Please finish what you're doing before opening this menu.";
const REFUSED_SOUND = 2277;
const previewSettings = new WeakMap();
/** Player -> the cycle another of the worn-items tab's screens last opened on. */
const otherScreenOpened = new WeakMap();

/**
 * The toggles open on the player's real state: the skull and Protect Item, and "killed by a player" while any death would
 * go to another player as a PvP one (docs/items-kept-on-death.md, "Which deaths are PvP deaths"). Recorded off on a PvP
 * world's ground with nobody fighting (rsprox 2510). Ours: on in a fight, which no recording shows.
 */
function getSettings(player) {
  let settings = previewSettings.get(player);
  if (!settings) {
    settings = {
      skullActive: player.getSkullTimer() > 0,
      protectItemPrayer: PrayerHandler.isActivated(player, PrayerHandler.PROTECT_ITEM) || PrayerHandler.isActivated(player, PrayerHandler.RUINOUS_PROTECT_ITEM) === true,
      playerKill: core.PlayerDeathTask.wouldBePvpKill(player),
      wildernessLevel: 0,
    };
    previewSettings.set(player, settings);
  }
  return settings;
}

/**
 * What the previewed death costs where the player stands. `items-kept-on-death:place` { player, pvp }: content whose
 * ground makes a death to anything cost what a player's kill does (the Revenant Caves) answers true. The toggles still
 * show as the player set them; with the PvP one off, clientscript 974 heads the lost items "DROPPED near where you die".
 * A PvP death has the level of the ground, and at least 1 (recorded: the PvP toggle alone downgrades a locked cape, 1463).
 * `monsterLevel`: the level of a death to no player, the higher of the level toggle's and the ground's.
 * `levelToggle`: the level toggle's own, 0 when it is off.
 */
function costsHere(player, settings) {
  const place = { player, pvp: false };
  pluginApi.emitCustomEvent("items-kept-on-death:place", place);
  if (!place.pvp && !settings.playerKill) {
    return { ...settings, levelToggle: settings.wildernessLevel, monsterLevel: Math.max(settings.wildernessLevel, core.PlayerDeathTask.deathWildernessLevel(player, false)) };
  }
  return { ...settings, levelToggle: settings.wildernessLevel, playerKill: true, byPlayer: settings.playerKill === true,
    wildernessLevel: Math.max(1, settings.wildernessLevel, core.PlayerDeathTask.deathWildernessLevel(player, true)) };
}

/**
 * The message over the items, "" for none. The items under it are an ordinary death's, in a safe area too, as recorded.
 * `items-kept-on-death:notice` { player, place, safe, grave, held }: a safe area with words of its own sets `place` (a house,
 * Clan Wars), one that calls a death off as it starts (`onPlayerBeforeDeath`), so that no death is left to ask about, sets
 * `safe`, a gravestone sets its warning as `grave`, and a retrieval service that keeps items adds its own to `held`.
 * Ours: the safe area's comes first, and alone; a gravestone and a service share one short warning.
 */
function noticeFor(player) {
  const notice = { player, place: "", safe: false, grave: "", held: [] };
  pluginApi.emitCustomEvent("items-kept-on-death:notice", notice);
  if (notice.place) return notice.place;
  if (notice.safe || losesNothing(player)) return SAFE_AREA;
  const { grave, held } = notice;
  if (grave) return held.length > 0 ? GRAVE_AND_SERVICE : grave;
  return held.length > 1 ? TWO_SERVICES : held[0] ?? "";
}

/** A death to nobody here would lose no items, by the death's own questions. A raid that takes them itself later calls it dangerous. */
function losesNothing(player) {
  if (core.PluginManager.emitShouldDropItemsOnDeath(player, null, true) !== false) return false;
  const danger = { player, killer: null, itemsLost: false, dangerous: false, groupDangerous: false, preview: true };
  pluginApi.emitCustomEvent("player:death-dangerous", danger);
  return !danger.dangerous;
}

function getAmountToKeep(player, settings) {
  const count = settings.skullActive && player.getSkullType() === core.SkullType.RED_SKULL
    ? 0 : (settings.skullActive ? 0 : 3) + (settings.protectItemPrayer ? 1 : 0);
  // The death's own mode rule (PlayerDeathTask.getAmountToKeep), for the preview's PvP and Skull toggles.
  const rule = { player, killer: null, playerKill: settings.playerKill === true, skulled: settings.skullActive === true, count };
  pluginApi.emitCustomEvent("player-death:kept-count", rule);
  return Number.isInteger(rule.count) && rule.count >= 0 ? rule.count : count;
}

/**
 * The death's own choice (PlayerDeathTask.getKeptItems), for the count the toggles give. An
 * ornamented item the death protects beyond the count is listed with the other items, marked
 * kept; the PvP and Wilderness toggles show a death that does not protect it.
 */
function getKeptItems(player, count, settings) {
  const cosmetics = !settings.playerKill && settings.wildernessLevel === 0
    && core.PlayerDeathTask.protectsCosmetics(player, null);
  // The keep hook cannot see these toggles. A PvM preview is 0, so a PvM-only keep still applies.
  player.setAttribute("items-kept-on-death:preview-pvp", settings.playerKill ? 1 : 0);
  player.setAttribute("items-kept-on-death:preview-level", settings.levelToggle);
  try {
    return core.PlayerDeathTask.getKeptItems(player, count, cosmetics, undefined,
      settings.playerKill ? undefined : null);
  } finally {
    player.setAttribute("items-kept-on-death:preview-pvp", 0);
    player.setAttribute("items-kept-on-death:preview-level", 0);
  }
}

/**
 * One item's grave fee: the client multiplies the marker's count by the stack size. An item that comes apart is there as
 * its untradeable parts, and one that breaks as its broken form (only Permanent Deadman's grave gets one).
 */
function graveFee(player, item, parts, settings) {
  const items = parts.length > 0 ? parts.filter((part) => !part.isPlayerTradeable()) : [item];
  const query = { player, items: items.map((part) => ({ id: idAfterDeath(part, settings), amount: 1 })), fee: 0 };
  pluginApi.emitCustomEvent("gravestones:fee", query);
  return Math.max(0, Number(query.fee) || 0);
}

/**
 * Destroyed by a death that does not protect it: `items:never-kept-on-death` { item, playerKill, wildernessLevel,
 * neverKept }, answered by the plugin whose death hook destroys it (NeverKeptOnDeath; the enchanted symbol, the Shadow
 * sword; an unlocked Dizana's quiver in a monster's kill above level 20).
 */
function neverKept(item, settings) {
  const query = { item, playerKill: settings.playerKill === true, wildernessLevel: settings.monsterLevel ?? settings.wildernessLevel, neverKept: false };
  pluginApi.emitCustomEvent("items:never-kept-on-death", query);
  return query.neverKept === true;
}

/** Whether a grave takes this unprotected item after a PvP death (the Gravestones plugin's `gravestones:makes-grave`). */
function toGrave(player, item, settings) {
  const query = { player, item, playerKill: true, byPlayer: settings.byPlayer !== false, makesGrave: false };
  pluginApi.emitCustomEvent("gravestones:makes-grave", query);
  return query.makesGrave === true;
}

/**
 * Whether a death to no player leaves this unprotected item with its owner, broken or as it was (`gravestones:pvm-stays`: a
 * Dizana's quiver), but for a mode whose grave takes every untradeable: there it lies broken.
 */
function staysOnPvmDeath(player, item, settings) {
  if (settings.playerKill || item.isLostOnDeath()) return false;
  const query = { player, item, wildernessLevel: settings.monsterLevel, stays: false };
  pluginApi.emitCustomEvent("gravestones:pvm-stays", query);
  return query.stays === true;
}

/** Whether a PvP death takes this part of an item that comes apart: an imbue scroll and, without a grave, an untradeable kit stay. */
function losesPart(player, part, settings) {
  return part.isPlayerTradeable() || part.isLostOnDeath() || lostToPvpKiller(part, settings)
    || toGrave(player, part, settings) || core.PluginManager.emitShouldKeepItemOnDeath(player, part) === false;
}

/**
 * An untradeable a PvP death takes for the killer: one that comes apart, its main part with the rest (an upgraded
 * Nightmare staff; a bonecrusher necklace's untradeable bonecrusher goes to the grave), or what its plugin says
 * (`items:lost-to-pvp-killer` { item, wildernessLevel, lost }: SlayerHelmet's black mask (i)).
 */
function lostToPvpKiller(item, settings) {
  if (!settings.playerKill || item.isLostOnDeath()) return false;
  const [main] = item.getDefinition().getDeathComponents();
  if (main && new core.Item(main, 1).isPlayerTradeable()) return true;
  const query = { item, wildernessLevel: settings.wildernessLevel, lost: false };
  pluginApi.emitCustomEvent("items:lost-to-pvp-killer", query);
  return query.lost === true;
}

/**
 * How an untradeable that a PvP death leaves with the player stays: broken, mangled, without its kit, or as it was. An
 * untradeable kit (a Fighter torso's) stays the player's too, so it is not "lost". One that comes apart and doesn't break
 * (an ornamented infernal harpoon) only stays where the death makes no grave: to nobody in the Revenant Caves.
 */
function leftState(player, item, parts, settings) {
  if (parts.some((part) => part.isPlayerTradeable()) && core.PlayerDeathTask.isCosmetic(player, item)) return KIT_LOST_ITEM_STATE;
  return parts.length > 0 || breakCost(item, settings) != null ? DOWNGRADED_ITEM_STATE : KEPT_ITEM_STATE;
}

/** `left`: the marker of an item the death does not take; `parts`: what it comes apart into; `breaking`: the settings it breaks by. */
function itemState(player, item, { lostOnDeath, makesGrave, left, parts, breaking }, settings) {
  if (item.getDefinition().getName() === LOOTING_BAG || neverKept(item, settings)) return { itemId: DELETED_ITEM_STATE, quantity: 1 };
  if (!lostOnDeath) return { itemId: left, quantity: 1 };
  if (makesGrave) return { itemId: GRAVE_ITEM_STATE, quantity: 1 + graveFee(player, item, parts, breaking) };
  return { itemId: LOST_ITEM_STATE, quantity: 1 };
}

/**
 * What one lost item adds to the guide risk value: coins and platinum tokens at their face value, any other at the price
 * a death ranks it by (Grand Exchange price, else its alchemy value), and an untradeable at what `gravestones:risk-worth`
 * answers: what it is made of, if that is more. Recorded: the untradeables of rsprox 2979 and 4266 (a Ring of suffering
 * (ri), crystal armour) add 49.7m and 62.1m, where their alchemy values come to 1.9m and 2.0m.
 */
function riskValue(item) {
  const definition = item.getDefinition();
  if (CURRENCY.has(definition.getName())) return Math.max(0, Number(definition.getValue()) || 0);
  const query = { itemId: item.getId(), worth: Math.max(0, Number(core.PlayerDeathTask.keepValue(item)) || 0) };
  if (!definition.isTradeable()) pluginApi.emitCustomEvent("gravestones:risk-worth", query);
  return query.worth;
}

/**
 * Perdu's repair cost (or the mangled fee) for an unprotected item the previewed death breaks, or
 * null: only a PvP death in the Wilderness breaks them (BrokenItems, `broken-items:death-cost`), and a death to no
 * player that leaves them with their owner (staysOnPvmDeath).
 * Wiki, Items Kept on Death (Interface), "Guide risk value": "Repair costs if the item becomes
 * broken and must be repaired via Perdu". It counts whether the broken item stays with the player
 * or is lost.
 */
function breakCost(item, settings) {
  if (!settings.playerKill || settings.wildernessLevel <= 0) return null;
  const query = { item, wildernessLevel: settings.wildernessLevel, cost: null };
  pluginApi.emitCustomEvent("broken-items:death-cost", query);
  return query.cost == null ? null : Math.max(0, Number(query.cost) || 0);
}

/** The id an unprotected item has after the previewed death: its broken or mangled form's if it breaks (`broken-items:broken-form`). */
function idAfterDeath(item, settings) {
  const query = { itemId: item.getId(), wildernessLevel: settings.wildernessLevel, brokenId: null };
  if (breakCost(item, settings) != null) pluginApi.emitCustomEvent("broken-items:broken-form", query);
  return query.brokenId ?? query.itemId;
}

function getDeathItems(player, toKeep, settings, cosmetic = []) {
  const kept = new Set(toKeep);
  const protectedItems = new Set(cosmetic);
  // `tradeablesToFloor`: a mode's rule (Permanent Deadman) that the grave gets only the untradeables.
  const grave = { player, playerKill: settings.playerKill, makesGrave: false, tradeablesToFloor: false };
  pluginApi.emitCustomEvent("gravestones:makes-grave", grave);
  const items = [];
  const states = [];
  let risk = 0;

  for (const item of [
    ...player.getInventory().getItems(),
    ...player.getEquipment().getItems(),
  ]) {
    if (!item || item.getId() <= 0 || item.getAmount() <= 0 || kept.has(item)) {
      continue;
    }

    const tradeable = item.isPlayerTradeable();
    let makesGrave = grave.makesGrave && !(grave.tradeablesToFloor && tradeable);
    if (settings.playerKill && !protectedItems.has(item)) {
      makesGrave = toGrave(player, item, settings);
    }
    // What the killer gets never reaches the grave (Permanent Deadman's takes the other untradeables).
    const lostToKiller = !protectedItems.has(item) && lostToPvpKiller(item, settings);
    const pvmBreaks = !protectedItems.has(item) && staysOnPvmDeath(player, item, settings);
    const stays = pvmBreaks && !grave.everyUntradeable;
    if (lostToKiller || stays) makesGrave = false;
    // A mode that never keeps an item (an Ultimate Ironman, untradeables too), as the death asks it.
    const modeLoses = core.PluginManager.emitShouldKeepItemOnDeath(player, item) === false;
    const lostOnDeath = !protectedItems.has(item)
      && (modeLoses || tradeable || item.isLostOnDeath() || makesGrave || lostToKiller);
    items.push({
      slot: items.length,
      itemId: item.getId(),
      quantity: item.getAmount(),
    });
    // What an unprotected item comes apart into on a PvP death (an ornamented item: the plain one and its kit), or nothing.
    const unprotected = settings.playerKill && !protectedItems.has(item);
    const parts = unprotected ? core.PlayerDeathTask.deathComponents(player, null, item) : [];
    const breaking = pvmBreaks ? { playerKill: true, wildernessLevel: settings.monsterLevel } : settings;
    const left = unprotected || stays ? leftState(player, item, parts, breaking) : KEPT_ITEM_STATE;
    const state = itemState(player, item, { lostOnDeath, makesGrave, left, parts, breaking }, settings);
    states.push({ slot: states.length, ...state });

    const broken = breakCost(item, breaking);
    let cost = 0;
    if (broken != null || (parts.length > 0 && state.itemId !== KEPT_ITEM_STATE)) {
      // The repair, which stands for the main part, and the parts that go. Coins beside a repair are that same cost
      // (activated Bounty Hunter armour).
      cost = (broken ?? 0) * item.getAmount();
      for (const part of broken != null ? parts.slice(1) : parts) {
        const counted = broken != null && part.getDefinition().getName() === "Coins";
        if (!counted && losesPart(player, part, settings)) cost += riskValue(part) * part.getAmount();
      }
    } else if (state.itemId !== KEPT_ITEM_STATE) {
      cost = riskValue(item) * item.getAmount();
    }
    risk = Math.min(Number.MAX_SAFE_INTEGER, risk + cost);
  }

  return { items, states, risk };
}

function open(player, settings = getSettings(player)) {
  const costs = costsHere(player, settings);
  const { ranked, always, cosmetic } = getKeptItems(player, getAmountToKeep(player, settings), costs);
  // What a plugin keeps beyond the count is listed with the other items, marked kept, and not in the top row, which has
  // four slots (recorded: League items in 237/04060, 238/01240 and 238/01244, a locked max cape in 234/00780, 237/04030).
  const toKeep = ranked;
  const deathItems = getDeathItems(player, toKeep, costs, [...always, ...cosmetic]);
  const keptItemIds = toKeep.map((item) => item.getId());
  while (keptItemIds.length < 4) keptItemIds.push(-1);
  player.setInterfaceId(ITEMS_KEPT_ON_DEATH_INTERFACE_ID);
  player
    .getPacketSender()
    .sendSubInterface(MAIN_MODAL_TARGET_UID, ITEMS_KEPT_ON_DEATH_INTERFACE_ID, 0)
    .sendInterfaceScript(
      972,
      [
        settings.skullActive ? 1 : 0,
        settings.protectItemPrayer ? 1 : 0,
        settings.wildernessLevel,
        settings.playerKill ? 1 : 0,
        noticeFor(player),
        toKeep.length,
        ...keptItemIds,
      ],
      undefined,
      undefined,
      {
        [DEATH_ITEMS_INVENTORY_ID]: {
          capacity: DEATH_INVENTORY_CAPACITY,
          slots: deathItems.items,
        },
        [DEATH_ITEM_STATE_INVENTORY_ID]: {
          capacity: DEATH_INVENTORY_CAPACITY,
          slots: deathItems.states,
        },
      },
    )
    .sendInterfaceFlagsRange(ITEMS_KEPT_SETTINGS_COMPONENT, 0, 3, 1)
    .sendString(
      `Guide risk value:<br><col=ffffff>${deathItems.risk.toLocaleString()}</col>`,
      ITEMS_KEPT_VALUE_COMPONENT,
    );
}

/**
 * Refused on the tick Guide prices or the equipment stats opened, which stays (rsprox 228/02246 t518, t566), and during a
 * delayed action (228/02229 t238, Leagues V). The other two buttons send no such line. docs/interface-interruption.md.
 */
function openFromWornItems({ player }) {
  if (otherScreenOpened.get(player) === core.World.getProcessCycle() || inDelayedAction(player)) {
    player.getPacketSender().sendMessage(FINISH_FIRST);
    player.getPacketSender().sendSoundEffect(REFUSED_SOUND, 1, 0);
    return true;
  }
  if (player.busy?.()) {
    player.getPacketSender().sendInterfaceRemoval();
  }
  previewSettings.delete(player);
  open(player);
  return true;
}

function toggleSetting({ player, action }) {
  if (player.getInterfaceId?.() !== ITEMS_KEPT_ON_DEATH_INTERFACE_ID) return false;
  const settings = getSettings(player);
  if (action === 0) settings.protectItemPrayer = !settings.protectItemPrayer;
  else if (action === 1) settings.skullActive = !settings.skullActive;
  else if (action === 2) settings.playerKill = !settings.playerKill;
  else if (action === 3) settings.wildernessLevel = settings.wildernessLevel === 0 ? 21 : 0;
  else return false;
  open(player, settings);
  return true;
}

module.exports = {
  name: "ItemsKeptOnDeath",
  description: "Items Kept on Death screen showing what you would keep or lose, with skull, Protect Item, PvP and Wilderness level toggles.",
  register(api) {
    core = api.core;
    pluginApi = api;
    PrayerHandler = api.getPrayerHandler();
    api.onInterfaceActionButton(OPEN_ITEMS_KEPT_ON_DEATH_BUTTON, openFromWornItems);
    api.onInterfaceActionButton(ITEMS_KEPT_SETTINGS_COMPONENT, toggleSetting);
    api.onCustomEvent?.("worn-items:screen-opened", ({ player }) => otherScreenOpened.set(player, core.World.getProcessCycle()));
  },
  NOTICES: { SAFE_AREA, GRAVE_AND_SERVICE, TWO_SERVICES },
};
