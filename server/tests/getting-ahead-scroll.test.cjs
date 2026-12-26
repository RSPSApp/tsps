// Run after `yarn build`: node --test tests/getting-ahead-scroll.test.cjs
//
// Getting Ahead's reward as live sends it at the end of Gordon's inspection: the recordings and their completion
// ticks are in docs/quests/getting-ahead/README.md. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GORDON_TILE = [1248, 3687, 0];
const SCROLL = 153;
const MODEL = (SCROLL << 16) | 5;
const FIRST_LINE = 9;
const SCROLL_HEAD = 25151;
let core;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([GORDON_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

test("Gordon's reward: the jingle, the scroll's head and its five lines", async (t) => {
  const f = h.actor(t, { stage: 32, at: [1248, 3686, 0], done: [] });
  const sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendJingle", "sendInterfacePosition"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return send(...args); };
  }
  await h.talk(f, h.spawn(f, core.NpcIdentifiers.GORDON, GORDON_TILE));
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.quest().isComplete(f.player), false, "not before the inspection");
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle"), []);
  for (let i = 0; i < 40 && !h.quest().isComplete(f.player); i++) h.tick(f);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 3000);
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle"), [["sendJingle", 154, 6325]]);
  assert.deepEqual(sent.filter(([name, uid]) => name === "sendInterfacePosition" && uid === MODEL).map(([, , ...at]) => at), [[78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === MODEL)
    .map(({ args }) => args.slice(1)), [[SCROLL_HEAD, 400]]);
  const lines = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >> 16 === SCROLL
    && (args[1] & 0xffff) >= FIRST_LINE && (args[1] & 0xffff) < FIRST_LINE + 7).map(({ args }) => args[0]);
  assert.deepEqual(lines, ["1 Quest Point", "4,000 Crafting XP", "3,200 Construction XP", "3,000 Coins", "Kebos Tannery Access", "", ""]);
});
