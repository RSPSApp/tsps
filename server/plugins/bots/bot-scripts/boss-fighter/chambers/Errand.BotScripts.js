"use strict";

// What the puzzles of the Chambers of Xeric ask of a player besides fighting: things to take, to use and to be rid of.

const { gap, inside } = require("../raid/Stage.BotScripts");
const Supplies = require("../Supplies.BotScripts");

const CLICK_TICKS = 8;
const BAG_SLOTS = 28;
const ROOM_TICKS = 3;

/** The item in the pack with this id or a name like this. */
const held = ({ read }, what) => read.getInventory().find(({ id, name }) => (typeof what === "number" ? id === what : what.test(name))) ?? null;

/** The nearest object of these ids in the room. */
const nearest = ({ locs, me, room: { box } }, ids) => locs.filter((loc) => ids.includes(loc.id) && inside(box, loc)).sort((a, b) => gap(a, me) - gap(b, me))[0] ?? null;

/** Goes to an object and does what it is for; again when it stands idle, and at once when it is another. */
function click({ visit, fight, write, tick, me }, loc) {
  if (!loc) return;
  const at = `${loc.id},${loc.x},${loc.y}`;
  const idle = me.x === visit.clickX && me.y === visit.clickY && me.animation === -1;
  const other = visit.clickAt !== at;
  if (!other && !(idle && tick - visit.clickTick >= 3) && tick - visit.clickTick < CLICK_TICKS) { Object.assign(visit, { clickX: me.x, clickY: me.y }); return; }
  Object.assign(visit, { clickAt: at, clickTick: tick, clickX: me.x, clickY: me.y });
  write.interactLoc(loc.x, loc.y, loc.id, loc.options.find(Boolean));
}

/** Whether there is a free slot in the pack; makes one if not: a vial goes, or food is eaten, or without either the potion with the least left in it is dropped. */
function room({ sdk, read, fight, visit, tick, write }) {
  const pack = read.getInventory();
  if (pack.length < BAG_SLOTS) return true;
  if (!fight.clickDue(visit, "room", tick, ROOM_TICKS) || Supplies.dropVial(sdk)) return false;
  if (Supplies.foodCount(sdk)) {
    Supplies.eat(sdk);
    return false;
  }
  const doses = ({ name }) => Number(name.match(/\((\d)\)$/)?.[1] ?? Infinity);
  const least = pack.filter((item) => doses(item) < Infinity).sort((a, b) => doses(a) - doses(b))[0];
  if (least) write.useItem(least.slot, "Drop");
  return false;
}

/** Drops one thing a tick of what is of no more use. */
function drop(stage, whats) {
  const item = whats.map((what) => held(stage, what)).find(Boolean);
  if (item && stage.fight.clickDue(stage.visit, "drop", stage.tick, 1)) stage.write.useItem(item.slot, "Drop");
}

module.exports = { click, drop, held, nearest, room };
