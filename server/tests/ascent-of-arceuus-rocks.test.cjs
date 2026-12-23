// Run after `yarn build`: node --test tests/ascent-of-arceuus-rocks.test.cjs
//
// The Ascent of Arceuus: the rocks around the Dark Altar, the device and Lord Trobin awake, against six public
// rsprox.com recordings on normal worlds (docs/quests/the-ascent-of-arceuus/README.md). Real packets, every plugin,
// the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetItem } = require("../dist/net/protocol/ClientProtocol");

/** Each rock, and the tile c8df92f4cf4b4463ae64a527ce666da5 or f9557f420da644d390b337c3608a4ee9 inspects it from. */
const ROCKS = {
  northwest: { id: 34626, at: [1706, 3888], beside: [1706, 3887, 0], from: [1702, 3882, 0] },
  north: { id: 34626, at: [1713, 3892], beside: [1713, 3891, 0], from: [1713, 3887, 0] },
  south: { id: 34627, at: [1713, 3875], beside: [1714, 3877, 0], from: [1713, 3881, 0] },
  east: { id: 34627, at: [1722, 3881], beside: [1721, 3882, 0], from: [1718, 3885, 0] },
};
const NOTHING = "You inspect the rocks but find nothing of interest.";
const SMASHED = "You inspect the rocks and find a strange device hidden amongst them. You smash it.";
const THERE = "There. That's the device destroyed. The people of Arceuus should be safe now. I'd better go to the Tower of Magic and check.";
const STAGE_VARBIT = 7856, LOCATION_VARBIT = 7865, AWAKE_VARBIT = 12147;
const DEVICE = "quest.the_ascent_of_arceuus.device"; // one less than the varbit
const GLASS_BREAK = 2127;
const DARK_RELIC = 21027, ITEM_BOX_ITEM = (193 << 16) | 1;
const TOWER = [1578, 3820, 1];
const TROBIN_SPAWN = 8625; // the map's awake Lord Trobin, a varbit parent
const TASAKAAL = [1311, 10210, 0];
let core;

before(async () => {
  h.key = "the_ascent_of_arceuus";
  await h.setup([ROCKS.north.at, TOWER, TASAKAAL], { definitions: true });
  core = h.core;
  // The server's own turn: tasks, packets, steps and arrivals in their real order.
  h.tick = (f) => {
    f.tick++;
    const was = where(f).join();
    core.World.process();
    if (where(f).join() !== was) f.stepped = f.tick;
  };
});
after(h.teardown);

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
function actor(t, at, stage, attributes = {}) {
  const f = h.actor(t, { stage, at, done: ["client_of_kourend"], attributes });
  const session = f.player.getSession();
  session.setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  login(f);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
const click = (f, { id, at: [x, y] }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id) ?? 0;
const sounds = (f) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === GLASS_BREAK).map(({ tick }) => tick);
function untilBox(f) {
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  return h.shown(f)?.text;
}

// c8df92f4 ticks 1759-1760 and 1770-1771, 58d96786 ticks 2008-2009, 2023-2024 and 2030-2031, f9557f42 ticks 15962-15963,
// 15973-15974 and 15989-15990, 3191da84 ticks 5985-5986, 5994-5995, 6234-6235 and 6246-6247, 521d9861 ticks 1700-1701
// and 1711-1712.
test("a rock without the device: the box a tick after the last step, for both places the device can be", async (t) => {
  for (const [location, empty] of [[1, ["northwest", "north", "south"]], [2, ["northwest", "south", "east"]]]) {
    for (const name of empty) {
      const f = actor(t, ROCKS[name].from, 12, { [DEVICE]: location - 1 });
      await click(f, ROCKS[name]);
      assert.equal(untilBox(f), NOTHING, `${location} ${name}`);
      assert.deepEqual(where(f), ROCKS[name].beside);
      assert.equal(f.tick - f.stepped, 1);
      assert.equal(h.stage(f), 12);
      await h.continueLine(f);
      assert.equal(h.shown(f), null);
    }
  }
});

// Location 1: c8df92f4 tick 1782, ec0ac4a8 tick 4781, 58d96786 tick 2202, f9557f42 tick 16001, 521d9861 tick 1725. Location 2: 3191da84 tick 6262.
test("the rock with the device: the item box, glass_break, stage 13 and Lord Trobin on one tick, then the player's line", async (t) => {
  for (const [location, name] of [[1, "east"], [2, "north"]]) {
    const f = actor(t, ROCKS[name].from, 12, { [DEVICE]: location - 1 });
    assert.deepEqual([varbit(f, LOCATION_VARBIT), varbit(f, AWAKE_VARBIT)], [location, 0]);
    await click(f, ROCKS[name]);
    assert.equal(untilBox(f), SMASHED);
    const smashed = f.tick;
    assert.equal(smashed - f.stepped, 1);
    assert.deepEqual([h.stage(f), varbit(f, STAGE_VARBIT), varbit(f, AWAKE_VARBIT), varbit(f, LOCATION_VARBIT)], [13, 13, 1, location]);
    assert.deepEqual(sounds(f), [smashed]);
    const item = Buffer.from(encodeWidgetSetItem(ITEM_BOX_ITEM, DARK_RELIC, 400));
    assert.deepEqual(f.packets.filter(({ packet }) => packet.equals(item)).map(({ tick }) => tick), [smashed], "the relic at zoom 400");
    assert.deepEqual(f.messages.filter(({ text }) => text === SMASHED).map(({ tick }) => tick), [smashed], "once in the chat");
    await h.continueLine(f);
    assert.deepEqual([h.shown(f).who, h.shown(f).text], ["PLAYER", THERE]);
    await click(f, ROCKS[name]);
    h.ticks(f, 3);
    assert.deepEqual([h.stage(f), sounds(f)], [13, [smashed]], "not twice");
  }
});

test("two clicks in one tick smash it once, and a teleport or a walk away on the way smashes nothing", async (t) => {
  const f = actor(t, ROCKS.east.beside, 12, { [DEVICE]: 0 });
  await click(f, ROCKS.east);
  await click(f, ROCKS.east);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), sounds(f).length], [13, 1]);
  for (const leave of [
    (g) => g.connection.dispatch([{ type: "move", worldX: 1716, worldY: 3888, modifierFlags: 0 }]),
    (g) => core.TeleportHandler.teleport(g.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
    (g) => g.player.setHitpoints(0),
  ]) {
    const g = actor(t, ROCKS.east.from, 12, { [DEVICE]: 0 });
    await click(g, ROCKS.east);
    h.tick(g);
    leave(g);
    h.ticks(g, 8);
    assert.deepEqual([h.stage(g), sounds(g), h.shown(g)], [12, [], null]);
  }
});

test("a save from when any rock could have the device has it in one of the two", async (t) => {
  for (const [saved, location, name] of [[0, 1, "east"], [3, 1, "east"], [undefined, 1, "east"], [2, 1, "east"], [1, 2, "north"]]) {
    const f = actor(t, ROCKS[name].beside, 12, saved === undefined ? {} : { [DEVICE]: saved });
    assert.equal(varbit(f, LOCATION_VARBIT), location, `${saved}`);
    await click(f, ROCKS[name]);
    assert.equal(untilBox(f), SMASHED);
  }
});

test("the Tasakaal send the player to one of the two", async (t) => {
  const places = new Set();
  for (const roll of [0, 0.49, 0.5, 0.999]) {
    const f = actor(t, [1311, 10207, 0], 11);
    const kaal = h.spawn(f, core.NpcIdentifiers.KAAL_KET_JOR, TASAKAAL);
    const real = Math.random;
    const mock = t.mock.method(Math, "random", () => (String(new Error().stack).includes("AscentOfArceuus.Quest.js") ? roll : real()));
    await h.converse(f, () => h.talk(f, kaal));
    mock.mock.restore();
    assert.equal(h.stage(f), 12);
    places.add(varbit(f, LOCATION_VARBIT));
  }
  assert.deepEqual([...places].sort(), [1, 2]);
});

const owned = (f) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === f.player && npc.getDefinition().getName() === "Lord Trobin Arceuus").map((npc) => npc.getId());
// c8df92f4 ticks 1856-1927: the map's 8625, shown as 8505, at 1577,3820.
test("from the smash on the map's own Lord Trobin is awake, alone, and ends the quest", async (t) => {
  const f = actor(t, TOWER, 13);
  assert.equal(varbit(f, AWAKE_VARBIT), 1);
  assert.deepEqual(owned(f), [], "no second Lord Trobin");
  const trobin = h.spawn(f, TROBIN_SPAWN, [1577, 3820, 1]);
  await h.talk(f, trobin);
  assert.equal(h.shown(f)?.text, "Lord Arceuus?");
  await h.converse(f, async () => {});
  assert.equal(h.stage(f), 14);
  assert.equal(varbit(f, AWAKE_VARBIT), 1);
});

test("before it he is not there, a login brings him back, and a stage set elsewhere shows him on entering the tower", async (t) => {
  const asleep = actor(t, TOWER, 12, { [DEVICE]: 1 });
  assert.equal(varbit(asleep, AWAKE_VARBIT), 0);
  const trobin = h.spawn(asleep, TROBIN_SPAWN, [1577, 3820, 1]);
  await h.talk(asleep, trobin);
  assert.equal(h.shown(asleep), null);
  h.quest().setStage(asleep.player, 13);
  login(asleep);
  assert.equal(varbit(asleep, AWAKE_VARBIT), 1);
  const outside = actor(t, [1604, 3819, 0], 5);
  h.quest().setStage(outside.player, 14);
  assert.equal(varbit(outside, AWAKE_VARBIT), 0);
  outside.player.moveTo(new core.Location(1598, 3819, 0));
  h.ticks(outside, 3);
  assert.equal(varbit(outside, AWAKE_VARBIT), 1);
});
