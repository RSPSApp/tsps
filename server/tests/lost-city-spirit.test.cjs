// Run after `yarn build`: node --test tests/lost-city-spirit.test.cjs
// Lost City: the Dramen tree's spirit comes for the player who called it, against rsprox.com recordings (normal worlds).
// 577cff7c: out t2505 behind the tree, 2859,9736 t2506, 2859,9735 t2507, first blow t2508 on a player who stands still.
// f6804888: out t1034, the same steps and on to 2859,9733 t1038, where it stays while the player casts from 2859,9731.
// Real packets, real plugins, cache and map, real world ticks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TREE = { type: "object_option", id: 1292, x: 2860, y: 9734, clickType: 1 };
const SPIRIT = 1163;
const BLOW = 5532;
const SAFESPOT = { type: "move", worldX: 2859, worldY: 9731, modifierFlags: 0, run: true };
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([[2860, 9734]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** The real world tick: the shared harness looks for an arrival before it steps the player, which Player.process does not. */
h.tick = (f) => {
  f.tick++;
  core.World.process();
  const at = f.spirit && place(f.spirit);
  if (at && at !== f.path.at(-1)?.at) f.path.push({ tick: f.tick, at });
};
const place = (entity) => `${entity.getLocation().getX()},${entity.getLocation().getY()}`;
const spirits = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === SPIRIT && npc.isRegistered() && npc.getOwner() === f.player);

async function callSpirit(t, tile) {
  const f = h.actor(t, { stage: 2, at: [...tile, 0], done: [], items: [core.ItemIdentifiers.BRONZE_AXE] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.path = [];
  f.blows = [];
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [[core.Skill.WOODCUTTING, 40], [core.Skill.HITPOINTS, 99]]) {
    skills.setMaxLevels(skill, level);
    skills.setCurrentLevel(skill, level, false);
  }
  h.ticks(f, 4); // a fresh login is busy for its first ticks
  await f.connection.dispatch([TREE]);
  for (let i = 0; i < 10 && !spirits(f).length; i++) h.tick(f);
  [f.spirit] = spirits(f);
  assert.ok(f.spirit, "the spirit is out");
  f.out = f.tick;
  f.path.push({ tick: f.tick, at: place(f.spirit) });
  const animate = f.spirit.performAnimation.bind(f.spirit);
  f.spirit.performAnimation = (animation) => {
    if (animation.getId() === BLOW) f.blows.push(f.tick);
    return animate(animation);
  };
  return f;
}
const steps = (f) => f.path.map(({ tick, at }) => [tick - f.out, at]);

test("it comes for a player west of the tree at once and strikes on the third tick", async (t) => {
  const f = await callSpirit(t, [2859, 9734]);
  h.ticks(f, 3);
  assert.deepEqual(steps(f), [[0, "2860,9737"], [1, "2859,9736"], [2, "2859,9735"]]);
  assert.deepEqual(f.blows.map((tick) => tick - f.out), [3]);
});

test("a player it appears beside has the same three ticks", async (t) => {
  // 4f8a1d72: the player on 2860,9736, out t4083, blow t4086.
  const f = await callSpirit(t, [2860, 9736]);
  h.ticks(f, 3);
  assert.deepEqual(steps(f), [[0, "2860,9737"]]);
  assert.deepEqual(f.blows.map((tick) => tick - f.out), [3]);
});

test("with the player south of the tree it stops behind it until they move out to the side", async (t) => {
  // f4478f73: the player on 2860,9733, out t816, the click on the safespot in t818, round the tree t820-823.
  const live = await callSpirit(t, [2860, 9733]);
  h.tick(live);
  await live.connection.dispatch([SAFESPOT]);
  h.ticks(live, 12);
  const round = ["2859,9736", "2859,9735", "2859,9734", "2859,9733"];
  assert.deepEqual(steps(live), [[0, "2860,9737"], [1, "2860,9736"], ...round.map((at, i) => [4 + i, at])]);
  assert.deepEqual(live.blows, []);
  // Ours beyond those ticks: a player who stays there is not reached.
  const still = await callSpirit(t, [2860, 9733]);
  h.ticks(still, 12);
  assert.deepEqual(steps(still), [[0, "2860,9737"], [1, "2860,9736"]]);
  assert.deepEqual(still.blows, []);
  assert.equal(still.spirit.getCombat().getTarget(), still.player);
});

test("it follows to the safespot's edge and stands there", async (t) => {
  const f = await callSpirit(t, [2860, 9733]);
  await f.connection.dispatch([SAFESPOT]);
  h.ticks(f, 20);
  assert.equal(place(f.player), "2859,9731");
  assert.equal(place(f.spirit), "2859,9733");
  assert.equal(f.spirit.getCombat().getTarget(), f.player);
});

test("a second click repeats its warning and calls no second spirit", async (t) => {
  const f = await callSpirit(t, [2859, 9734]);
  const said = [];
  const shout = f.spirit.forceChat.bind(f.spirit);
  f.spirit.forceChat = (text) => { said.push(text); return shout(text); };
  h.ticks(f, 3);
  await f.connection.dispatch([TREE]);
  h.ticks(f, 5);
  assert.deepEqual(f.blows.map((tick) => tick - f.out), [3, 7], "nor does it put off the next blow");
  assert.equal(spirits(f).length, 1);
  assert.deepEqual(said, ["You must defeat me before touching the tree!"]);
  assert.equal(f.spirit.getCombat().getTarget(), f.player);
});

test("a player who leaves is let go; a logout takes the spirit along", async (t) => {
  for (const leave of [
    (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
    (f) => f.player.appendDeath(),
  ]) {
    const f = await callSpirit(t, [2859, 9734]);
    leave(f);
    h.ticks(f, 20);
    assert.notEqual(f.spirit.getCombat().getTarget(), f.player);
    assert.ok(f.spirit.getLocation().getY() > 9000, "it stays in its cave");
    assert.equal(h.stage(f), 2);
  }
  const f = await callSpirit(t, [2859, 9734]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.spirit.isRegistered(), false);
});
