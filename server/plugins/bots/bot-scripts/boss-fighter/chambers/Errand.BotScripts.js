"use strict";

// What the puzzles of the Chambers of Xeric ask of a player besides fighting: things to take, to use and to be rid of.

const { gap, inside } = require("../raid/Stage.BotScripts");
const Supplies = require("../Supplies.BotScripts");

const CLICK_TICKS = 8;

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

/** Whether there is a free slot in the pack; makes one if not. */
function room({ sdk, read, fight, visit, tick, write }) {
  const pack = read.getInventory();
  if (pack.length < 28) return true;
  const empty = pack.find(({ name }) => /^(Vial|Empty)/.test(name)) ?? pack.find(({ options = [] }) => options.includes("Eat"));
  if (empty && fight.clickDue(visit, "room", tick, 3)) empty.options.includes("Eat") ? Supplies.eat(sdk) || write.useItem(empty.slot, "Eat") : write.useItem(empty.slot, "Drop");
  return false;
}

/** Drops one thing a tick of what is of no more use. */
function drop(stage, whats) {
  const item = whats.map((what) => held(stage, what)).find(Boolean);
  if (item && stage.fight.clickDue(stage.visit, "drop", stage.tick, 1)) stage.write.useItem(item.slot, "Drop");
}

module.exports = { click, drop, held, nearest, room };
