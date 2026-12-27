// Run after `yarn build`: node --test tests/regicide-isafdar.test.cjs
// Regicide in Isafdar (regicide/Isafdar.Regicide.js) against the user's capture "Regicide" (rev 243.1): Idris and the
// scouts, the trip wire's arrow traps and the footprints. Real packets, real plugins, cache and map.
// (Replaces regicide-isafdar-progression and regicide-trip-wire-arrow-trap, written for the older plugin.)
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BITS = "quest.regicide.varp329";
const AT = { exit: [2311, 3216, 0], wire: [2220, 3152, 0], footprints: [2240, 3149, 0] };
let core;

before(async () => {
  h.key = "regicide";
  await h.setup([...Object.values(AT).map(([x, y]) => [x, y]), [2285, 3188], [2294, 3243]]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, where, { stage = 2, bits = 0, agility = 60 } = {}) {
  const f = h.actor(t, { stage, at: AT[where], done: ["underground_pass"], attributes: { [BITS]: bits } });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.AGILITY, agility);
  skills.setCurrentLevel(core.Skill.AGILITY, agility, false);
  // The capture's account has 40 Hitpoints (t1822).
  skills.setMaxLevels(core.Skill.HITPOINTS, 40);
  skills.setCurrentLevel(core.Skill.HITPOINTS, 40, false);
  return f;
}
const near = (f, id) => Array.from(core.World.getNpcs()).filter((npc) => npc && npc.getId() === id
  && Math.abs(npc.getLocation().getX() - f.player.getLocation().getX()) < 15);
const texts = (f) => f.messages.map((m) => m.text).filter((text) => !/new music track/.test(text));
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const bits = (f) => Number(f.player.getAttribute(BITS)) | 0;

test("Idris stops the player out of the cave, the rebels shoot him and brief the player (t1087-t1112)", async (t) => {
  const f = actor(t, "exit", { bits: 1 << 1 });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Halt human! What are you doing here?");
  assert.equal(near(f, 3414).length, 1, "Idris, owner-spawned");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Wait! What was that? What the...");
  await h.continueLine(f);
  assert.equal(near(f, 3415).length + near(f, 3416).length, 2, "t1095: Essyllt and Morvran appear as Idris is continued");
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.equal(near(f, 3414).length, 0, "t1099: Idris is gone");
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name of /);
  assert.equal(h.shown(f)?.npcId, 3416);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 3, "t1112: once Essyllt's last line is continued");
  h.tick(f);
  const essyllt = near(f, 3415)[0];
  assert.ok(essyllt, "the scouts are still there");
  const from = f.messages.length;
  await f.connection.dispatch([{ type: "npc_option", index: essyllt.getIndex(), clickType: 1 }]);
  // The harness ticks the player only; the scouts walk off as they do in game.
  for (let i = 0; i < 3; i++) { h.tick(f); for (const npc of [...near(f, 3415), ...near(f, 3416)]) npc.process(); }
  assert.deepEqual(f.messages.slice(from).map((m) => m.text), ["Nothing interesting happens."], "t1116");
});

test("a chat closed mid-ambush: Talk-to on a scout resumes the scene, never another quest's page", async (t) => {
  const f = actor(t, "exit", { bits: 1 << 1 });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  await h.continueLine(f);
  await h.continueLine(f);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name of /);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  const essyllt = near(f, 3415)[0];
  await f.connection.dispatch([{ type: "npc_option", index: essyllt.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name of /, "the scouts' part again");
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 3);
  const [x, y] = tile(f);
  assert.ok(x >= 2296 && x <= 2326 && y >= 3200 && y <= 3232, `still by the cave, not Eluned's Lletya teleport: ${x},${y}`);
});

// Audit of #7551: the ambush's delayed lines checked the stage only, so a teleport or death in the wait opened them
// at the respawn or in Varrock. Either drops the scene; coming back to the exit starts it again.
const LEAVE = {
  teleport: (f) => f.player.moveTo(new core.Location(3213, 3424, 0)),
  death: (f) => f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false),
};
const elvesOf = (f) => Array.from(core.World.getNpcs()).filter((npc) => npc && [3414, 3415, 3416].includes(npc.getId())
  && npc.getOwner?.() === f.player);
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`Idris's challenge never opens after a ${how} in the two ticks before it`, async (t) => {
    const f = actor(t, "exit", { bits: 1 << 1 });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    for (let i = 0; i < 12 && elvesOf(f).length === 0; i++) h.tick(f);
    assert.equal(elvesOf(f).length, 1, "Idris has appeared");
    assert.equal(h.shown(f), null, "and has not spoken yet");
    leave(f);
    h.ticks(f, 6);
    assert.equal(h.shown(f), null, "no chat away from the scene");
    assert.equal(elvesOf(f).length, 0, "the scene is dropped");
    assert.equal(h.stage(f), 2);
  });

  test(`the scouts' part never opens after a ${how} while Idris goes down`, async (t) => {
    const f = actor(t, "exit", { bits: 1 << 1 });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
    await h.continueLine(f);
    await h.continueLine(f);
    assert.equal(h.shown(f), null, "the scouts are shooting");
    leave(f);
    h.ticks(f, 10);
    assert.equal(h.shown(f), null, "no chat away from the scene");
    assert.equal(elvesOf(f).length, 0, "the scene is dropped");
    assert.equal(h.stage(f), 2);
  });
}

test("back at the exit after a teleport out of the ambush, Idris comes again", async (t) => {
  const f = actor(t, "exit", { bits: 1 << 1 });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 12 && elvesOf(f).length === 0; i++) h.tick(f);
  LEAVE.teleport(f);
  h.ticks(f, 6);
  f.player.moveTo(new core.Location(...AT.exit));
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Halt human! What are you doing here?");
});

async function stepOver(t, roll) {
  const f = actor(t, "wire", { stage: 8 });
  t.mock.method(Math, "random", () => roll);
  await h.dispatch(f, { type: "object_option", id: 3921, x: 2220, y: 3153, clickType: 1 });
  const ticks = [];
  for (let i = 0; i < 12; i++) {
    h.tick(f);
    f.player.getCombat().getHitQueue().process(core.World.processCycle);
    ticks.push({ tick: f.tick, at: tile(f).join(","), hp: f.player.getHitpoints() });
  }
  t.mock.restoreAll();
  return { f, ticks };
}

test("a snagged trip wire: stepped over, the four arrow traps, poison, two 5s four ticks on (t1815-t1822)", async (t) => {
  const passed = [];
  h.PM.createApi("regicide wire test").onCustomEvent("regicide:trap-passed", ({ trap }) => passed.push(trap));
  const { f, ticks } = await stepOver(t, 0.999);
  const snag = f.messages.find((m) => m.text === "You snag the trip wire as you step over it.");
  assert.ok(snag, texts(f).join(" | "));
  assert.equal(tile(f).join(","), "2220,3155", "t1819: one tile on past the wire");
  assert.equal((bits(f) >>> 6) & 7, 1, "regicide_bow_count");
  assert.ok(f.player.isPoisoned?.() ?? true);
  const hp = f.player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  const hit = ticks.find((entry) => entry.hp < hp);
  assert.ok(hit, "hit");
  assert.equal(hit.hp, hp - 10);
  assert.equal(hit.tick - snag.tick, 4, "t1818 -> t1822");
  assert.deepEqual(passed, []);
});

// The wire at 2251,3168 lies east-west, with a post on each side: rsprox 230/2972 t20157-20162 clicked the north one.
test("a post is stepped over by its wire, and all four arrow traps fire (230/2972 t20157-20162)", async (t) => {
  for (const [post, from, path] of [
    [[2251, 3169], [2250, 3168], ["2251,3168", "2252,3168", "2253,3168"]],
    [[2251, 3167], [2250, 3168], ["2251,3168", "2252,3168", "2253,3168"]],
    [[2251, 3169], [2253, 3168], ["2252,3168", "2251,3168", "2250,3168"]],
  ]) {
    const f = h.actor(t, { stage: 8, at: [...from, 0], done: ["underground_pass"], attributes: { [BITS]: 0 } });
    t.mock.method(Math, "random", () => 0.999);
    const fired = [];
    const sender = f.player.getPacketSender();
    const send = sender.sendObjectAnimation.bind(sender);
    t.mock.method(sender, "sendObjectAnimation", (object, animation) => {
      fired.push(`${object.getLocation().getX()},${object.getLocation().getY()}`);
      return send(object, animation);
    });
    await h.dispatch(f, { type: "object_option", id: 3920, x: post[0], y: post[1], clickType: 1 });
    const walked = [];
    for (let i = 0; i < 10; i++) {
      h.tick(f);
      const now = tile(f).join(",");
      if (now !== from.join(",") && walked.at(-1) !== now) walked.push(now);
    }
    t.mock.restoreAll();
    assert.deepEqual(walked, path, `post ${post} from ${from}`);
    assert.deepEqual(fired.sort(), ["2250,3167", "2250,3169", "2253,3167", "2253,3169"], `post ${post} from ${from}`);
  }
});

// A post clicked from beside it, off the wire's line, walks round (clipping on) to the wire's end on the player's side first.
test("a post clicked from off the wire's line never has the step go through the post", async (t) => {
  const { RegionManager, Location } = core;
  for (const [post, from, path] of [
    [[2216, 3154], [2217, 3155], ["2216,3156", "2215,3156", "2215,3155", "2215,3154", "2215,3153"]],
    [[2216, 3154], [2217, 3156], ["2215,3156", "2215,3155", "2215,3154", "2215,3153"]],
    [[2251, 3167], [2253, 3167], ["2253,3168", "2252,3168", "2251,3168", "2250,3168"]],
    [[2285, 3189], [2284, 3190], ["2284,3188", "2285,3188", "2286,3188", "2287,3188"]],
  ]) {
    const f = h.actor(t, { stage: 8, at: [...from, 0], done: ["underground_pass"], attributes: { [BITS]: 0 } });
    t.mock.method(Math, "random", () => 0.999);
    const walked = [];
    const tick = h.tick;
    h.tick = (g) => { tick(g); const now = tile(g).join(","); if (walked.at(-1) !== now) walked.push(now); };
    try {
      await h.dispatch(f, { type: "object_option", id: 3920, x: post[0], y: post[1], clickType: 1 });
      for (let i = 0; i < 14; i++) h.tick(f);
    } finally { h.tick = tick; t.mock.restoreAll(); }
    const trail = walked.filter((now) => now !== from.join(","));
    assert.deepEqual(trail.filter((now) => RegionManager.blocked(new Location(...now.split(",").map(Number), 0), null)), [], `post ${post} from ${from}: ${walked}`);
    assert.deepEqual(trail, path, `post ${post} from ${from}`);
  }
});

// From a dead-end alcove only one end of the wire can be walked to; the post click crosses as the wire click does.
test("a post clicked from an alcove that reaches only one end of the wire crosses like the wire click", async (t) => {
  for (const [post, wire, from, end] of [
    [[2221, 3153], [2220, 3153], [2225, 3155], "2220,3155"],
    [[2219, 3153], [2220, 3153], [2225, 3158], "2220,3155"],
    [[2293, 3243], [2294, 3243], [2289, 3244], "2294,3245"],
    [[2216, 3154], [2215, 3154], [2220, 3154], "2215,3153"],
  ]) {
    const ends = [];
    for (const [id, at] of [[3920, post], [3921, wire]]) {
      const f = h.actor(t, { stage: 8, at: [...from, 0], done: ["underground_pass"], attributes: { [BITS]: 0 } });
      t.mock.method(Math, "random", () => 0.999);
      const fired = new Set();
      const sender = f.player.getPacketSender();
      const send = sender.sendObjectAnimation.bind(sender);
      t.mock.method(sender, "sendObjectAnimation", (object, animation) => {
        fired.add(`${object.getLocation().getX()},${object.getLocation().getY()}`);
        return send(object, animation);
      });
      await h.dispatch(f, { type: "object_option", id, x: at[0], y: at[1], clickType: 1 });
      for (let i = 0; i < 24; i++) h.tick(f);
      t.mock.restoreAll();
      ends.push(tile(f).join(","));
      assert.equal(fired.size, 4, `${id} from ${from}: ${texts(f).join(" | ")}`);
      assert.ok(!texts(f).includes("I can't reach that!"), `${id} from ${from}`);
    }
    assert.deepEqual(ends, [end, end], `post and wire from ${from}`);
  }
});

test("a post whose wire end cannot be reached from where the player stands says so and does not move", async (t) => {
  const f = h.actor(t, { stage: 8, at: [2296, 3244, 0], done: ["underground_pass"], attributes: { [BITS]: 0 } });
  t.mock.method(Math, "random", () => 0.999);
  await h.dispatch(f, { type: "object_option", id: 3920, x: 2295, y: 3243, clickType: 1 });
  for (let i = 0; i < 10; i++) h.tick(f);
  t.mock.restoreAll();
  assert.equal(tile(f).join(","), "2296,3244");
  assert.ok(texts(f).includes("I can't reach that!"), texts(f).join(" | "));
});

test("a clean step over the wire says so and counts for the league's trap task", async (t) => {
  const passed = [];
  h.PM.createApi("regicide wire test 2").onCustomEvent("regicide:trap-passed", ({ trap }) => passed.push(trap));
  const { f } = await stepOver(t, 0);
  assert.ok(texts(f).includes("You successfully step over the tripwire."));
  assert.equal(tile(f).join(","), "2220,3155");
  assert.deepEqual(passed, ["tripwire"]);
});

test("the footprints: a message before the tracker, the box and stage 7 after the pendant (t1632-t1642)", async (t) => {
  const early = actor(t, "footprints", { stage: 4 });
  await h.clickObject(early, 2004, [2241, 3150]);
  h.ticks(early, 2);
  assert.equal(h.stage(early), 4);
  const f = actor(t, "footprints", { stage: 6 });
  await h.clickObject(f, 2004, [2241, 3150]);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 7);
  assert.ok(h.shown(f), "the footprints' message box");
});
