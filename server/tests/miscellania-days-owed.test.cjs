// Run after `yarn build`: node --test tests/miscellania-days-owed.test.cjs
// When Miscellania pays its days: on arrival at the islands, not at a login elsewhere (rsprox 1757, 1768, 1835, 1858 and 1885,
// rev 227, Leagues V: approval first moves as the player gets there). Each login is made from the save before it, on a clock the
// test turns; the player's clicks go through the client's packets, every plugin loaded. Supplied, not played: the regent, the
// coffers, the approval, a league's relic, and a walk between two logins.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Kingdom = require("../plugins/world/managingmiscellania/Common.ManagingMiscellania");

const LUMBRIDGE = [3222, 3218], MISCELLANIA = [2534, 3862], FRODI = 3655;
const APPROVAL = 72; // varbit misc_approval, 0 to 127
const DAY = 24 * 60 * 60 * 1000, HOUR = 60 * 60 * 1000;
const RULER = { "Throne of Miscellania": "complete", "Royal Trouble": "complete" };
const POCKET_KINGDOM = { 6: 1 }; // tier 7, slot 1
const codec = new JsonPlayerPersistence();

/** A clock at noon (UTC) of a day, turned by hand. */
function clock(t) {
  const noon = Math.floor(Date.now() / DAY) * DAY + DAY / 2;
  const time = { days: 0, hours: 0 };
  t.mock.method(Date, "now", () => noon + time.days * DAY + time.hours * HOUR);
  return time;
}
const saved = (s) => JSON.stringify(PlayerSave.fromPlayer(s.player), codec.replacer.bind(codec));
const move = (s, [x, y]) => s.player.moveTo(new s.core.Location(x, y, 0));

/** Logs a player in at a tile, from a save or new with the given setup; `league`: on a Raging Echoes world. */
async function login(t, at, { save, league = false, ...setup } = {}) {
  const s = await scenario(t, { at, ...(save ? {} : { quests: RULER, inventory: ["Ring of wealth (5)"], ...setup }) });
  if (league) s.player.setProfile("league");
  if (save) codec.hydratePlayerSave(JSON.parse(save, codec.reviver.bind(codec))).applyToPlayer(s.player);
  else if (league) {
    s.player.setAttribute("league:type", 5);
    s.player.setAttribute("league:areas", [1, 2, 8]); // Misthalin, Karamja and the Fremennik Province with Miscellania
  }
  move(s, at);
  PM.emitPlayerLogin({ player: s.player, username: s.player.getUsername() });
  await s.ticks(2);
  const { read, write } = s.sdk.client;
  const slot = (name) => read.getInventory().find((item) => item.name === name).slot;
  return {
    ...s, slot, write,
    said: () => read.getChat().map((entry) => entry.message ?? entry.text),
    approval: () => read.getVarbit(APPROVAL),
    kingdom: () => s.player.getAttribute(Kingdom.KINGDOM_ATTRIBUTE),
    /** By the ring of wealth, which must be the player's own click. */
    async arrive() {
      write.useItemSubOption(slot("Ring of wealth (5)"), "Rub", "Miscellania");
      await s.ticks(7);
      assert.ok(Kingdom.onIslands(s.player), "the ring took them there");
    },
  };
}

/** A regent with 100 approval and full coffers who was on Miscellania today and then left: their save. */
async function regent(t, setup) {
  const s = await login(t, MISCELLANIA, setup);
  PM.emitCustomEvent("miscellania:set-approval", { player: s.player, value: 100 });
  Kingdom.save(s.player, { ...s.kingdom(), coffer: 7_500_000 });
  return saved(s);
}

/** What the kingdom has after `days` days worked one by one. */
function worked(days, favour = 100, coffer = 7_500_000) {
  let result = { kingdom: { ...Kingdom.freshKingdom(0), coffer }, favour };
  for (let day = 1; day <= days; day++) result = Kingdom.payDays({ ...result.kingdom, lastVisitDay: day }, result.favour, day, true);
  return [result.favour, result.kingdom.coffer, result.kingdom.points];
}
const has = (s) => [s.approval(), s.kingdom().coffer, s.kingdom().points];

test("a login elsewhere leaves five days owed, and the ring of wealth to Miscellania pays them on arrival", async (t) => {
  const time = clock(t);
  const save = await regent(t);
  time.days = 5;
  const s = await login(t, LUMBRIDGE, { save });
  assert.deepEqual(has(s), worked(0));
  await s.arrive();
  assert.deepEqual(has(s), worked(5));
  assert.ok(s.approval() < 100 && s.kingdom().coffer === 7_500_000 - 5 * 75_000, JSON.stringify(has(s)));
  move(s, LUMBRIDGE);
  await s.ticks(2);
  move(s, MISCELLANIA);
  await s.ticks(2);
  assert.deepEqual(has(s), worked(5), "once a day");
});

test("a login on the islands pays the days at once", async (t) => {
  const time = clock(t);
  const save = await regent(t);
  time.days = 5;
  const s = await login(t, MISCELLANIA, { save });
  assert.deepEqual(has(s), worked(5));
  assert.equal(s.kingdom().lastVisitDay, s.kingdom().lastDay);
});

test("whatever the logins and visits, every day is paid once, up to 30 after a visit", async (t) => {
  const time = clock(t);
  // [day, visits]: several logins without a visit, two a day, a gap of 30 days and one of 45.
  for (const story of [
    [[1, false], [2, false], [2, false], [5, false], [9, true]],
    [[1, true], [1, false], [2, false], [3, true], [3, true], [4, true]],
    [[10, false], [20, false], [30, false], [30, true], [31, true]],
    [[10, false], [35, false], [45, true], [46, false], [47, true]],
  ]) {
    time.days = 0;
    let save = await regent(t), paid = 0, visited = 0;
    for (const [day, visits] of story) {
      time.days = day;
      const s = await login(t, LUMBRIDGE, { save });
      if (visits) {
        await s.arrive();
        paid += Math.min(day - visited, 30);
        visited = day;
        move(s, LUMBRIDGE);
        await s.ticks(1);
      }
      assert.deepEqual(has(s), worked(paid), `day ${day} of ${JSON.stringify(story)}`);
      s.player.getInventory().getItems()[0].setId(s.core.ItemIdentifiers.RING_OF_WEALTH_5_); // charged again for the next trip
      save = saved(s);
    }
  }
});

test("a day that turns while the player is online is paid when they next come to the islands, or ask there", async (t) => {
  const time = clock(t);
  const save = await regent(t);
  const away = await login(t, LUMBRIDGE, { save });
  time.days = 1;
  await away.ticks(3);
  assert.deepEqual(has(away), worked(0));
  await away.arrive();
  assert.deepEqual(has(away), worked(1));

  time.days = 0;
  const there = await login(t, MISCELLANIA, { save });
  const frodi = PM.spawnNpc({ id: FRODI, x: MISCELLANIA[0] + 1, y: MISCELLANIA[1], z: 0, wanderRadius: 0 });
  t.after(() => PM.removeNpc(frodi));
  there.sdk.client.read.getNearbyNpcs();
  await there.ticks(2);
  time.days = 1;
  there.write.interactNpc(frodi.getIndex(), "Check-Approval");
  await there.ticks(4);
  assert.deepEqual(has(there), worked(1));
});

test("a new regent's days count from their next login, wherever that is", async (t) => {
  const time = clock(t);
  let s = await login(t, LUMBRIDGE);
  PM.emitCustomEvent("miscellania:set-approval", { player: s.player, value: 100 });
  const save = saved(s);
  time.days = 4;
  s = await login(t, LUMBRIDGE, { save });
  await s.arrive();
  assert.deepEqual(has(s), worked(4, 100, 10_000), "Throne of Miscellania's 10,000 coins paid for four days");
});

test("days still owed when a league player takes Pocket Kingdom are paid as days, and the hours count from there", async (t) => {
  const time = clock(t);
  const save = await regent(t, { league: true, inventory: ["Ring of wealth (5)", "Pocket kingdom"] });
  time.days = 3;
  const s = await login(t, LUMBRIDGE, { save, league: true });
  assert.deepEqual(has(s), worked(0));
  s.player.setAttribute("league:relics", POCKET_KINGDOM);
  const check = async () => {
    s.write.useItem(s.slot("Pocket kingdom"), "Check");
    await s.ticks(1);
    return s.kingdom();
  };
  const [, coffer, points] = worked(3);
  let kingdom = await check();
  assert.ok(s.said().at(-1).startsWith("Your kingdom's approval rating is 100%"), s.said().at(-1));
  assert.deepEqual([kingdom.coffer, kingdom.points], [coffer, points]);
  assert.equal((await check()).coffer, coffer, "once");
  time.hours = 2;
  assert.equal((await check()).coffer, coffer - 2 * 37_500);

  // Without the relic again the days are paid by the day; the hours start anew with the next pick.
  s.player.setAttribute("league:relics", {});
  time.days = 4;
  await s.arrive();
  const byDay = s.kingdom().coffer;
  assert.equal(byDay, coffer - 2 * 37_500 - 75_000);
  s.player.setAttribute("league:relics", POCKET_KINGDOM);
  assert.equal((await check()).coffer, byDay, "no hour of the days already paid");
});

test("the agents' time skip leaves the days owed as a real wait does", async (t) => {
  clock(t);
  const s = await login(t, LUMBRIDGE, { save: await regent(t) });
  PM.emitCustomEvent("agent:advance-time", { player: s.player, ms: 2 * DAY, handledBy: [] });
  assert.deepEqual(has(s), worked(0));
  await s.arrive();
  assert.deepEqual(has(s), worked(2));
  PM.emitCustomEvent("agent:advance-time", { player: s.player, ms: DAY, handledBy: [] });
  assert.deepEqual(has(s), worked(3));
});
