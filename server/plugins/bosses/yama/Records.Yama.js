"use strict";

/**
 * The world's Yama record for his hiscores (interface 913: global killcount, deaths and best
 * time): kept in data/saves/yama-scoreboard.json, as plugins have no world store (as for the
 * Doom's and the Gauntlet's). Personal figures stay on the player (success count, soul debt
 * and best ticks, persisted by their owners).
 */

const fs = require("fs");
const path = require("path");

const file = path.join(process.cwd(), "data", "saves", "yama-scoreboard.json");
let world = null;
let persist = true;

function empty() {
  return { kills: 0, deaths: 0, best: 0 };
}

function worldRecords() {
  if (world) return world;
  world = empty();
  try {
    Object.assign(world, JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    // No file yet, or unreadable: start from zero.
  }
  return world;
}

function save() {
  if (!persist) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(worldRecords(), null, 2));
  } catch (error) {
    console.warn("[yama] could not save the scoreboard", error?.message ?? error);
  }
}

/** A kill in `ticks`: the world's count and best time grow. */
function completed(ticks) {
  const records = worldRecords();
  records.kills++;
  if (ticks > 0 && (!(records.best > 0) || ticks < records.best)) records.best = ticks;
  save();
}

/** A death to Yama in his domain. */
function died() {
  worldRecords().deaths++;
  save();
}

/** For tests: forget the world's record and keep it in memory only. */
function resetWorld() {
  world = empty();
  persist = false;
}

module.exports = { completed, died, worldRecords, resetWorld };
