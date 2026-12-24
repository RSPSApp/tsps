// Run after `yarn build`: node --test tests/observatory-quest-spiders.test.cjs
// The Observatory dungeon's other chests: seven with a poison spider, one with antipoison, from the OSRS Wiki
// (docs/quests/observatory-quest/README.md says what each part comes from). No poison spider stands about in the dungeon:
// ten of the eleven places main had one come within eight tiles of the player in at least six of seven rsprox.com recordings
// on normal worlds, and none is there.
// Real packets, every plugin, the real cache, map and spawn data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

/** [chest x, y, a tile to stand on beside it] */
const SPIDER_CHESTS = [[2335, 9374], [2326, 9360], [2312, 9400], [2310, 9374], [2348, 9383], [2333, 9405], [2356, 9380]];
const CLOSED = 25391, OPEN = 25392, ANTI_CLOSED = 2191, ANTI_OPEN = 2194, ANTI_CHEST = [2359, 9376];
const SPIDER = 5373, LEVEL_64_SPIDER = 3023;
const BUSY = 12393;
const OPENS = 536, LID_OPENS = 6851, SEARCHES = 6840;
let core, I;

h.tick = function turn(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.player.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
  core.World.getAddNPCQueue().splice(0).forEach((npc) => core.World.getNpcs().add(npc));
};

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2335, 9374], [2359, 9376]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(h.teardown);
const spiders = () => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === SPIDER && npc.isRegistered());
afterEach(() => { for (const npc of spiders()) h.PM.removeNpc(npc); });

/** A walkable tile beside the chest from which it can be used: found by the walk itself. */
async function open(t, [x, y], closedId, items = []) {
  // An earlier test's open chest shuts by itself first.
  for (let i = 0; i < 310 && core.MapObjects.get(closedId, new core.Location(x, y, 0), null)?.getId() !== closedId; i++) core.TaskManager.process();
  for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) {
    const at = new core.Location(x + dx, y + dy, 0);
    if (core.RegionManager.blocked(at, null)) continue;
    const f = h.actor(t, { stage: 4, at: [x + dx, y + dy, 0], done: [], items });
    f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
    const sender = f.player.getPacketSender(), animate = sender.sendObjectAnimation.bind(sender);
    f.lids = [];
    sender.sendObjectAnimation = (object, animation) => { f.lids.push([object.getId(), animation.getId()]); return animate(object, animation); };
    h.ticks(f, 4);
    f.messages.length = f.animations.length = 0;
    await f.connection.dispatch([{ type: "object_option", id: closedId, x, y, clickType: 1 }]);
    h.ticks(f, 4);
    if (f.messages.some(({ text }) => text === "You open the chest.")) return f;
  }
  return assert.fail(`no way to open ${x},${y}`);
}
const search = (f, [x, y], openId) => f.connection.dispatch([{ type: "object_option", id: openId, x, y, clickType: 1 }]);
const said = (f) => f.messages.map(({ text }) => text);

test("no poison spider is placed in the dungeon, and a Wiki sync does not add one back", () => {
  const read = (name) => JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions", name), "utf8"));
  const inside = (spawn) => spawn.x >= 2304 && spawn.x <= 2367 && spawn.y >= 9344 && spawn.y <= 9407;
  const placed = read("npc-spawns.json").filter(inside);
  assert.ok(placed.length > 30, "the goblins and rats are");
  assert.deepEqual(placed.filter(({ id }) => id === SPIDER || id === LEVEL_64_SPIDER), []);
  assert.ok(read("npc-spawn-sync.json").boxes.some(({ box, skip }) => skip && box === "2304,9344,2367,9407,0"));
});

test("each of the seven chests opens like the key chests and lets out one level 31 spider, which attacks and poisons", async (t) => {
  for (const chest of SPIDER_CHESTS) {
    const f = await open(t, chest, CLOSED);
    assert.deepEqual([f.animations.map(({ id }) => id), f.lids], [[OPENS], [[CLOSED, LID_OPENS]]]);
    assert.equal(spiders().length, 0, "nothing on opening");
    f.messages.length = f.animations.length = 0;
    await search(f, chest, OPEN);
    h.tick(f);
    assert.deepEqual([f.animations.map(({ id }) => id), said(f), spiders().length], [[SEARCHES], [], 0]);
    h.ticks(f, 2);
    assert.equal(said(f)[0], "This chest contains a poisonous spider.");
    assert.equal(spiders().length, 1);
    const [spider] = spiders();
    assert.equal(spider.getDefinition().getCombatLevel(), 31);
    assert.equal(spider.getCombat().getTarget(), f.player);
    assert.equal(f.player.isPoisoned(), true);
    assert.ok(!core.RegionManager.blocked(spider.getLocation(), null), "on a tile it can walk on");
    f.player.setHitpoints(99);
    await search(f, chest, OPEN);
    h.ticks(f, 4);
    assert.equal(spiders().length, 1, "no second one while it is about");
    h.PM.removeNpc(spider);
    f.player.moveTo(new core.Location(3222, 3218, 0));
    h.tick(f);
  }
});

test("a spider nobody kills is gone after 500 ticks, and the chest has another", async (t) => {
  const chest = SPIDER_CHESTS[0];
  const f = await open(t, chest, CLOSED);
  await search(f, chest, OPEN);
  h.ticks(f, 3);
  assert.equal(spiders().length, 1);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 502);
  assert.equal(spiders().length, 0);
  const again = await open(t, chest, CLOSED);
  await search(again, chest, OPEN);
  h.ticks(again, 3);
  assert.equal(spiders().length, 1);
});

test("the antipoison chest gives a dose every time, and none to a full inventory", async (t) => {
  const f = await open(t, ANTI_CHEST, ANTI_CLOSED);
  for (const count of [1, 2]) {
    f.messages.length = 0;
    await search(f, ANTI_CHEST, ANTI_OPEN);
    h.ticks(f, 4);
    assert.deepEqual([said(f), f.player.getInventory().getAmount(I.ANTIPOISON_1_)], [["This chest contains some antipoison."], count]);
  }
  while (!f.player.getInventory().isFull()) f.player.getInventory().adds(I.LOGS, 1);
  f.messages.length = 0;
  await search(f, ANTI_CHEST, ANTI_OPEN);
  h.ticks(f, 4);
  assert.deepEqual([said(f), f.player.getInventory().getAmount(I.ANTIPOISON_1_)],
    [["This chest contains some antipoison.", "But you don't have space to carry it."], 2]);
});

test("a search walked or teleported away from finds nothing", async (t) => {
  const chest = SPIDER_CHESTS[0];
  const f = await open(t, chest, CLOSED);
  f.messages.length = 0;
  await search(f, chest, OPEN);
  h.tick(f);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 4);
  assert.ok(!said(f).some((text) => text.startsWith("This chest")));
  assert.deepEqual([spiders().length, f.player.isPoisoned()], [0, false]);
});

const varbit = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).map(({ tick, args }) => ({ tick, value: args[1] }));
const looks = (f) => f.animations.filter(({ id }) => id === SEARCHES).map(({ tick }) => tick);

test("walked up to, both kinds are searched like a key chest: the look two ticks after the last step, busy, the result", async (t) => {
  for (const [chest, closed, opened, words] of [[ANTI_CHEST, ANTI_CLOSED, ANTI_OPEN, "This chest contains some antipoison."],
    [SPIDER_CHESTS[0], CLOSED, OPEN, "This chest contains a poisonous spider."]]) {
    const f = await open(t, chest, closed);
    const at = () => [f.player.getLocation().getX(), f.player.getLocation().getY()].join(), beside = at();
    // A few steps off along any way that is open, then back by the click itself.
    for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
      if (at() !== beside) break;
      await f.connection.dispatch([{ type: "move", worldX: f.player.getLocation().getX() + dx, worldY: f.player.getLocation().getY() + dy, modifierFlags: 0, run: false }]);
      h.ticks(f, 5);
    }
    assert.notEqual(at(), beside);
    f.messages.length = f.animations.length = f.calls.length = 0;
    await search(f, chest, opened);
    let last = at(), stepped = 0;
    for (let i = 0; i < 20 && !looks(f).length; i++) { h.tick(f); if (at() !== last) { last = at(); stepped = f.tick; } }
    h.ticks(f, 3);
    const [look] = looks(f);
    assert.equal(look, stepped + 2, "the arrive delay");
    assert.deepEqual(varbit(f, BUSY), [{ tick: look + 1, value: 1 }, { tick: look + 2, value: 0 }]);
    assert.deepEqual(f.messages.filter(({ text }) => text === words).map(({ tick }) => tick), [look + 2]);
    for (const npc of spiders()) h.PM.removeNpc(npc);
  }
});

test("Search clicked on every tick: one dose for each finished search, not one for each click", async (t) => {
  const f = await open(t, ANTI_CHEST, ANTI_CLOSED);
  f.messages.length = f.animations.length = 0;
  for (let i = 0; i < 5; i++) { await search(f, ANTI_CHEST, ANTI_OPEN); await search(f, ANTI_CHEST, ANTI_OPEN); h.tick(f); }
  h.ticks(f, 4);
  const started = looks(f);
  assert.ok(started.length < 5 && started.every((tick, i) => !i || tick >= started[i - 1] + 2), String(started));
  assert.deepEqual(f.messages.map(({ tick }) => tick), started.map((tick) => tick + 2));
  assert.equal(f.player.getInventory().getAmount(I.ANTIPOISON_1_), started.length);
});

test("clicked twice while one search runs, the antipoison chest gives one dose", async (t) => {
  const f = await open(t, ANTI_CHEST, ANTI_CLOSED);
  await search(f, ANTI_CHEST, ANTI_OPEN);
  h.tick(f);
  await search(f, ANTI_CHEST, ANTI_OPEN);
  h.ticks(f, 5);
  assert.equal(f.player.getInventory().getAmount(I.ANTIPOISON_1_), 1);
});
