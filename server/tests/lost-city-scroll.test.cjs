// Run after `yarn build`: node --test tests/lost-city-scroll.test.cjs
// Lost City's completion, against rsprox.com recordings (normal worlds): the landing in Zanaris and the completion a tick
// later (f4478f73 t1340-1341, dfada83c t16274-16275), and the scroll of the 1,500 XP rewards (577cff7c t2688, f5656a49
// t980, 4f8a1d72 t4294, f6804888 t1242). Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DOOR = { type: "object_option", id: 2406, x: 3202, y: 3169, clickType: 1 };
const OUTSIDE = [3201, 3169, 0];
const ZANARIS = "2452,4473,0";
const SCROLL = 153;
const MODEL = (SCROLL << 16) | 5;
const LINES = ["3 Quest Points", "Access to Zanaris", "1,500 Woodcutting XP", "1,500 Crafting XP", "", "", ""];
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([[3202, 3169], [2452, 4473]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** The real world tick: the shared harness looks for an arrival before it steps the player, which Player.process does not. */
h.tick = (f) => {
  f.tick++;
  core.World.process();
};

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
const done = (f) => f.messages.filter(({ text }) => /completed a quest/.test(text));

function actor(t, stage = 5) {
  const f = h.actor(t, { stage, at: OUTSIDE, done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.positions = [];
  f.jingles = [];
  const sender = f.player.getPacketSender();
  for (const [name, list] of [["sendInterfacePosition", f.positions], ["sendJingle", f.jingles]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { list.push({ tick: f.tick, args }); return original(...args); };
  }
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAMEN_STAFF, 1));
  h.ticks(f, 6); // a fresh login is busy for its first ticks
  f.xp = () => [core.Skill.WOODCUTTING, core.Skill.CRAFTING].map((skill) => f.player.getSkillManager().getExperience(skill));
  f.before = f.xp();
  return f;
}

async function land(f) {
  await f.connection.dispatch([DOOR]);
  for (let i = 0; i < 12 && at(f) !== ZANARIS; i++) h.tick(f);
  assert.equal(at(f), ZANARIS);
}

test("the quest completes a tick after the landing, with live's scroll", async (t) => {
  const f = actor(t);
  await land(f);
  assert.equal(h.stage(f), 5, "nothing yet on the landing's tick");
  assert.equal(done(f).length, 0);
  h.tick(f);
  assert.equal(h.stage(f), 6);
  const now = (name) => f.calls.filter((call) => call.tick === f.tick && call.name === name).map((call) => call.args);
  assert.ok(now("sendConfig").some(([id, value]) => id === 147 && value === 6));
  assert.ok(now("sendConfig").some(([id, value]) => id === 101 && value === 3));
  assert.deepEqual(done(f).map(({ tick }) => tick), [f.tick]);
  assert.deepEqual(f.jingles, [{ tick: f.tick, args: [153, 9955] }]);
  assert.deepEqual(f.xp().map((xp, i) => xp - f.before[i]), [1500, 1500]);
  assert.deepEqual(now("sendItemOnInterfaces"), [[MODEL, core.ItemIdentifiers.DRAMEN_STAFF, 400]]);
  assert.deepEqual(f.positions, [{ tick: f.tick, args: [MODEL, 78, 128] }]);
  const text = new Map(now("sendString").map(([value, uid]) => [uid, value]));
  assert.equal(text.get((SCROLL << 16) | 4), "You have completed Lost City!");
  assert.deepEqual(LINES.map((_, i) => text.get((SCROLL << 16) | (9 + i))), LINES);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  h.ticks(f, 5);
  assert.equal(done(f).length, 1);
});

test("clicks through the entry complete it once", async (t) => {
  const f = actor(t);
  await f.connection.dispatch([DOOR, DOOR]);
  for (let i = 0; i < 14; i++) {
    h.tick(f);
    await f.connection.dispatch([DOOR]);
  }
  assert.equal(done(f).length, 1);
  assert.deepEqual(f.xp().map((xp, i) => xp - f.before[i]), [1500, 1500]);
});

test("moved on or killed in that tick, the player still completes it; logged out, they keep the last stage", async (t) => {
  for (const leave of [(f) => f.player.moveTo(new core.Location(3222, 3218, 0)), (f) => f.player.appendDeath()]) {
    const f = actor(t);
    await land(f);
    leave(f);
    h.ticks(f, 2);
    assert.equal(h.stage(f), 6);
    assert.equal(done(f).length, 1);
  }
  const f = actor(t);
  await land(f);
  // As World removes one: the logout event, then the player is gone.
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 5);
  assert.deepEqual(f.xp(), f.before);
  f.player.setRegistered(true);
});

test("a player who already did the quest is only taken to Zanaris", async (t) => {
  const f = actor(t, 6);
  await land(f);
  h.ticks(f, 3);
  assert.equal(done(f).length, 0);
  assert.deepEqual(f.xp(), f.before);
});
