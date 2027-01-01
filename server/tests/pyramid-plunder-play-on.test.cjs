// Run after `yarn build`: node --test tests/pyramid-plunder-play-on.test.cjs
// What a player may do in the middle of a search, a disarm or a push without losing it: open a window, take a step once
// the lid is off, be hit, cast a teleport. Real client bytes, windows, NPCs and World.process, with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { Server } = require("../dist/Server");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const ENTRY = [1927, 4477, 0];
const PANEL = [3289, 2801, 0];
const BESIDE_LID = [1927, 4466, 0];
const BEFORE_TRAP = [1927, 4474, 0];
const SPEARTRAP = 21280;
const URN = { id: 26606, x: 1929, y: 4465 }; // ntk_urn_type2_multi_7, by the sarcophagus
const IF_BUTTON1 = 23, IF_BUTTON2 = 25, IF_CLOSE = 55;
let C;

before(async () => {
  await h.setup([PANEL, [1934, 4420, 3], ENTRY], { definitions: true });
  C = require("../plugins/minigames/PyramidPlunder.plugin")._test.Common;
  C.getApi().onCustomEvent("thieving:roll", (roll) => { roll.success = true; });
});
after(h.teardown);

const hi = (v) => (v >> 8) & 255, lo = (v) => v & 255, add = (v) => (v + 128) & 255;
const send = (f, bytes) => f.connection.dispatch(decodeClientPackets(Buffer.from(bytes)));
const button = (op, uid) => [op, hi(uid >>> 16), lo(uid >>> 16), hi(uid), lo(uid), 255, 255, 255, 255];
const walk = (x, y) => [16, hi(y), add(y), 0, hi(x), add(x), 128, 0];
const click = (id, x, y) => [96, add(x), hi(x), lo(y), hi(y), 0, hi(id), add(id)];
const go = (ticks) => { for (let i = 0; i < ticks; i++) h.core.World.process(); };

const WINDOWS = {
  "equipment stats": () => button(IF_BUTTON1, (387 << 16) | 1),
  "items kept on death": () => button(IF_BUTTON1, (387 << 16) | 5),
  "All Settings": () => button(IF_BUTTON1, (116 << 16) | 32),
  "XP drops setup": () => button(IF_BUTTON2, h.core.CacheDefinitions.getComponentId("orbs:xp_drops")),
};

function enter(t, at, { outside = false } = {}) {
  t.mock.method(Math, "random", () => 0.5); // opens the first lid, wakes no mummy, finds no sceptre
  const f = h.actor(t, { at: outside ? at : ENTRY });
  const { player } = f, { Skill, Location } = h.core, skills = player.getSkillManager();
  player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => f.connection.hasTurnInput());
  for (const skill of [Skill.THIEVING, Skill.STRENGTH, Skill.HITPOINTS]) skills.setMaxLevels(skill, 99).setCurrentLevel(skill, 99, false);
  player.setHitpoints(99);
  const gain = t.mock.method(skills, "addExperiences");
  C.state.entrance = 0;
  C.state.entranceChangesAt = h.core.World.getProcessCycle() + 1000;
  if (!outside) {
    C.startRun(player);
    t.after(() => C.endRun(player));
    player.moveTo(new Location(...at));
  }
  go(3);
  const artefacts = new Set(Object.values(C.ids().item.artefacts));
  const v = C.ids().varbit;
  return Object.assign(f, {
    varbit: (key) => player.getPacketSender().getVarbit(v[key]),
    loot: () => player.getInventory().getValidItems().filter((item) => artefacts.has(item.getId())).length,
    xp: (skill) => gain.mock.calls.filter((call) => call.arguments[0] === skill).map((call) => call.arguments[1]),
    at: () => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; },
  });
}

const openLid = (f) => send(f, click(C.ids().sarcophagus, 1927, 4464));
const pass = (f) => send(f, click(SPEARTRAP, 1926, 4473));

function opened(f) {
  assert.deepEqual(f.xp(h.core.Skill.STRENGTH), [20]);
  assert.equal(f.loot(), 1, "the artefact the XP was paid for");
  assert.equal(f.varbit("sarcophagus"), 1);
  assert.equal(f.varbit("sarcophagusPush"), 0);
}

function crossed(f) {
  assert.deepEqual(f.at(), [1927, 4471, 0]);
  assert.deepEqual(f.xp(h.core.Skill.THIEVING), [10]);
  assert.equal(f.varbit("trap"), 0);
}

for (const [name, open] of Object.entries(WINDOWS)) {
  for (const tick of [1, 4]) {
    test(`${name} opened ${tick} ticks into a sarcophagus: it opens once and gives its artefact`, async (t) => {
      const f = enter(t, BESIDE_LID);
      await openLid(f);
      go(tick);
      await send(f, open());
      go(1);
      assert.ok(f.player.getInterfaceId() > 0, "the window is open");
      go(10);
      opened(f);
      await send(f, [IF_CLOSE]);
      go(1);
      assert.equal(f.varbit("busy"), 0);
    });
  }

  test(`${name} opened during a disarm: the player crosses`, async (t) => {
    const f = enter(t, BEFORE_TRAP);
    await pass(f);
    go(2);
    await send(f, open());
    go(8);
    crossed(f);
  });

  test(`${name} opened during a panel search: the door opens`, async (t) => {
    const f = enter(t, PANEL, { outside: true });
    await send(f, click(C.ids().outerPanels[0], 3288, 2799));
    go(2);
    await send(f, open());
    go(4);
    const { x, y, z } = C.DATA.mummyLobby;
    assert.deepEqual(f.at(), [x, y, z]);
    assert.deepEqual(f.xp(h.core.Skill.THIEVING), [20]);
  });
}

test("a step away once the lid is off: the artefact still comes", async (t) => {
  const f = enter(t, BESIDE_LID);
  await openLid(f);
  go(4);
  assert.equal(f.varbit("sarcophagus"), 2);
  await send(f, walk(1928, 4466));
  go(8);
  assert.deepEqual(f.at(), [1928, 4466, 0]);
  opened(f);
});

test("a teleport cast once the lid is off: the artefact comes before the player goes", async (t) => {
  const { TeleportHandler, TeleportType, Location } = h.core;
  const f = enter(t, BESIDE_LID);
  await openLid(f);
  go(6);
  TeleportHandler.teleport(f.player, new Location(3222, 3218, 0), TeleportType.ANCIENT, false);
  go(10);
  assert.deepEqual(f.xp(h.core.Skill.STRENGTH), [20]);
  assert.equal(f.loot(), 1);
  assert.deepEqual(f.at(), [3222, 3218, 0]);
  assert.equal(C.sessionOf(f.player), null);
});

test("scarabs biting all the while do not stop a disarm", async (t) => {
  for (let wait = 1; wait <= 4; wait++) {
    const f = enter(t, BEFORE_TRAP);
    const swarm = C.getApi().spawnNpc({ id: C.ids().npc.scarabs, x: 1927, y: 4474, z: 0, owner: f.player, ownerOnly: true, wanderRadius: 0 });
    C.sessionOf(f.player).hostiles.push(swarm);
    swarm.getCombat().attack(f.player);
    go(wait);
    await pass(f);
    go(10);
    assert.ok(f.player.getHitpoints() < 99, "bitten");
    crossed(f);
    C.endRun(f.player);
  }
});

test("Open clicked while an urn is being searched pushes the lid as well", async (t) => {
  const f = enter(t, [1929, 4466, 0]);
  await send(f, click(URN.id, URN.x, URN.y));
  go(2);
  await openLid(f);
  go(20);
  assert.deepEqual(f.xp(h.core.Skill.THIEVING), [60]);
  assert.deepEqual(f.xp(h.core.Skill.STRENGTH), [20]);
  assert.equal(f.loot(), 2);
});

test("a server stop called off leaves the run and its push going", async (t) => {
  const f = enter(t, BESIDE_LID);
  t.mock.method(console, "error", () => {});
  const exit = t.mock.method(process, "exit", () => {});
  await openLid(f);
  go(1);
  let cancelled = 0;
  await Server.gracefulShutdown("test", "exit", { afterPersist() { throw new Error("called off"); }, onCancelled: () => cancelled++ });
  assert.equal(cancelled, 1);
  assert.equal(exit.mock.callCount(), 0);
  go(10);
  assert.equal(C.sessionOf(f.player)?.room, 1);
  assert.deepEqual(f.at(), BESIDE_LID);
  opened(f);
});

// Each from the last backpack slot (IF_BUTTON2 on 149:0). On main these hold the player for a few ticks and end nothing.
const HOLDS = {
  "a bullroarer swung": [716, "1900950000001b02cc"],
  "a dossier read": [9589, "1900950000001b2575"],
  "a Zadimus corpse buried": [610, "1900950000001b0262"],
};
async function holdWith(f, [id, hex]) {
  const queue = f.player.getMovementQueue(), before = queue.getBlockMovementGeneration();
  f.player.getInventory().setItem(27, new h.core.Item(id, 1));
  await send(f, Buffer.from(hex, "hex"));
  f.connection.processTurnPackets();
  assert.notEqual(queue.getBlockMovementGeneration(), before, "the item holds the player");
}

for (const [item, use] of Object.entries(HOLDS)) {
  for (let tick = 1; tick <= 6; tick++) {
    test(`${item} ${tick} ticks into a disarm: the trap goes down and pays, and the player gets across`, async (t) => {
      const f = enter(t, BEFORE_TRAP);
      await pass(f);
      go(tick);
      await holdWith(f, use);
      go(14);
      assert.deepEqual(f.xp(h.core.Skill.THIEVING), [10]);
      assert.equal(f.varbit("trap"), 0);
      assert.equal(f.varbit("busy"), 0);
      // An item's own steps can drop the walk. The player is then still on this side, and Pass crosses.
      if (f.at()[1] !== 4471) {
        assert.deepEqual(f.at(), BEFORE_TRAP);
        await pass(f);
        go(6);
      }
      crossed(f);
    });
  }

  for (const tick of [1, 2]) test(`${item} ${tick} ticks into a push: the lid opens once and gives its artefact`, async (t) => {
    const f = enter(t, BESIDE_LID);
    await openLid(f);
    go(tick);
    await holdWith(f, use);
    go(14);
    opened(f);
  });

  for (const tick of [1, 2]) test(`${item} ${tick} ticks into a panel search: the door opens`, async (t) => {
    const f = enter(t, PANEL, { outside: true });
    await send(f, click(C.ids().outerPanels[0], 3288, 2799));
    go(tick);
    await holdWith(f, use);
    go(6);
    const { x, y, z } = C.DATA.mummyLobby;
    assert.deepEqual(f.at(), [x, y, z]);
    assert.deepEqual(f.xp(h.core.Skill.THIEVING), [20]);
  });
}
