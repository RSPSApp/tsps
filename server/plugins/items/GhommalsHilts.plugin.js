"use strict";

/**
 * Ghommal's hilts 1-6 and Ghommal's avernic defenders 5 and 6 (#7976). Sources: the Wiki's pages for each item
 * (hilt 1 15190351, 2 15190352, 3 15284745, 4 15190354, 5 15329080, 6 15385920; defender 5 15320319, 6 15324597;
 * the defender's transcript 15008466; Combat Achievements 15435123), the cache, and rsprox 3284 and 819, where the
 * recorder uses Ghommal's avernic defender 6's Trollheim teleport.
 *
 * Teleports. Every hilt has Trollheim, and hilts 4-6 Mor Ul Rek too, in the inventory and worn (the cache's options
 * and params 451 and 452). A defender has both worn, and behind Destinations: "Where would you like to go?" with
 * "Trollheim." and "Mor Ul Rek." (captured). Per day (Wiki): Trollheim 3 on hilt 1, 5 on hilt 2, unlimited from
 * hilt 3; Mor Ul Rek 3 on hilt 4, 5 on hilt 5, unlimited on hilt 6. A hilt above the tier the player's points reach
 * now teleports with that tier's allowance (Wiki: Combat Achievements), and not at all where that tier has none.
 * Uses count per destination, in the cache's ca_teleport_count_trollheim and ca_teleport_count_morulrek, so the
 * hilts share one count each; unlimited uses count too (captured: 0 -> 1 on landing). The count clears at 00:00 UTC.
 * Mor Ul Rek lands in the inner city: MorUiRek.plugin.js says who may go there (`teleport:destination-refusal`),
 * and the hilt refuses with its own line (Wiki).
 *
 * The cast (captured): the tier's combat_achievements_teleport seq (the woman_ one for a female character, the
 * _avernic one for a defender) with its spotanim and area sound 200 (delay 65, radius 10) on the click's tick; the
 * reappear seq and spotanim on landing four ticks later, and the animation reset the tick after. No busy varbit and
 * no message. The seqs hold the hilt or the defender in hand themselves. The _red spotanims are taken as Mor Ul
 * Rek's: Trollheim's are the plain ones (captured), and rsprox.net only has the red ones at tiers 4 and 6, tiers
 * with Mor Ul Rek (1955 in 2856 and 3236, 1957 in 791 and 3299); no capture shows a Mor Ul Rek landing.
 *
 * Landing. Trollheim: a free tile of 2898-2899, 3709-3710, the smallest square holding both captured landings
 * (2898,3710 and 2898,3709) and RuneLite Shortest Path's 2899,3710. Mor Ul Rek: 2554,5130 (Shortest Path; the
 * Wiki says south-east of the inner city bank).
 *
 * Tiers. A hilt or defender wields only once its tier's rewards are claimed and the points still reach that tier,
 * as the other tier perks check: the Wiki's line for hilt and defender 5, and "rewards ... become unequippable
 * until the new point requirement is met" for every tier (Combat Achievements). Hilt 5 or 6 joins an Avernic
 * defender, or the locked one, under the same condition. Dismantle gives both back. The boxes are the transcript's.
 *
 * Ours: the used-up and per-use lines follow the diary teleports' (Ardougne cloak 2's is captured), hilt 6's lines
 * say "Grandmaster" where hilt 5's say "Master", and a teleport the current tier doesn't allow says the wield line
 * of the first tier that has it.
 */

/** Combat Achievements' tiers, by hilt number less one. */
const TIERS = ["Easy", "Medium", "Hard", "Elite", "Master", "Grandmaster"];
/** The Wilderness level above which a teleport is refused (the default for item teleports). */
const WILDERNESS_LEVEL = 20;
/** Click to landing, in ticks (captured). */
const CAST_TICKS = 4;
/** Area sound 200 on the cast: 65 client cycles late, heard 10 tiles round (captured). */
const CAST_SOUND = { id: 200, delay: 65, radius: 10 };
/** `{ at, counts }`: when the last teleport was (ms) and the day's uses per destination. */
const DAILY_ATTRIBUTE = "ghommals-hilt:daily";

/** Per day by tier (index: the tier less one): null unlimited, 0 none. */
const DESTINATIONS = {
  trollheim: {
    label: "Trollheim", option: "Trollheim", perDay: [3, 5, null, null, null, null], red: false,
    tiles: [[2898, 3709, 0], [2898, 3710, 0], [2899, 3709, 0], [2899, 3710, 0]],
    varbit: "ca_teleport_count_trollheim", adminName: "Trollheim (God Wars Dungeon entrance)",
  },
  morulrek: {
    label: "Mor Ul Rek", option: "Mor Ul Rek", perDay: [0, 0, 0, 3, 5, null], red: true,
    tiles: [[2554, 5130, 0]],
    varbit: "ca_teleport_count_morulrek", adminName: "Mor Ul Rek (inner city)",
  },
};

const ACCESS_REFUSAL = "You need to have shown a fire cape to Tzhaar-Ket to use this teleport.";
const SPENT_MESSAGE = (limit, label) => `You have already used all ${limit} of your ${label} teleports for today.`;
const USED_MESSAGE = (used, limit, label) => `You have used ${used} of your ${limit} ${label} teleports for today.`;
const WIELD_REFUSAL = (tier) => `You need to have completed the ${tier} tier of Combat Achievement rewards to use this item.`;
const COMBINE_REFUSAL = (tier, hilt) => `You need to have completed the ${tier} tier of Combat Achievements to combine a ${hilt}.`;
const DROPPED = "As you were no longer eligible to hold your hilt, it was dropped to the floor."; // Wiki
const PRESET_TEXT = "Preset items cannot be used for this.";
const NO_ROOM = "You don't have enough inventory space.";
const DESTINATIONS_TITLE = "Where would you like to go?";

let api = null;
let core = null;

/** Item id -> `{ tier, avernic }` for the six hilts and the four defenders. */
const ITEMS = new Map();
/** `${hilt}:${defender}` -> the Ghommal's avernic defender they make. */
const JOINS = new Map();
/** Ghommal's avernic defender -> `{ hilt, defender }` it comes apart into. */
const PARTS = new Map();

function init(core_) {
  const I = core_.ItemIdentifiers;
  ITEMS.clear();
  JOINS.clear();
  PARTS.clear();
  [I.GHOMMALS_HILT_1, I.GHOMMALS_HILT_2, I.GHOMMALS_HILT_3, I.GHOMMALS_HILT_4, I.GHOMMALS_HILT_5, I.GHOMMALS_HILT_6]
    .forEach((id, index) => ITEMS.set(id, { tier: index + 1, avernic: false }));
  const defenders = [
    [I.GHOMMALS_AVERNIC_DEFENDER_5, I.GHOMMALS_HILT_5, I.AVERNIC_DEFENDER, 5],
    [I.GHOMMALS_AVERNIC_DEFENDER_5_L_, I.GHOMMALS_HILT_5, I.AVERNIC_DEFENDER_L_, 5],
    [I.GHOMMALS_AVERNIC_DEFENDER_6, I.GHOMMALS_HILT_6, I.AVERNIC_DEFENDER, 6],
    [I.GHOMMALS_AVERNIC_DEFENDER_6_L_, I.GHOMMALS_HILT_6, I.AVERNIC_DEFENDER_L_, 6],
  ];
  for (const [made, hilt, defender, tier] of defenders) {
    ITEMS.set(made, { tier, avernic: true });
    JOINS.set(`${hilt}:${defender}`, made);
    PARTS.set(made, { hilt, defender });
  }
}

function itemName(id) {
  return core.CacheDefinitions.getItem(id)?.name ?? String(id);
}

/** What `combat-achievements:tier` says of one tier (by its number, 1-6); null where nobody answers. */
function tierQuery(player, tier) {
  const request = { player, tier: TIERS[tier - 1], unlocked: null, claimed: null, currentThresholdMet: null };
  api.emitCustomEvent("combat-achievements:tier", request);
  return request;
}

/** The tier's rewards claimed and the points still reaching it: what wielding and combining need. */
function holdsTier(player, tier) {
  const request = tierQuery(player, tier);
  return request.claimed === true && request.currentThresholdMet === true;
}

/** Whether the Combat Achievements say that the player no longer holds the tier (not when their plugin is off). */
function lostTier(player, tier) {
  const request = tierQuery(player, tier);
  return request.claimed === false || request.currentThresholdMet === false;
}

/** The highest tier (1-6) the player's points reach now; 0 below Easy. */
function currentTier(player) {
  let reached = 0;
  for (let tier = 1; tier <= TIERS.length; tier++) {
    if (tierQuery(player, tier).currentThresholdMet === true) reached = tier;
  }
  return reached;
}

/** A day's allowance at a tier: null unlimited, 0 none. */
function allowance(destination, tier) {
  return tier > 0 ? destination.perDay[tier - 1] : 0;
}

function dayOf(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Today's record, or null once the day has turned (00:00 UTC). */
function today(player) {
  const state = player.getAttribute(DAILY_ATTRIBUTE);
  if (!state || !Number.isFinite(Number(state.at))) return null;
  return dayOf(Number(state.at)) === dayOf(Date.now()) ? state : null;
}

function usesToday(player, key) {
  return Number(today(player)?.counts?.[key]) || 0;
}

function countUse(player, key) {
  const counts = { ...(today(player)?.counts ?? {}) };
  counts[key] = (Number(counts[key]) || 0) + 1;
  player.setAttribute(DAILY_ATTRIBUTE, { at: Date.now(), counts });
  return counts[key];
}

/** Sends a destination's counter, capped at what its three bits hold (the unlimited hilts keep counting). */
function sendCount(player, destination, count) {
  const varbitId = core.CacheDefinitions.getVarbitId(destination.varbit);
  if (!Number.isInteger(varbitId)) return;
  const bit = core.CacheDefinitions.getVarbit(varbitId);
  const max = bit ? (2 ** (bit.endBit - bit.startBit + 1)) - 1 : count;
  player.getPacketSender().sendVarbit(varbitId, Math.min(count, max));
}

function gameval(kind, name) {
  const id = kind === "seq" ? core.CacheDefinitions.getSeqId(name) : core.CacheDefinitions.getSpotanimId(name);
  if (!Number.isInteger(id)) throw new Error(`[ghommals-hilts] unknown ${kind} gameval ${name}`);
  return id;
}

/** The cache's names for a cast: by the item's tier, the character's body, a defender's, and Mor Ul Rek's red. */
function castNames({ tier, avernic }, destination, male) {
  const suffix = avernic ? "_avernic" : "";
  const colour = destination.red ? "_red" : "";
  return {
    seq: `combat_achievements_teleport_${male ? "player" : "woman"}_tier_${tier}${suffix}`,
    spotanim: `combat_achievements_teleport_spotanim_tier_${tier}${colour}${suffix}`,
    reappearSeq: `combat_achievements_teleport_reappear_player_tier_${tier}${suffix}`,
    reappearSpotanim: `combat_achievements_teleport_reappear_spotanim_tier_${tier}${colour}${suffix}`,
  };
}

function teleportType(item, destination, male) {
  const { TeleportType, Animation, Graphic, GraphicHeight, Priority, Sound } = core;
  const names = castNames(item, destination, male);
  const animation = (name) => new Animation(gameval("seq", name), Priority.HIGH);
  const graphic = (name) => new Graphic(gameval("spotanim", name), GraphicHeight.LOW, Priority.HIGH);
  return new TeleportType(CAST_TICKS, animation(names.seq), null, animation(names.reappearSeq),
    graphic(names.spotanim), null, graphic(names.reappearSpotanim),
    { sound: new Sound(CAST_SOUND.id, 1, CAST_SOUND.delay, 0), areaSoundRange: CAST_SOUND.radius });
}

/** A free tile of the destination's landing tiles, as captured landings vary. */
function landingTile(destination) {
  const { Location, RegionManager } = core;
  const tiles = destination.tiles.map(([x, y, z]) => new Location(x, y, z));
  const free = tiles.filter((tile) => !RegionManager.blocked(tile, null));
  const choices = free.length > 0 ? free : tiles;
  return choices[Math.floor(Math.random() * choices.length)];
}

/** Why content that gates the tile (Mor Ul Rek's inner city) won't take the character there, or null. */
function destinationRefused(player, tile) {
  const query = { player, x: tile.getX(), y: tile.getY(), z: tile.getZ(), refusal: null };
  api.emitCustomEvent("teleport:destination-refusal", query);
  return typeof query.refusal === "string";
}

/** Whether the player still carries the item, in the inventory or worn. */
function carries(player, itemId) {
  return [...player.getInventory().getItems(), ...player.getEquipment().getItems()]
    .some((carried) => carried && carried.getId() === itemId);
}

/**
 * A teleport from a hilt or defender: the current tier's allowance, Mor Ul Rek's inner city, the day's uses and the
 * usual teleport checks, then the cast. True when it went (or asked first).
 */
function teleport(player, itemId, key) {
  const item = ITEMS.get(itemId);
  const destination = DESTINATIONS[key];
  if (!item || !destination) return false;
  const limit = allowance(destination, Math.min(item.tier, currentTier(player)));
  if (limit === 0) {
    const first = destination.perDay.findIndex((perDay) => perDay !== 0) + 1;
    player.sendMessage(WIELD_REFUSAL(TIERS[first - 1]));
    return false;
  }
  const tile = landingTile(destination);
  if (destinationRefused(player, tile)) {
    player.sendMessage(ACCESS_REFUSAL);
    return false;
  }
  const spent = () => limit !== null && usesToday(player, key) >= limit;
  if (spent()) {
    player.sendMessage(SPENT_MESSAGE(limit, destination.label));
    return false;
  }
  const { TeleportHandler } = core;
  if (!TeleportHandler.checkReqs(player, tile, WILDERNESS_LEVEL)) return false;
  TeleportHandler.confirm(player, tile, () => {
    // A yes after a question (the boat-at-sea warning) checks the day's uses again.
    if (spent()) {
      player.sendMessage(SPENT_MESSAGE(limit, destination.label));
      return;
    }
    const type = teleportType(item, destination, player.getAppearance().isMale());
    TeleportHandler.teleport(player, tile, type, false, () => landed(player, key, limit));
  }, WILDERNESS_LEVEL, { item: itemId });
  return true;
}

/** On landing: the use counted and sent, the day's tally for a limited hilt, and the reset a tick later. */
function landed(player, key, limit) {
  const destination = DESTINATIONS[key];
  const used = countUse(player, key);
  sendCount(player, destination, used);
  if (limit !== null) player.sendMessage(USED_MESSAGE(used, limit, destination.label));
  later(player, 1, () => player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION));
}

function later(owner, ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks, owner, false); }
    execute() { this.stop(); action(); }
  })());
}

/** The defender's Destinations: the captured menu, then the teleport if the defender is still carried. */
function destinations({ player, itemId }) {
  const go = (key) => () => {
    if (carries(player, itemId)) teleport(player, itemId, key);
  };
  api.sendMultiChatboxPrompt(player, DESTINATIONS_TITLE,
    `${DESTINATIONS.trollheim.label}.`, go("trollheim"),
    `${DESTINATIONS.morulrek.label}.`, go("morulrek"));
  return true;
}

/** `{ Trollheim, "Mor Ul Rek" }` for an item: the inventory and worn options share their names. */
function teleportActions(itemId) {
  const actions = {};
  for (const [key, destination] of Object.entries(DESTINATIONS)) {
    actions[destination.option] = ({ player }) => {
      teleport(player, itemId, key);
      return true;
    };
  }
  return actions;
}

/** A hilt or defender wields only while its tier's rewards are held. */
function canEquip(event) {
  const item = ITEMS.get(event?.item?.getId?.());
  if (!item || event.allow === false || holdsTier(event.player, item.tier)) return;
  event.allow = false;
  event.player.sendMessage(WIELD_REFUSAL(TIERS[item.tier - 1]));
}

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never convert. */
function restricted(item) {
  const Item = core.Item;
  return !!item && (item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true);
}

/** The slot holding the item: the event's, else the first unrestricted copy. */
function slotOf(player, itemId, slot) {
  const items = player.getInventory().getItems();
  if (Number.isInteger(slot) && items[slot]?.getId() === itemId) return slot;
  return items.findIndex((item) => item && item.getId() === itemId && !restricted(item));
}

function itemBox(player, text, first, second) {
  const { DialogueChainBuilder, ItemStatementDialogue, DoubleItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(second === undefined
    ? new ItemStatementDialogue(0, first, text) : new DoubleItemStatementDialogue(0, first, second, text)));
}

/** Hilt 5 or 6 on an Avernic defender (or the locked one), with the hilt's tier held: the transcript's box. */
function combine({ player, usedItem, usedItemSlot, usedWithItem, usedWithItemSlot }) {
  const hiltFirst = ITEMS.has(usedItem.getId());
  const [hilt, hiltAt, defender, defenderAt] = hiltFirst
    ? [usedItem, usedItemSlot, usedWithItem, usedWithItemSlot] : [usedWithItem, usedWithItemSlot, usedItem, usedItemSlot];
  const made = JOINS.get(`${hilt.getId()}:${defender.getId()}`);
  if (made === undefined) return false;
  if (restricted(hilt) || restricted(defender)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  const { tier } = ITEMS.get(hilt.getId());
  if (!holdsTier(player, tier)) {
    player.sendMessage(COMBINE_REFUSAL(TIERS[tier - 1], itemName(hilt.getId())));
    return true;
  }
  const inventory = player.getInventory();
  const hiltSlot = slotOf(player, hilt.getId(), hiltAt);
  const defenderSlot = slotOf(player, defender.getId(), defenderAt);
  if (hiltSlot < 0 || defenderSlot < 0) return true;
  // Named before they go (a deleted slot's item is emptied in place). The transcript's line has no full stop.
  const text = `You combine ${itemName(hilt.getId())} with your ${itemName(defender.getId())}, creating ${itemName(made)}`;
  inventory.deleteAtSlot(hiltSlot, 1);
  inventory.deleteAtSlot(defenderSlot, 1);
  inventory.add(new core.Item(made, 1), true);
  itemBox(player, text, made);
  return true;
}

/** Dismantle: the defender and the hilt back, given room for the second (the transcript's double box). */
function dismantle({ player, item, itemId, slot }) {
  const parts = PARTS.get(itemId);
  if (!parts) return false;
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  const inventory = player.getInventory();
  const at = slotOf(player, itemId, slot);
  if (at < 0) return true;
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage(NO_ROOM);
    return true;
  }
  inventory.deleteAtSlot(at, 1);
  inventory.add(new core.Item(parts.defender, 1), true);
  inventory.add(new core.Item(parts.hilt, 1), true);
  itemBox(player, `You dismantle your ${itemName(itemId)} and are left with an ${itemName(parts.defender)} and ${itemName(parts.hilt)}.`,
    parts.defender, parts.hilt);
  return true;
}

function syncOnLogin({ player }) {
  for (const [key, destination] of Object.entries(DESTINATIONS)) {
    const used = usesToday(player, key);
    if (used > 0) sendCount(player, destination, used);
  }
}

/**
 * "player:bootstrap-complete": a worn hilt or defender whose tier the points no longer reach comes off, as new tasks can
 * raise a tier's points between two logins. Wiki (Ghommal's avernic defender 6): it "will automatically be unequipped. If
 * the player's inventory is full when this occurs, the defender will instead be dropped on the ground". The event comes
 * after every login hook, so the points are there and a minigame has already given the player's own gear back. It is
 * dropped a tick later: other listeners of the same event still move the player (a win saved in the Fight Caves).
 */
function takeOffLostTier({ player }) {
  if (!wornWithoutTier(player)) return;
  if (player.getInventory().getFreeSlots() > 0) core.EquipPacketListener.unequip(player, core.Equipment.SHIELD_SLOT);
  else later(player, 1, () => dropLostTier(player));
}

/** The worn hilt or defender whose tier the player lost, or null. Preset copies stay on. */
function wornWithoutTier(player) {
  const worn = player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];
  const hilt = ITEMS.get(worn?.getId());
  return hilt && !restricted(worn) && lostTier(player, hilt.tier) ? worn : null;
}

function dropLostTier(player) {
  if (!player.isRegistered()) return;
  // The rest of the login can have made room (a quest that ends there takes its supplies).
  if (player.getInventory().getFreeSlots() > 0) return void takeOffLostTier({ player });
  const worn = wornWithoutTier(player);
  if (!worn) return;
  const equipment = player.getEquipment();
  equipment.setItem(core.Equipment.SHIELD_SLOT, new core.Item(-1, 0));
  equipment.refreshItems();
  core.BonusManager.update(player);
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  core.ItemOnGroundManager.registerLocation(player, worn, player.getLocation().clone());
  player.sendMessage(DROPPED);
}

/** agent:advance-time: the day's uses move back with the clock, so a day's skip clears them. */
function advanceTime(event) {
  const player = event?.player;
  const ms = Number(event?.ms);
  const state = player?.getAttribute?.(DAILY_ATTRIBUTE);
  if (!state || !(ms > 0) || !Number.isFinite(Number(state.at))) return;
  const hadToday = today(player) !== null;
  player.setAttribute(DAILY_ATTRIBUTE, { ...state, at: Number(state.at) - ms });
  if (hadToday && today(player) === null) {
    for (const destination of Object.values(DESTINATIONS)) sendCount(player, destination, 0);
  }
  event.handledBy?.push?.("GhommalsHilts");
}

function describeTeleports({ list }) {
  for (const [key, destination] of Object.entries(DESTINATIONS)) {
    list.push({ path: ["Items", "Ghommal's hilt"], key: `ghommals-hilt:${key}`, name: destination.adminName, tile: [...destination.tiles.at(-1)] });
  }
}

module.exports = {
  name: "GhommalsHilts",
  description: "Ghommal's hilts and avernic defenders: Trollheim and Mor Ul Rek teleports with the tiers' daily limits, Destinations, the Combat Achievement tier check on wielding and combining, and combining with or dismantling from an Avernic defender.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    init(core);
    const I = core.ItemIdentifiers;
    for (const [id, item] of ITEMS) {
      const actions = teleportActions(id);
      if (item.avernic) Object.assign(actions, { Destinations: destinations, Dismantle: dismantle });
      api.onItemAction(itemName(id), actions);
    }
    for (const hilt of [I.GHOMMALS_HILT_5, I.GHOMMALS_HILT_6]) {
      for (const defender of [I.AVERNIC_DEFENDER, I.AVERNIC_DEFENDER_L_]) {
        api.onItemOnItem(itemName(hilt), itemName(defender), combine, { noted: false });
      }
    }
    api.onCanEquip(canEquip);
    api.persistAttribute(DAILY_ATTRIBUTE, null);
    api.onPlayerLogin(syncOnLogin);
    api.onCustomEvent("player:bootstrap-complete", takeOffLostTier);
    api.onCustomEvent("agent:advance-time", advanceTime);
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  },
  _test: {
    TIERS, DESTINATIONS, DAILY_ATTRIBUTE, CAST_TICKS, ITEMS, JOINS, PARTS, init, castNames, teleportType, teleport,
    currentTier, holdsTier, allowance, usesToday, canEquip, combine, dismantle, destinations, advanceTime, syncOnLogin,
  },
};
