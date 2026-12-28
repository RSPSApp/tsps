// Run after a build: node --test tests/pvp-behaviour.test.cjs
//
// What a PvP bot (pvp_fighter) must do, checked from the outside (docs/agents/pvp-behaviour.md). Each
// scenario of tests/helpers/pvp-behaviour.cjs is a real fight on the whole server, played in its own
// process with a seeded random and a fixed clock; it records only what anyone in the game could see.
// The checks are properties ("it froze the human", "it ate"), so any implementation of the script that
// plays like a player passes, and none that reads the server instead of its client.
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { SCENARIOS } = require("./helpers/pvp-behaviour.cjs");

const HELPER = path.join(__dirname, "helpers", "pvp-behaviour.cjs");
const PARALLEL = Math.max(1, Math.min(3, os.cpus().length - 1));
const MARK = "@@BEHAVIOUR@@";

function play(name) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [HELPER, name], { cwd: path.join(__dirname, ".."), maxBuffer: 64 * 1024 * 1024, timeout: 300_000 },
      (error, stdout, stderr) => {
        const marker = stdout.lastIndexOf(MARK);
        if (error || marker < 0) return reject(new Error(`${name} failed: ${error?.message ?? "no result"}\n${stderr.slice(-2000)}`));
        resolve(JSON.parse(stdout.slice(marker + MARK.length)));
      });
  });
}

// Every scenario starts at once (a few at a time); each test waits for its own.
const results = new Map();
{
  const names = Object.keys(SCENARIOS);
  let next = 0;
  const settle = new Map();
  for (const name of names) {
    const promise = new Promise((resolve, reject) => settle.set(name, { resolve, reject }));
    promise.catch(() => {});
    results.set(name, promise);
  }
  const worker = async () => {
    while (next < names.length) {
      const name = names[next++];
      try { settle.get(name).resolve(await play(name)); } catch (error) { settle.get(name).reject(error); }
    }
  };
  for (let i = 0; i < PARALLEL; i++) worker();
}

const BOT = "DevBot1";
const HUMAN = "Human1";
const PROTECTIONS = ["PROTECT_FROM_MELEE", "PROTECT_FROM_MISSILES", "PROTECT_FROM_MAGIC"];
const OFFENSIVE = ["PIETY", "CHIVALRY", "ULTIMATE_STRENGTH", "SUPERHUMAN_STRENGTH", "RIGOUR", "EAGLE_EYE", "HAWK_EYE", "SHARP_EYE", "AUGURY", "MYSTIC_MIGHT", "MYSTIC_LORE", "MYSTIC_WILL"];
const distance = (a, b) => (a[2] !== b[2] ? Infinity : Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])));
const count = (items) => items.reduce((sum, [, amount]) => sum + amount, 0);
const firstTick = (ticks, check) => ticks.find(check)?.tick ?? -1;

test("engages: a bot attacks a player in reach who leaves it alone", async () => {
  const { ticks } = await results.get("idle_human");
  const at = firstTick(ticks, (t) => t[BOT].target === HUMAN);
  assert.ok(at >= 0 && at < 40, `attacks the human within 40 ticks (first: ${at})`);
});

test("fights back: a bot attacked by a player attacks it", async () => {
  const { ticks } = await results.get("edge_melee");
  assert.ok(firstTick(ticks, (t) => t[BOT].target === HUMAN) >= 0, "targets its attacker");
  assert.ok(ticks.some((t, i) => i > 0 && t[HUMAN].hp < ticks[i - 1][HUMAN].hp), "hits it");
});

test("prayers: a veteran protects against the style it is hit with and boosts its own", async () => {
  const { ticks } = await results.get("veteran_prays");
  assert.ok(ticks.some((t) => t[BOT].prayers.includes("PROTECT_FROM_MELEE")), "Protect from Melee against a whip");
  assert.ok(!ticks.some((t) => t[BOT].prayers.includes("PROTECT_FROM_MAGIC") || t[BOT].prayers.includes("PROTECT_FROM_MISSILES")), "never the wrong overhead");
  assert.ok(ticks.some((t) => t[BOT].prayers.some((p) => OFFENSIVE.includes(p))), "an offensive prayer for its style");
});

test("eats: food goes down and hitpoints up, only once hurt", async () => {
  const { ticks } = await results.get("outmatched");
  const eats = ticks.filter((t, i) => i > 0 && count(t[BOT].inventory) < count(ticks[i - 1][BOT].inventory) && t[BOT].hp > ticks[i - 1][BOT].hp);
  assert.ok(eats.length >= 2, `eats more than once (${eats.length})`);
  for (const t of eats) {
    const before = ticks[t.tick - 1][BOT];
    assert.ok(before.hp < before.maxHp * 0.75, `tick ${t.tick}: ate at ${before.hp}/${before.maxHp}`);
  }
});

test("specials: a rusher spends its special bar on the player it fights", async () => {
  const { ticks } = await results.get("rusher_specs");
  assert.ok(ticks.some((t) => t[BOT].spec < 100), "special energy spent");
});

test("freezes: an ancient-staff bot freezes the melee player chasing it", async () => {
  const { ticks } = await results.get("ancient_staff");
  assert.ok(ticks.some((t) => t[HUMAN].frozen), "the human is frozen");
});

test("vengeance: a lunar bot casts Vengeance in a fight", async () => {
  const { ticks } = await results.get("veteran_prays");
  assert.ok(ticks.some((t) => t[BOT].venged), "has Vengeance up");
});

test("retreats: a bot with no food gets away from a stronger player", async () => {
  const { ticks } = await results.get("no_food");
  const start = ticks[2][BOT].at;
  const away = ticks.slice(2, 80).some((t) => distance(t[BOT].at, start) >= 10 && distance(t[BOT].at, t[HUMAN].at) >= 2);
  assert.ok(away, "moves 10+ tiles from where it was with the human behind it");
});

for (const scenario of ["teleports_out", "teleports_out_f2p"]) test(`teleports: out of food at a 100% chance it teleports away, and comes back restocked (${scenario})`, async () => {
  const { ticks } = await results.get(scenario);
  const post = [...SCENARIOS[scenario].bots[0].at, 0];
  const gone = firstTick(ticks, (t) => t.tick > 20 && t[BOT].hp > 0 && distance(t[BOT].at, [3213, 3424, 0]) <= 5);
  assert.ok(gone > 0, "lands in Varrock");
  assert.ok(gone <= 20 + 18, `within a few seconds of its last food (${(gone - 20) * 0.6} s)`);
  assert.ok(ticks.slice(20, gone + 1).every((t) => t[BOT].hp > 0), "alive");
  const back = ticks.slice(gone).find((t) => distance(t[BOT].at, post) <= 30);
  assert.ok(back && back[BOT].hp === back[BOT].maxHp && count(back[BOT].inventory) >= count(ticks[2][BOT].inventory) - 1, "back at its post with its kit");
});

test("reacts: attacked, a bot hits back within a few ticks, potions or not", async () => {
  for (const scenario of ["edge_melee", "veteran_prays", "outmatched"]) {
    const { ticks } = await results.get(scenario);
    const hit = firstTick(ticks, (t) => t[HUMAN].target === BOT && t[HUMAN].sinceSwing === 0);
    const back = firstTick(ticks, (t) => t.tick >= hit && t[BOT].sinceSwing != null && t[BOT].sinceSwing <= t.tick - hit + 5);
    assert.ok(hit >= 0 && back >= 0 && back - hit <= 3, `${scenario}: attacked on tick ${hit}, hits back on ${back}`);
  }
});

test("out of runes, a mage puts its staff away and fights on with the bow it carries", async () => {
  const { ticks, items } = await results.get("out_of_runes");
  const carries = (t, id) => t[BOT].inventory.some(([carried]) => carried === id);
  const wields = (t, id) => t[BOT].equipment.some(([worn]) => worn === id);
  // Before the runes are taken (tick 10) it casts with the staff, with all it casts with in its bag, and the bow in reserve.
  assert.ok(wields(ticks[9], items.staff), "it starts with the staff");
  for (const rune of items.runes) assert.ok(carries(ticks[9], rune), `it carries rune ${rune} before`);
  assert.ok(carries(ticks[9], items.bow), "the bow is in its bag");
  for (const rune of items.runes) assert.ok(!carries(ticks[10], rune), `rune ${rune} is gone`);
  // With nothing to cast it draws the bow, once and for good, and swings with it.
  const switched = firstTick(ticks, (t) => t.tick > 10 && t[BOT].hp > 0 && wields(t, items.bow));
  assert.ok(switched > 10 && switched <= 10 + 12, `it draws the bow on tick ${switched}`);
  assert.ok(ticks.slice(switched).every((t) => t[BOT].hp <= 0 || (wields(t, items.bow) && !wields(t, items.staff))), "the staff stays away");
  const swings = ticks.filter((t) => t.tick > switched && t[BOT].hp > 0 && t[BOT].sinceSwing === 0).length;
  assert.ok(swings >= 4, `${swings} attacks with the bow after its runes were gone`);
});
test("chatter: a bot talks in a fight, as a player types (no commands)", async () => {
  const { ticks } = await results.get("edge_melee");
  const said = ticks.flatMap((t) => t.said).filter((s) => s.name === BOT);
  assert.ok(said.length >= 1, "says something");
  for (const { text } of said) assert.ok(!/^::/.test(text) && text.length <= 80, text);
});

test("after a kill the plan restores the bot (its default plan's onKill)", async () => {
  const { ticks } = await results.get("outmatched");
  const kill = firstTick(ticks, (t) => t[HUMAN].hp === 0);
  assert.ok(kill >= 0, "the human dies");
  const full = count(ticks[0][BOT].inventory);
  assert.ok(ticks.slice(kill).some((t) => count(t[BOT].inventory) >= full && t[BOT].hp === t[BOT].maxHp), "food and hitpoints back");
});
