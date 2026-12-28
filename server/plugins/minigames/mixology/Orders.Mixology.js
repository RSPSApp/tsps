"use strict";

/**
 * Orders and the conveyor belt.
 *
 * - Three orders are always up (varbits 11315-11320: a potion index from enum 5542 and a
 *   modifier, 1 Homogenous, 2 Concentrated, 3 Crystalised). Each order is drawn on its own,
 *   by the potion's Wiki weight among the potions the player's current (boosted) Herblore
 *   level allows (enum 5548), so two or three orders can ask for the same potion. rsprox
 *   captures (14 recordings, 181 draws): 58 draws repeat a potion, against 53.7 expected from
 *   independent draws; in 1107 (base 62-72, shown 72-82 with the Leagues +10) 32 draws ask for
 *   a potion above the base level and none above the shown level, and Anti-leech lotion (78)
 *   and Mixalot (81) first appear at shown 79 and 81. The HUD (script 7063) compares stat_base
 *   with each order's level and adds "You need level N Herblore for this order", which only
 *   happens because an order can be above the base level.
 * - Fulfil-order deposits up to three finished potions: each fills the first open order it
 *   matches, potion and modifier both. With none matching, the first finished potion goes in
 *   unordered for a third of the XP and 10 of its best resin (lye over aga over mox). Digweed
 *   doubles a potion's XP and resin; filling two orders at once pays 20% more resin, three
 *   40% (Wiki; the Leagues captures carry the same 1.4 on their x8).
 * - A hand-in that fills at least one order also plays synth 9512 (delay 20), once however
 *   many it fills. With no finished potion carried, a message box reads "You're not carrying
 *   any finished potions." and nothing else happens.
 * - rsprox captures (4197, 1107): human_pickuptable_walkmerge, synth 2739 (delay 15), one
 *   "You deposit some <col=6800bf>Alco-augmentator</col> and fulfil an order." (or ", but fail
 *   to fulfil an order.") per potion, the resin varps, "You are rewarded <col=0000b2>336</col>/
 *   <col=06600c>448</col>/<col=e00a19>0</col>. You now have ...", every order cleared and
 *   re-drawn on the same tick, varbit 11334 (orders since the last digweed) up by one, one
 *   mm_conveor_travel_<potion> projectile along the belt however many potions go in, for the
 *   potion the first "You deposit some" names (two or three at once, Leagues worlds only, read
 *   by the maintainers: 1107, tick 8859; 4202, tick 126; 4209, tick 78), and an invisible NPC
 *   (13919) on the belt that says "<col=389cff>+336 Mox</col>   <col=11ff00>+448 Aga</col>"
 *   for ten ticks. Everyone up to three map zones from the belt, so also in the lobby, is
 *   sent the projectile (another player's hand-in: 4186, ticks 112 and 176; 4187, ticks 38, 42
 *   and 123; 4184, ticks 158, 211 and 216), but not the text. total_mixology_orders (varp 4480)
 *   counts hand-ins that filled an order.
 */

const Shared = require("./Shared.Mixology");
const Digweed = require("./Digweed.Mixology");

const ORDER_COUNT = 3;
const MODIFIERS = [Shared.MODIFIER.AGITATOR, Shared.MODIFIER.RETORT, Shared.MODIFIER.ALEMBIC];
const MULTI_ORDER_BONUS = 0.2;
const UNORDERED_RESIN = 10;
const UNORDERED_XP_DIVISOR = 3;
const DIGWEED_MULTIPLIER = 2;
const BEST_RESIN_FIRST = ["lye", "aga", "mox"];
const SOUND_DEPOSIT = 2739;
const SOUND_DEPOSIT_DELAY = 15;
const SOUND_ORDER_FILLED = 9512;
const SOUND_ORDER_FILLED_DELAY = 20;
const PROJECTILE = { delay: 10, speed: 120, height: 30, angle: 0, offset: 0 };
const CHATTER_TICKS = 10;
const CHATTER_COLOUR = { mox: "389cff", aga: "11ff00", lye: "ff242f" };
const CHATTER_GAP = "   ";
const NOTHING_TO_DEPOSIT = "You're not carrying any finished potions.";

function orders(player) {
  return Shared.VARBIT.ORDER_TYPE.map((varbit, index) => ({
    index,
    type: Shared.get(player, varbit),
    modifier: Shared.get(player, Shared.VARBIT.ORDER_MODIFIER[index]),
  }));
}

function weightedPick(entries) {
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** Three new orders, each drawn on its own: the same potion can come up more than once. */
function drawOrders(player) {
  const level = Shared.herbloreLevel(player);
  const eligible = [...Shared.potions().values()].filter((entry) => entry.level <= level);
  const pool = eligible.length ? eligible : [Shared.potion(1)];
  return Array.from({ length: ORDER_COUNT }, () => ({
    type: weightedPick(pool).index,
    modifier: MODIFIERS[Math.floor(Math.random() * MODIFIERS.length)],
  }));
}

function refreshOrders(player) {
  for (let order = ORDER_COUNT - 1; order >= 0; order--) {
    Shared.set(player, Shared.VARBIT.ORDER_MODIFIER[order], 0);
    Shared.set(player, Shared.VARBIT.ORDER_TYPE[order], 0);
  }
  drawOrders(player).forEach((order, index) => {
    Shared.set(player, Shared.VARBIT.ORDER_MODIFIER[index], order.modifier);
    Shared.set(player, Shared.VARBIT.ORDER_TYPE[index], order.type);
  });
}

/** A player who has never had orders gets their first three (login, state sync). */
function ensureOrders(player) {
  if (orders(player).every((order) => order.type === 0)) refreshOrders(player);
}

function finishedPotions(player) {
  const found = [];
  player.getInventory().getItems().forEach((item, slot) => {
    const entry = Shared.potionByItem(item?.getId?.());
    if (!entry || entry.finished !== item.getId()) return;
    found.push({
      slot,
      entry,
      modifier: Number(item.getMetaValue?.(Shared.META.MODIFIER)) || 0,
      digweed: item.getMetaValue?.(Shared.META.DIGWEED) === true,
    });
  });
  return found;
}

/** Each potion fills the first open order it matches; none matching, the first goes unordered. */
function choose(player) {
  const carried = finishedPotions(player);
  const open = orders(player).filter((order) => order.type !== 0);
  const deposits = [];
  for (const potion of carried) {
    const order = open.find((candidate) => !candidate.filled
      && candidate.type === potion.entry.index && candidate.modifier === potion.modifier);
    if (!order) continue;
    order.filled = true;
    deposits.push({ ...potion, ordered: true });
  }
  if (!deposits.length && carried.length) deposits.push({ ...carried[0], ordered: false });
  return deposits;
}

function rewardOf(deposit) {
  const multiplier = deposit.digweed ? DIGWEED_MULTIPLIER : 1;
  const resin = { mox: 0, aga: 0, lye: 0 };
  if (deposit.ordered) {
    for (const reagent of Shared.REAGENTS) resin[reagent] = deposit.entry.resin[reagent] * multiplier;
    return { resin, xp: deposit.entry.xp * multiplier };
  }
  const best = BEST_RESIN_FIRST.find((reagent) => deposit.entry.paste[reagent] > 0);
  resin[best] = UNORDERED_RESIN * multiplier;
  return { resin, xp: (deposit.entry.xp / UNORDERED_XP_DIVISOR) * multiplier };
}

function chatterText(resin) {
  let text = resin.mox > 0 ? `<col=${CHATTER_COLOUR.mox}>+${Shared.formatNumber(resin.mox)} Mox</col>` : "";
  if (resin.aga > 0) text += `${CHATTER_GAP}<col=${CHATTER_COLOUR.aga}>+${Shared.formatNumber(resin.aga)} Aga</col>`;
  if (resin.lye > 0) text += `${CHATTER_GAP}<col=${CHATTER_COLOUR.lye}>+${Shared.formatNumber(resin.lye)} Lye</col>`;
  return text;
}

function rewardMessage(player, gained) {
  const colours = Shared.colours(player);
  const part = (values) => Shared.REAGENTS
    .map((reagent) => `<col=${colours[reagent]}>${Shared.formatNumber(values[reagent])}</col>`)
    .join("/");
  const now = { mox: Shared.resin(player, "mox"), aga: Shared.resin(player, "aga"), lye: Shared.resin(player, "lye") };
  return `You are rewarded ${part(gained)}. You now have ${part(now)}.`;
}

/** The "+N Mox" text over the belt, carried for ten ticks by an invisible NPC only this player has. */
function showChatter(player, resin) {
  const npc = Shared.api().spawnNpc({ id: Shared.NPC.CONVEYOR_CHATTER, x: Shared.LOC.CONVEYOR.x, y: Shared.LOC.CONVEYOR.y, z: Shared.LAB.z, wanderRadius: 0, owner: player, ownerOnly: true });
  if (!npc) return;
  const text = chatterText(resin);
  Shared.later(1, () => npc.forceChat(text));
  Shared.later(CHATTER_TICKS, () => Shared.api().removeNpc(npc));
}

/**
 * Live sends what happens on a tile to each player whose map zone (8 by 8 tiles) is at most three from that tile's:
 * in ten normal-world recordings none of the 7,448 projectiles, tile graphics, area sounds and ground items sent by
 * zone, to everyone nearby, came from further, and 1,247 came from exactly three (a projectile 30 tiles away in 1694,
 * tick 6642). Packets sent to one player only (map_anim_specific, obj_add_specific) are not counted and can come from
 * further (4186, ticks 64-76: 13 tile graphics, four zones). The belt's potion is a map_projanim, sent by zone.
 */
const ZONE_BITS = 3;
const ZONES_SEEN = 3;
function inZoneRange(viewer, tile) {
  const zones = (a, b) => Math.abs((a >> ZONE_BITS) - (b >> ZONE_BITS));
  return viewer.getZ() === tile.getZ()
    && Math.max(zones(viewer.getX(), tile.getX()), zones(viewer.getY(), tile.getY())) <= ZONES_SEEN;
}

/** The potion travelling along the belt, for everyone in zone range of it. */
function sendAlongBelt(player, entry) {
  const { Location, CacheDefinitions, World } = Shared.core();
  const graphic = CacheDefinitions.getSpotanimId(`mm_conveor_travel_${entry.code.toLowerCase()}`);
  if (graphic === null) return;
  const start = new Location(Shared.LOC.CONVEYOR.x, Shared.LOC.CONVEYOR.y, Shared.LAB.z);
  const end = new Location(Shared.LOC.CONVEYOR_END.x, Shared.LOC.CONVEYOR_END.y, Shared.LAB.z);
  World.forEachNetworkPlayer((viewer) => {
    if (viewer.getPrivateArea() !== player.getPrivateArea() || !inZoneRange(viewer.getLocation(), start)) return;
    viewer.getPacketSender().sendProjectile(start, end, 0, PROJECTILE.speed, graphic,
      PROJECTILE.height, PROJECTILE.height, null, PROJECTILE.delay, PROJECTILE.angle, PROJECTILE.offset);
  });
}

function fulfil({ player }) {
  if (!Shared.permitted(player)) return;
  const deposits = choose(player);
  if (!deposits.length) {
    Shared.statement(player, NOTHING_TO_DEPOSIT);
    return;
  }
  const inventory = player.getInventory();
  const gained = { mox: 0, aga: 0, lye: 0 };
  let xp = 0;
  for (const deposit of deposits.slice().sort((a, b) => b.slot - a.slot)) inventory.deleteAtSlot(deposit.slot, 1, false);
  inventory.refreshItems();
  for (const deposit of deposits) {
    const reward = rewardOf(deposit);
    for (const reagent of Shared.REAGENTS) gained[reagent] += reward.resin[reagent];
    xp += reward.xp;
    const name = Shared.coloured(player, deposit.entry.name);
    player.sendMessage(deposit.ordered
      ? `You deposit some ${name} and fulfil an order.`
      : `You deposit some ${name}, but fail to fulfil an order.`);
  }
  const filled = deposits.filter((deposit) => deposit.ordered).length;
  const bonus = 1 + MULTI_ORDER_BONUS * Math.max(0, filled - 1);
  for (const reagent of Shared.REAGENTS) {
    const award = { player, minigame: "mastering-mixology", points: Math.floor(gained[reagent] * bonus) };
    Shared.api().emitCustomEvent("minigame:points", award);
    gained[reagent] = award.points;
    if (gained[reagent] > 0) Shared.setResin(player, reagent, Shared.resin(player, reagent) + gained[reagent]);
  }
  if (filled > 0) Shared.addOrdersFulfilled(player, 1);
  player.sendMessage(rewardMessage(player, gained));
  refreshOrders(player);
  Shared.set(player, Shared.VARBIT.ORDERS_SINCE_HERB, Shared.get(player, Shared.VARBIT.ORDERS_SINCE_HERB) + 1);
  Shared.addXp(player, xp);
  Shared.animate(player, "human_pickuptable_walkmerge");
  Shared.sound(player, SOUND_DEPOSIT, SOUND_DEPOSIT_DELAY);
  if (filled > 0) Shared.sound(player, SOUND_ORDER_FILLED, SOUND_ORDER_FILLED_DELAY);
  sendAlongBelt(player, deposits[0].entry);
  showChatter(player, gained);
  Digweed.afterHandIn(player);
}

/** The collection log's Mastering Mixology page counts hand-ins that filled an order (cache script 2735). */
function collectionLogCount(request) {
  if (!request?.player || request.category !== "Mastering Mixology" || request.count != null) return;
  request.count = Shared.ordersFulfilled(request.player);
}

module.exports = function attachOrders(api) {
  api.onObjectInteraction(Shared.OBJECT.CONVEYOR, { "Fulfil-order": fulfil });
  api.onCustomEvent("collection-log:category-count", collectionLogCount);
};

Object.assign(module.exports, { ensureOrders, refreshOrders, drawOrders, orders, choose, rewardOf, chatterText, collectionLogCount });
