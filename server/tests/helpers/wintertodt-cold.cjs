"use strict";

/**
 * A player in the cold of a real Wintertodt round (scenario.cjs, every plugin loaded): walked in through the Doors of Dinh, with
 * the dice held so that only the ordinary cold strikes. At 99 Firemaking with no brazier lit it takes 161, every ten ticks, and
 * the energy stays full.
 */
const assert = require("node:assert/strict");
const { boot, scenario } = require("./scenario.cjs");
const Round = require("../../plugins/minigames/wintertodt/Round.Wintertodt");
const Attacks = require("../../plugins/minigames/wintertodt/Attacks.Wintertodt");
const Warmth = require("../../plugins/minigames/wintertodt/Warmth.Wintertodt");

/** 0.999: only the ordinary cold strikes. 1: nothing does. 0.3: the ordinary cold and the area attacks. */
let dice = 0.999;

const setDice = (value) => { dice = value; };
const endRound = () => { if (Round.isActive()) Round.endRound(); };

/** Hands `before`, `beforeEach` and `after` of the test file what every round here needs. */
function hold({ before, beforeEach, after }) {
  before(async () => { await boot(); Attacks.useRandom(() => dice); });
  beforeEach(() => { dice = 0.999; endRound(); });
  after(() => { endRound(); Attacks.useRandom(Math.random); });
}

/** Someone in the prison, wearing these and carrying those, with `warmth` left. */
async function inside(t, worn, warmth, seed = 7, carried = []) {
  const s = await scenario(t, { at: [1630, 3962], seed, skills: { firemaking: 99, hitpoints: 90 }, inventory: [...worn, ...carried].map((name) => [name, 1]) });
  const run = await s.run(async (sdk) => {
    for (const name of worn) await sdk.client.actions.equipItem(new RegExp(`^${name}$`));
    await sdk.client.actions.interactLoc("Doors of Dinh", "Enter");
  }, { maxTicks: 60 });
  assert.equal(run.reached, true, run.why);
  await s.ticks(5); // the fade
  assert.ok(Round.inPrison(s.player), "walked in");
  // Out of the sheltered part by the doors.
  await s.run(async (sdk) => { await sdk.client.actions.walkTo(1630, 3994); }, { maxTicks: 40 });
  Warmth.setWarmth(s.player, warmth);
  const { player } = s;
  player.lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line, ...rest) => { player.lines.push(String(line)); return send(line, ...rest); };
  /** The warmth each blow of the cold left. */
  player.blows = [];
  const splat = player.showHitsplat.bind(player);
  player.showHitsplat = (damage, look, health, ...rest) => { player.blows.push(health.current); return splat(damage, look, health, ...rest); };
  return s;
}

const wears = (s, name) => s.player.getEquipment().getItems().some((item) => item?.getDefinition?.()?.getName?.() === name);
const heard = (s, line) => s.player.lines.filter((it) => it === line).length;

/** The round goes on until `done` or the player is out of the prison. Returns the warmth each blow left. */
async function freeze(s, done = () => false, limit = 1500) {
  s.player.blows.length = 0;
  for (let tick = 0; tick < limit && Round.inPrison(s.player) && !done(); tick++) await s.ticks(1);
  return [...s.player.blows];
}

const CRYSTAL_LINE = "Your escape crystal saves you and is destroyed in the process.";
const crystals = (s) => s.player.getInventory().getItems().filter((item) => item?.getDefinition?.()?.getName?.() === "Escape crystal").length;

/** Someone in the cold of a round with an escape crystal: its own option switches Auto-afk on unless `off`, `idle` ticks before the cold strikes. */
async function withCrystal(t, { off = false, idle = 60, warmth = 1000 } = {}) {
  dice = 1;
  const s = await inside(t, [], 1000, 7, ["Escape crystal"]);
  for (let tick = 0; tick < 500 && !Round.isActive(); tick++) await s.ticks(1);
  assert.equal(Round.isActive(), true);
  if (!off) {
    const { slot } = s.sdk.client.read.getInventory().find((item) => item.name === "Escape crystal");
    s.sdk.client.write.useItem(slot, "Auto-afk");
  }
  await s.ticks(idle);
  Warmth.setWarmth(s.player, warmth);
  dice = 0.999;
  return s;
}

module.exports = { CRYSTAL_LINE, Round, Warmth, crystals, freeze, heard, hold, inside, setDice, wears, withCrystal };
