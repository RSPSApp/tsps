"use strict";

/** What a player knows of the Gnome Restaurant's deliveries, for sdk.data.server.bossFight("Gnome Restaurant"): who hands out the jobs, the dishes, and where each customer is. */

const DATA = require("./data/gnome-restaurant-orders.json");
const Orders = require("./Orders.GnomeRestaurant");
const SPAWNS = require("../../../data/definitions/npc-spawns.json");

const GIANNE = [2439, 3502, 1];
/** The bank on the same floor of the Grand Tree. */
const BANK = [2442, 3488, 1];
/** A customer stands so near the tile the guide gives. */
const NEAR = 20;

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** Where a customer is: their spawn by the tile the guide gives, which is a tile or a floor off for some. */
function placeOf({ name, x, y, plane }) {
  const spawn = SPAWNS.filter((one) => one.name === name && apart(one, { x, y }) <= NEAR)
    .sort((a, b) => Math.abs((a.level ?? 0) - plane) - Math.abs((b.level ?? 0) - plane) || apart(a, { x, y }) - apart(b, { x, y }))[0];
  return spawn ? [spawn.x, spawn.y, spawn.level ?? 0] : [x, y, plane];
}

const TIERS = {
  easy: { option: "Get job (easy)", take: Orders.TAKE_EASY, decline: Orders.DECLINE_OPTION },
  hard: { option: "Get job (hard)", take: Orders.TAKE_HARD, decline: Orders.DECLINE_HARD_OPTION },
};

const bossFight = {
  npc: "Gnome Restaurant",
  skill: { name: "cooking", level: Orders.MIN_COOKING },
  bank: BANK,
  gianne: { name: Orders.GIANNE_NAME, at: GIANNE },
  // `enough`: no details of where the customer is.
  box: { item: Orders.BOX_NAME, option: "Check", enough: Orders.NO_DETAILS },
  confirmRefusal: Orders.CONFIRM_REFUSAL,
  tiers: Object.fromEntries(Object.entries(TIERS).map(([tier, options]) => [tier, {
    ...options,
    seconds: DATA.tiers[tier].seconds,
    dishes: Orders.orderable(tier).map(({ name }) => name),
    customers: DATA.recipients.filter((one) => one.tier === tier).map((one) => ({ name: one.name, at: placeOf(one) })),
  }])),
};

module.exports = { bossFight };
