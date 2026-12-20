// noBotDrops: a plan option that withholds coins and blood money from a bot-versus-bot kill (the veto the bots host once carried,
// now plan data: row, then plan, then the script's default plan). Off unless a level says true; humans are never affected. The plan
// keeper answers the game's two loot hooks; nothing of it lives in the bots host.
// Run after `yarn build`: node --test tests/plan-no-bot-drops.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

const COINS = 995, BLOOD_MONEY = 13307, SHARK = 385;
let n = 0;
const AT = { x: 3200, y: 3200, z: 0 };
beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nobotdrops-")), "bot-plans.json");
  n = 0;
  Plan.useHost({
    deployBots: ({ count }) => ({ spawned: Array.from({ length: count }, () => `Bot${++n}`) }),
    removeBot: () => {}, setParams: () => {}, entries: () => [], play: () => {}, unplay: () => {},
    setup: () => {}, scripts: () => new Map([["fighter", {}]]), runs: () => true, api: null,
  });
});
const player = (name, bot) => ({ name, bot, isPlayer: () => true });
/** The keeper's hooks over a fake world: `bot` marks who is a bot. */
function world() {
  const handlers = {};
  const S = {
    on: (event, fn) => { handlers[event] = fn; }, every: () => () => {}, log: () => {}, worldCycle: () => 0,
    name: (h) => h.name, resolve: (h) => h, isBot: (h) => h.bot === true,
    core: { ItemIdentifiers: { COINS, BLOOD_MONEY } },
  };
  Plans.startKeeper(S, { setup() {}, removeBot() {}, unplay() {}, restore() {}, restoreWait() {} });
  return handlers;
}
const start = (plan) => { Plan.save({ id: "crew", name: "Crew", ...plan }); return Plan.deploy("crew", { location: AT, trigger: "now" }); };
const loot = (handlers, killer, victim, itemId) => {
  const allow = { player: victim, killer, itemId, allow: true };
  handlers["player-death:allow-loot"](allow);
  const drop = { player: victim, killer, item: { getId: () => itemId }, dropEligible: true, handled: false };
  handlers["player:death-item-drop"](drop);
  return { allowed: allow.allow, handled: drop.handled };
};
const killer = player("Bot1", true), botVictim = player("Bot9", true), human = player("Human", false);

test("with noBotDrops on, a bot's kill of a bot withholds coins and blood money, and only those", () => {
  start({ noBotDrops: true, rows: [{ script: "fighter", count: 1 }] });
  const h = world();
  for (const id of [COINS, BLOOD_MONEY]) assert.deepEqual(loot(h, killer, botVictim, id), { allowed: false, handled: true }, `item ${id}`);
  assert.deepEqual(loot(h, killer, botVictim, SHARK), { allowed: true, handled: false }, "other items are untouched");
});

test("the same kill with the option off, unset or in a plan without it behaves as before", () => {
  start({ rows: [{ script: "fighter", count: 1 }] });
  const h = world();
  for (const id of [COINS, BLOOD_MONEY, SHARK]) assert.deepEqual(loot(h, killer, botVictim, id), { allowed: true, handled: false });
  Plans.reset(); n = 0;
  start({ noBotDrops: false, rows: [{ script: "fighter", count: 1 }] });
  assert.deepEqual(loot(world(), killer, botVictim, COINS), { allowed: true, handled: false });
});

test("a human killer or a human victim is never affected", () => {
  start({ noBotDrops: true, rows: [{ script: "fighter", count: 1 }] });
  const h = world();
  assert.deepEqual(loot(h, human, botVictim, COINS), { allowed: true, handled: false }, "a human killer");
  assert.deepEqual(loot(h, killer, human, COINS), { allowed: true, handled: false }, "a human victim");
  assert.deepEqual(loot(h, killer, killer, COINS), { allowed: true, handled: false }, "no self-kill");
});

test("layering: a row beats the plan, the plan beats nothing; a bot outside every run is not affected", () => {
  start({ noBotDrops: true, rows: [{ script: "fighter", count: 1, noBotDrops: false }] });
  assert.deepEqual(loot(world(), killer, botVictim, COINS), { allowed: true, handled: false }, "the row says false");
  Plans.reset(); n = 0;
  start({ rows: [{ script: "fighter", count: 1, noBotDrops: true }] });
  assert.deepEqual(loot(world(), killer, botVictim, COINS), { allowed: false, handled: true }, "the row says true");
  assert.deepEqual(loot(world(), player("Stranger", true), botVictim, COINS), { allowed: true, handled: false }, "in no run");
});

test("the option is checked: true or false only, and it survives save and update", () => {
  assert.throws(() => Plan.save({ id: "bad", name: "Bad", noBotDrops: "yes", rows: [{ script: "fighter", count: 1 }] }), /noBotDrops is true or false/);
  assert.throws(() => Plan.save({ id: "bad", name: "Bad", rows: [{ script: "fighter", count: 1, noBotDrops: 1 }] }), /noBotDrops is true or false/);
  Plan.save({ id: "crew", name: "Crew", rows: [{ script: "fighter", count: 1 }] });
  Plan.update("crew", { noBotDrops: true });
  assert.equal(Plans.get("crew").noBotDrops, true);
  Plan.update("crew", { noBotDrops: null });
  assert.equal(Plans.get("crew").noBotDrops, undefined);
});

test("the shipped PvP fighter's default plan sets it, so its bots behave as they did with the old host rule", () => {
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, "../plugins/bots/plans/default/default-pvp_fighter.json"), "utf8"));
  assert.equal(shipped.noBotDrops, true);
});
