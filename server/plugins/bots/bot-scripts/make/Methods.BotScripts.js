"use strict";

// The make methods (make/data/make-methods.json): turning items into other items at a place
// (cooking, firemaking, smelting, smithing, fletching, crafting, spinning, herblore, bones, runes).
// Item keys in the data are the game's identifiers (RAW_ANCHOVIES, ATTACK_POTION_3_); `patternOf`
// turns one into a pattern that finds the item by its name in a bag or a bank.

const DATA = require("./data/make-methods.json");

const patternOf = (key) => new RegExp(`^${String(key).toLowerCase().split("_").filter(Boolean).join("\\W*")}\\W*$`, "i");

/** `make:fletch:{ARROW_SHAFT}` -> { verb: "fletch", product: "ARROW_SHAFT", other: null }; `make:rc:Air` -> { verb: "rc", rune: "Air" }. */
function parseRecipe(recipe) {
  const [, verb, first, second] = String(recipe).split(":");
  const key = (text) => (text ? text.replace(/[{}]/g, "") : null);
  if (verb === "rc") return { verb, rune: first };
  return { verb, product: key(first), other: key(second) };
}

const METHODS = new Map(DATA.methods.map((method) => [method.id, { ...method, make: parseRecipe(method.recipe) }]));

/** The methods a skill level allows, easiest first. */
function methodsFor(skill, level) {
  return [...METHODS.values()].filter((method) => method.skill === skill && method.level <= level).sort((a, b) => a.level - b.level);
}

/** How many rounds fit in a bag: its free slots after the tools, over what one round takes. */
function roundsPerBag(method) {
  const perRound = Object.values(method.inputs).reduce((sum, amount) => sum + amount, 0);
  const free = 28 - method.tools.length;
  return Math.max(1, Math.floor(free / Math.max(1, perRound)));
}

module.exports = { METHODS, methodsFor, patternOf, parseRecipe, roundsPerBag };
