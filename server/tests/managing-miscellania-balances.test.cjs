// From server/ after yarn build: node --test tests/managing-miscellania-balances.test.cjs
// All plugins. Supply the earlier save and its approval, then read the real outgoing packets.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
require("./helpers/clean-hook-log.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { questNamed } = require("../plugins/quests/QuestRuntime");
const { Common, Interface, Ghrim } = require("../plugins/world/ManagingMiscellania.plugin")._test;

const THRONE = "Throne of Miscellania", ROYAL = "Royal Trouble";
const AWAY = [3222, 3218], ISLAND = [2534, 3862];
const APPROVAL = 72, COFFER = 74, POINTS = 11564, LOST = 4513;
const JOBS = [81, 82, 83, 84];
const PAY = [COFFER, POINTS, APPROVAL, LOST];
const login = (player) => PM.emitPlayerLogin({ player, username: player.getUsername() });

function capture(t, player) {
  const sent = t.mock.method(player.getSession(), "sendClientPacket");
  return (ids) => {
    const values = [];
    for (const { arguments: [packet] } of sent.mock.calls) {
      const op = packet[0];
      if (![40, 41, 42].includes(op)) continue; // VARP_SMALL, VARP_LARGE, VARBIT
      const id = packet.readUInt16BE(1);
      if (ids.includes(id) && (op === 42) === (id !== LOST)) {
        values.push([id, op === 40 ? packet[3] : packet.readInt32BE(3)]);
      }
    }
    sent.mock.resetCalls();
    return values;
  };
}

test("Throne completion starts the kingdom with eight working subjects and 10,000 coins", async (t) => {
  const { player } = await scenario(t, { at: AWAY });
  const packets = capture(t, player);
  login(player);
  assert.equal(player.getAttribute(Common.KINGDOM_ATTRIBUTE), undefined);
  assert.deepEqual(packets([...JOBS, COFFER]), []);
  assert.equal(questNamed(THRONE).complete(player, { scroll: false, announce: false }), true);
  // d98bfe20477840fa9c9db1ea475d37e3 t975
  assert.deepEqual(packets([...JOBS, COFFER]), [[81, 2], [83, 2], [82, 2], [84, 2], [74, 10000]]);
  const kingdom = player.getAttribute(Common.KINGDOM_ATTRIBUTE);
  assert.equal(kingdom.lastDay, Common.today());
  assert.equal(Common.workersBusy(kingdom), 8);
  const restored = (await reload(t, player)).getAttribute(Common.KINGDOM_ATTRIBUTE);
  assert.deepEqual(restored, kingdom);
  Interface.open(player);
  assert.equal(player.getPacketSender().getVarp(Interface.VARP_IDLE), 2);
  assert.equal(player.getInterfaceId(), Interface.GROUP);
});

test("Throne completion keeps an existing kingdom and its clock", async (t) => {
  const { player } = await scenario(t, { at: AWAY });
  const saved = { ...Common.freshKingdom(Common.today() - 1), coffer: 5000, points: 100 };
  saved.workers.wood = 3;
  Common.save(player, saved);
  assert.equal(questNamed(THRONE).complete(player, { scroll: false, announce: false }), true);
  assert.deepEqual(player.getAttribute(Common.KINGDOM_ATTRIBUTE), saved);
});

const idle = { mine: 0, herbs: 0, wood: 0, fish: 0, hardwood: 0, farm: 0 };

async function reload(t, player) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const next = await scenario(t, { at: AWAY });
  save.applyToPlayer(next.player);
  return next.player;
}

test("A saved regent without a kingdom starts idle on first login", async (t) => {
  const { player } = await scenario(t, { at: AWAY, quests: { [THRONE]: "complete" } });
  assert.equal(player.getAttribute(Common.KINGDOM_ATTRIBUTE), undefined);
  const regent = await reload(t, player);
  assert.equal(regent.getAttribute(Common.KINGDOM_ATTRIBUTE), null);
  login(regent);
  const saved = (await reload(t, regent)).getAttribute(Common.KINGDOM_ATTRIBUTE);
  assert.equal(saved.coffer, 10000);
  assert.deepEqual(saved.workers, idle);
});

for (const [name, at, allocation] of [
  ["null workers on the islands", ISLAND, { workers: null }],
  ["omitted workers on the mainland", AWAY, {}],
  ["deliberately idle workers on the mainland", AWAY, { workers: idle }],
]) {
  test(`Saved kingdom with ${name} pays once on the first visit and survives collection`, async (t) => {
    const s = await scenario(t, { at, quests: { [THRONE]: "complete" } });
    const yesterday = Common.today() - 1;
    const saved = { coffer: 5000, points: 100, lastDay: yesterday, lastVisitDay: yesterday,
      cooked: true, flax: false, hardwoodType: 0, ...allocation };
    s.player.setAttribute(Common.KINGDOM_ATTRIBUTE, saved);
    PM.emitCustomEvent("miscellania:set-approval", { player: s.player, value: 97 });
    const player = await reload(t, s.player);
    const kingdom = () => player.getAttribute(Common.KINGDOM_ATTRIBUTE);
    assert.deepEqual(kingdom(), saved);
    assert.equal(Common.onIslands(player), at === ISLAND);
    login(player);
    if (at === AWAY) {
      assert.deepEqual(kingdom(), saved);
      player.setLocation(new s.core.Location(...ISLAND));
      PM.emitPlayerMapSquareChange({ player, previous: new s.core.Location(...AWAY), location: player.getLocation() });
    }
    assert.deepEqual([kingdom().coffer, kingdom().points], [4495, 105]);
    assert.equal(Common.workersBusy(kingdom()), 0);
    assert.equal(Ghrim.collect(player), true);
    const again = (await reload(t, player)).getAttribute(Common.KINGDOM_ATTRIBUTE);
    assert.deepEqual(again, { ...saved, workers: allocation.workers ?? {}, coffer: 4495, points: 0,
      lastDay: Common.today(), lastVisitDay: Common.today() });
  });
}

const visits = [
  { name: "five days before Royal Trouble", royal: false, start: [10000, 0, 97], lost: 18883912,
    // 7077741c4fef4651b3aa9f4692a20b6e t1890
    days: [[8995, 11, 92], [8091, 20, 87], [7277, 27, 82], [6545, 33, 76], [5886, 38, 70]], total: 18888026 },
  { name: "six days after Royal Trouble", royal: true, start: [5886, 38, 70], lost: 19535032,
    // a1fdb92f8c2844ee8f8a8271eb6a9b68 t1551
    days: [[5293, 42, 65], [4759, 45, 60], [4279, 48, 55], [3847, 50, 49], [3458, 51, 43], [3108, 52, 37]], total: 19537810 },
];

for (const { name, royal, start, lost, days, total } of visits) {
  test(`Arrival pays ${name} in order and counts expenditure once`, async (t) => {
    const s = await scenario(t, { at: AWAY, quests: { [THRONE]: "complete", ...(royal ? { [ROYAL]: "complete" } : {}) },
      inventory: ["Ring of wealth (5)"] });
    const { player } = s, sender = player.getPacketSender();
    const [coffer, points, value] = start;
    Common.save(player, { ...Common.freshKingdom(Common.today() - days.length), coffer, points });
    PM.emitCustomEvent("miscellania:set-approval", { player, value });
    sender.sendConfig(LOST, lost);
    login(player);
    await s.ticks(2);
    assert.equal(Common.kingdomOf(player).coffer, coffer);
    const packets = capture(t, player);
    assert.equal(sender.getVarbit(APPROVAL), value);
    s.sdk.client.write.useItemSubOption(0, "Rub", "Miscellania");
    await s.ticks(7);
    assert.ok(Common.onIslands(player));
    const expected = days.flatMap(([c, p, a]) => [[COFFER, c], [POINTS, p], [APPROVAL, a]]);
    assert.deepEqual(packets(PAY), [...expected, [LOST, total]]);
    const saved = Common.kingdomOf(player);
    assert.deepEqual([saved.coffer, saved.points, Common.favour(player)], days.at(-1));
    PM.emitCustomEvent("miscellania:pay-days", { player });
    assert.deepEqual(packets(PAY), []);
  });
}

test("Login restores a saved allocation and choices without replacing deliberately idle jobs", async (t) => {
  const { player } = await scenario(t, { at: AWAY, quests: { [THRONE]: "complete", [ROYAL]: "complete" } });
  const saved = { ...Common.freshKingdom(Common.today()), coffer: 12345, points: 1234, cooked: true, flax: true, hardwoodType: 2,
    workers: { mine: 0, herbs: 0, wood: 0, fish: 0, hardwood: 9, farm: 1 } };
  Common.save(player, saved);
  login(player);
  const ids = Common.varbits(), sender = player.getPacketSender();
  for (const [job, id] of Object.entries(ids.workers)) assert.equal(sender.getVarbit(id), saved.workers[job], job);
  assert.deepEqual([ids.cooked, ids.herbsOrFlax, ids.hardwoodType, COFFER, POINTS].map(id => sender.getVarbit(id)),
    [1, 1, 2, 12345, 1234]);
  assert.deepEqual(Common.kingdomOf(player), saved);
  assert.equal(player.getInterfaceId(), -1);
});

test("A successful collection clears the displayed points without another payment", async (t) => {
  const { player } = await scenario(t, { at: ISLAND, quests: { [THRONE]: "complete" } });
  Common.save(player, { ...Common.freshKingdom(Common.today()), points: 762 });
  login(player);
  Interface.open(player);
  player.getPacketSender().sendInterfaceRemoval();
  const packets = capture(t, player);
  assert.equal(Ghrim.collect(player), true);
  assert.deepEqual(packets([POINTS, LOST]), [[POINTS, 0]]);
  assert.equal(Common.kingdomOf(player).points, 0);
  assert.equal(Ghrim.collect(player), false);
  assert.deepEqual(packets([POINTS, LOST]), []);
});

test("At the point cap only actual wages count, even across a second visit with empty coffers", async (t) => {
  const { player } = await scenario(t, { at: ISLAND, quests: { [THRONE]: "complete" } });
  const sender = player.getPacketSender();
  const saved = { ...Common.freshKingdom(Common.today() - 2), coffer: 4, points: 262143 };
  Common.save(player, saved);
  PM.emitCustomEvent("miscellania:set-approval", { player, value: 32 });
  sender.sendConfig(LOST, 13);
  const packets = capture(t, player);
  login(player);
  assert.deepEqual(packets([COFFER, POINTS, LOST]), [[COFFER, 4], [POINTS, 262143], [COFFER, 0], [LOST, 17]]);
  assert.equal(sender.getVarbit(APPROVAL), 32);
  assert.equal(sender.getVarbit(POINTS), 262143);
  Common.catchUp(player, Common.today() + 1);
  assert.deepEqual(packets([COFFER, POINTS, LOST]), []);
});
