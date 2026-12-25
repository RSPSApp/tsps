// Run after `yarn build`: node --test tests/endless-night-bottle.test.cjs
// The bottle of the endless night takes 24 off the player's approval on Miscellania (rsprox 948, rev 235, world 367, ticks
// 9687-9690: 32 to 8, three ticks after the drink; the Wiki's page for the rest). Drunk from the inventory aboard a raft through
// the client's packets, every plugin loaded, and read as the client is told it (varbit misc_approval). Supplied, not played:
// the account, its quests and approval, the boat and the bottle.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");

const BOTTLE = 31874;
const APPROVAL = 72; // varbit misc_approval, 0 to 127
const KINGDOM = "managing-miscellania:kingdom";
const DAY = 24 * 60 * 60 * 1000;
const REMEMBERS = "You remember spending a lot of time on Miscellania, and don't think they will thank you for it.";
const FORGETS = "Try as you might, you can't remember what you did. You just know it was bad.";
const RULER = { "Throne of Miscellania": "complete" };

async function aboard(t, { approval, mode, quests = RULER }) {
  const s = await scenario(t, { at: [3068, 2987], quests, skills: { sailing: 50 }, inventory: ["Bottle of the endless night"] });
  if (mode) s.player.setAttribute("ironman:mode", mode);
  if (approval !== undefined) PluginManager.emitCustomEvent("miscellania:set-approval", { player: s.player, value: approval });
  Sailing.giveBoat(s.player, "raft", "the_pandemonium");
  t.after(() => { if (Sailing.instanceAboard(s.player)) Sailing.disembark(s.player, "the_pandemonium"); });
  assert.equal(Sailing.board(s.player, "the_pandemonium"), null);
  await s.ticks(2);
  const { read, write } = s.sdk.client;
  return {
    ...s,
    approval: () => read.getVarbit(APPROVAL),
    said: (line) => read.getChat().some((entry) => (entry.message ?? entry.text) === line),
    /** Drinks it: the warning, Yes, and on to the tick it is gone. */
    async drink() {
      write.useItem(read.getInventory().find((item) => item.id === BOTTLE).slot, "Drink");
      for (let tick = 0; tick < 12 && read.getInventory().some((item) => item.id === BOTTLE); tick++) {
        await s.ticks(1);
        const dialog = read.getDialog();
        if (dialog?.kind === "options") write.clickDialog(dialog.options.indexOf("Yes."));
        else if (dialog) write.continueDialog();
      }
      assert.ok(!read.getInventory().some((item) => item.id === BOTTLE), "the bottle is drunk");
    },
  };
}

test("three ticks after the drink Miscellania's approval is 24 lower, with the line that says why", async (t) => {
  const s = await aboard(t, { approval: 100 });
  await s.drink();
  await s.ticks(2);
  assert.deepEqual([s.approval(), s.said(REMEMBERS)], [100, false]);
  await s.ticks(1);
  assert.deepEqual([s.approval(), s.said(REMEMBERS)], [76, true]);
  await s.ticks(10);
  assert.equal(s.approval(), 76, "taken once");
});

for (const [from, to] of [[127, 103], [32, 8], [24, 0], [23, 32], [0, 32]]) {
  test(`approval ${from} becomes ${to}`, async (t) => {
    const s = await aboard(t, { approval: from });
    await s.drink();
    await s.ticks(4);
    assert.equal(s.approval(), to);
  });
}

test("the days owed climb from the lowered value, as in the recording: 32, 8, and after five days 32 again", async (t) => {
  const s = await aboard(t, { approval: 32, quests: { ...RULER, "Royal Trouble": "complete" } });
  const today = Math.floor(Date.now() / DAY);
  s.player.setAttribute(KINGDOM, {
    coffer: 0, workers: { mine: 0, herbs: 0, wood: 0, fish: 0, hardwood: 0, farm: 0 }, cooked: false, hardwoodType: 0, flax: false,
    points: 0, lastDay: today - 5, lastVisitDay: today - 5,
  });
  await s.drink();
  await s.ticks(6);
  assert.equal(s.approval(), 8);
  const seen = [];
  t.mock.method(s.player.getPacketSender(), "sendVarbit", (...args) => { if (args[0] === APPROVAL) seen.push(args[1]); return s.player.getPacketSender(); });
  Sailing.disembark(s.player, "the_pandemonium");
  s.player.moveTo(new s.core.Location(2510, 3862, 0)); // Miscellania
  await s.ticks(3);
  assert.equal(seen.at(-1), 32);
});

test("without Throne of Miscellania, and for an Ultimate Ironman, nothing is remembered or taken", async (t) => {
  for (const setup of [{ quests: {}, approval: 100 }, { mode: "ultimate", approval: 100 }]) {
    const s = await aboard(t, setup);
    await s.drink();
    await s.ticks(6);
    assert.deepEqual([s.approval(), s.said(FORGETS), s.said(REMEMBERS)], [100, true, false], JSON.stringify(setup));
  }
});

test("a Hardcore Ironman's approval falls like anyone's", async (t) => {
  const s = await aboard(t, { mode: "hardcore", approval: 100 });
  await s.drink();
  await s.ticks(4);
  assert.equal(s.approval(), 76);
});
