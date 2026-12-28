// Run after `yarn build`: node --test tests/endless-night-bottle.test.cjs
// The bottle of the endless night takes 24 off the player's approval on Miscellania (rsprox 948, rev 235, world 367, ticks
// 9687-9690: 32 to 8, three ticks after the drink, and the days still owed to the kingdom after it; the Wiki's page for the
// rest). Drunk from the inventory aboard a raft through the client's packets, every plugin loaded, and read as the client is
// told it (varbit misc_approval); who left logs in from their save. Supplied, not played: the account, its quests and approval,
// the boat, the bottle, a move to Miscellania, and what cuts the scene short.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");

const BOTTLE = 31874, HEADY_BEER = 31861;
const APPROVAL = 72; // varbit misc_approval, 0 to 127
const DOCK = [3068, 2987], MISCELLANIA = [2534, 3862];
const DAY = 24 * 60 * 60 * 1000;
const REMEMBERS = "You remember spending a lot of time on Miscellania, and don't think they will thank you for it.";
const FORGETS = "Try as you might, you can't remember what you did. You just know it was bad.";
const RULER = { "Throne of Miscellania": "complete" };

const codec = new JsonPlayerPersistence();
const saved = (s) => JSON.stringify(PlayerSave.fromPlayer(s.player), codec.replacer.bind(codec));

/** Logs the player of a save in at a tile. */
async function login(t, save, at) {
  const s = await scenario(t, { at });
  codec.hydratePlayerSave(JSON.parse(save, codec.reviver.bind(codec))).applyToPlayer(s.player);
  s.player.moveTo(new s.core.Location(...at, 0));
  PluginManager.emitPlayerLogin({ player: s.player, username: s.player.getUsername() });
  await s.ticks(2);
  return s;
}

/** A player aboard a raft with bottles; `save`: logged in from it at the dock, instead of a new one. */
async function aboard(t, { approval, mode, quests = RULER, bottles = 1, drink = "Bottle of the endless night", save }) {
  const s = save ? await login(t, save, DOCK)
    : await scenario(t, { at: DOCK, quests, skills: { sailing: 50 }, inventory: Array(bottles).fill(drink) });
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
    /** Drinks one: the warning, Yes, and on to the tick it is gone. */
    async drink(id = BOTTLE) {
      const bottles = () => read.getInventory().filter((item) => item.id === id);
      const before = bottles().length;
      write.useItem(bottles()[0].slot, "Drink");
      for (let tick = 0; tick < 12 && bottles().length === before; tick++) {
        await s.ticks(1);
        const dialog = read.getDialog();
        if (dialog?.kind === "options") write.clickDialog(dialog.options.indexOf("Yes."));
        else if (dialog) write.continueDialog();
      }
      assert.equal(bottles().length, before - 1, "the bottle is drunk");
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

/** A ruler after Royal Trouble with 32 approval who was on Miscellania on the clock's day 0 and carries a bottle: their save. */
async function visitor(t) {
  const s = await scenario(t, {
    at: MISCELLANIA, quests: { ...RULER, "Royal Trouble": "complete" }, skills: { sailing: 50 }, inventory: ["Bottle of the endless night"],
  });
  PluginManager.emitCustomEvent("miscellania:set-approval", { player: s.player, value: 32 });
  PluginManager.emitPlayerLogin({ player: s.player, username: s.player.getUsername() });
  await s.ticks(1);
  return saved(s);
}
/** A clock at noon (UTC) of a day, turned by hand. */
function clock(t) {
  const noon = Math.floor(Date.now() / DAY) * DAY + DAY / 2;
  const time = { days: 0 };
  t.mock.method(Date, "now", () => noon + time.days * DAY);
  return time;
}

test("five days owed at the login are paid right after the 24 are taken, each day by itself, as in the recording: 32, 8, 12, 17, 23, 30, 32 in one tick", async (t) => {
  const time = clock(t);
  const save = await visitor(t);
  time.days = 5;
  const s = await aboard(t, { save });
  await s.drink();
  await s.ticks(2);
  assert.equal(s.approval(), 32);
  const seen = [], sender = s.player.getPacketSender(), send = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (...args) => { if (args[0] === APPROVAL) seen.push(args[1]); return send(...args); });
  await s.ticks(1);
  assert.deepEqual([[...new Set(seen)], s.approval(), s.said(REMEMBERS)], [[8, 12, 17, 23, 30, 32], 32, true]);
});

test("a player who was on Miscellania that day has none owed: 8, and the recording's steps one login a day", async (t) => {
  const time = clock(t);
  let s = await aboard(t, { save: await visitor(t) });
  await s.drink();
  await s.ticks(6);
  assert.equal(s.approval(), 8);
  const seen = [];
  for (time.days = 1; time.days <= 6; time.days++) {
    s = await login(t, saved(s), MISCELLANIA);
    seen.push(s.sdk.client.read.getVarbit(APPROVAL));
  }
  assert.deepEqual(seen, [12, 17, 23, 30, 32, 32]);
});

/** What cuts the scene short, and whether the player has to log in again. */
const CUTS = {
  "logging out": [({ player }) => player.requestLogout(), true],
  // As the server treats a closed connection (NetworkBuilder's cleanup): the player leaves the world.
  "a lost connection": [({ player, core }) => { player.setDisconnectSource("socket_close"); core.World.getRemovePlayerQueue().push(player); }, true],
  death: [({ player, core }) => player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(200, core.HitMask.RED)]), false],
  "leaving the boat": [({ player }) => Sailing.disembark(player, "the_pandemonium"), false],
};
for (const [what, [cut, left]] of Object.entries(CUTS)) {
  test(`${what} on any tick of the scene changes nothing about the night: taken once`, async (t) => {
    for (const [from, to] of [[100, 76], [10, 32]]) {
      for (let tick = 0; tick <= 5; tick++) {
        let s = await aboard(t, { approval: from });
        await s.drink();
        await s.ticks(tick);
        cut(s);
        await s.ticks(10);
        assert.equal(s.player.isRegistered(), !left, "out of the world");
        if (left) s = await login(t, saved(s), DOCK);
        assert.equal(s.sdk.client.read.getVarbit(APPROVAL), to, `from ${from}, ${tick} ticks after the drink`);
      }
    }
  });
}

test("a server stop on any tick of the scene saves the night with the player, once, whether the server then goes down or on", async (t) => {
  for (const [from, to] of [[100, 76], [10, 32]]) {
    for (let tick = 0; tick <= 5; tick++) {
      const s = await aboard(t, { approval: from });
      await s.drink();
      await s.ticks(tick);
      // As Server.shutdown does: the plugins are told, then every player is saved; nobody logs out first.
      PluginManager.emitServerShutdown({ timestamp: Date.now() });
      const save = saved(s);
      // A stop whose saves fail is called off, and the world goes on.
      await s.ticks(10);
      assert.equal(s.approval(), to, `the world goes on, from ${from}, stopped ${tick} ticks after the drink`);
      const back = await login(t, save, DOCK);
      assert.equal(back.sdk.client.read.getVarbit(APPROVAL), to, `from the save, from ${from}, stopped ${tick} ticks after the drink`);
    }
  }
});

test("a server stop before the heady beer's heads, three ticks after the drink, saves the player with them, once", async (t) => {
  for (let tick = 0; tick <= 3; tick++) {
    const s = await aboard(t, { drink: "Bottle of headless unicornman's heady beer" });
    const heads = () => s.sdk.client.read.getInventory().filter((item) => /^Ensouled .* head$/.test(item.name)).length;
    await s.drink(HEADY_BEER);
    await s.ticks(tick);
    assert.equal(heads(), tick < 3 ? 0 : 28);
    PluginManager.emitServerShutdown({ timestamp: Date.now() });
    assert.equal(s.player.getInventory().getFreeSlots(), 0, `stopped ${tick} ticks after the drink`);
    // Called off: the world goes on, with room again.
    s.player.getInventory().resetItems();
    await s.ticks(10);
    assert.equal(s.player.getInventory().getFreeSlots(), 28, "not given again");
  }
});

test("a second bottle can't be drunk before the first night is over, and takes its own", async (t) => {
  const s = await aboard(t, { approval: 100, bottles: 2 });
  await s.drink();
  const { read, write } = s.sdk.client;
  for (let tick = 0; tick < 4; tick++) {
    write.useItem(read.getInventory().find((item) => item.id === BOTTLE).slot, "Drink");
    await s.ticks(1);
    const dialog = read.getDialog();
    if (dialog?.kind === "options") write.clickDialog(dialog.options.indexOf("Yes."));
  }
  await s.ticks(6);
  assert.equal(s.approval(), 76);
  await s.drink();
  await s.ticks(6);
  assert.equal(s.approval(), 52);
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
