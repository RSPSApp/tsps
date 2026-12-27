// Run after `yarn build`: node --test tests/weiss-shore-cave.test.cjs
// Weiss from the boat, once Making Friends with My Arm is done. RSProx 91, 554, 1751 and 1767: the cave entrance on the shore
// (33329) fades to 2854,3941, and the broken fence (46815) is a one-tile squeeze between 2865 and 2866,3938.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "making_friends_with_my_arm";
const CAVE = 33329, FENCE = 46815, SHORE = [2849, 3968, 0], ABOVE = [2854, 3941, 0];

before(() => h.setup([[2858, 3966], [2866, 3938], [2704, 5796], [2737, 5812], [2869, 3935], [2852, 10333]], { definitions: true }));
after(() => h.teardown());

const finishTalk = async (f) => { for (let i = 0; i < 40 && h.shown(f); i++) await h.continueLine(f); };
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

test("the cleared cave takes the player from the shore to the fence, and the fence into Weiss and back", async (t) => {
  const f = h.actor(t, { stage: 200, at: SHORE, done: [] });
  await h.clickObject(f, CAVE, [2858, 3966]);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), ABOVE);
  await h.clickObject(f, FENCE, [2866, 3938]);
  h.ticks(f, 12);
  assert.deepEqual(tile(f), [2866, 3938, 0]);
  await h.clickObject(f, FENCE, [2866, 3938]);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2865, 3938, 0]);
});

test("the cleared passage returns through the town hole with the recorded fades", async (t) => {
  const f = h.actor(t, { stage: 200, at: SHORE, done: [] });
  const sender = f.player.getPacketSender();
  const send = sender.mountSubInterface.bind(sender);
  const fades = [];
  sender.mountSubInterface = (...args) => {
    for (const script of args[3]?.postScripts ?? []) if (script.scriptId === 948) fades.push(script.args);
    return send(...args);
  };
  await h.dispatch(f, { type: "object_option", id: CAVE, x: 2858, y: 3966, clickType: 1 });
  const arrival = new h.core.Location(...ABOVE);
  for (let i = 0; i < 16 && !f.player.getLocation().equals(arrival); i++) h.tick(f);
  assert.deepEqual(tile(f), ABOVE);
  await h.clickObject(f, 33227, [2853, 3943]);
  assert.deepEqual(tile(f), [2859, 3968, 0]);
  const crossing = [[0, 255, 0, 0, 15], [0, 0, 0, 255, 50]];
  assert.deepEqual(fades, [...crossing, ...crossing]);
});

test("both town approaches lead to the shore once mined and the quest cave beforehand", async (t) => {
  for (const [x, stage, to] of [[2853, 76, [2859, 3968, 0]], [2855, 200, [2859, 3968, 0]], [2854, 50, [2703, 5797, 0]]]) {
    const f = h.actor(t, { stage, at: [x, 3941, 0], done: [] });
    await h.clickObject(f, 33227, [2853, 3943]);
    assert.deepEqual(tile(f), to);
  }
});

// The cave's floor is six pieces, joined only by what is clicked between them. Each click is made from where the last one left the
// player, by walking: a landing in the rock or on the wrong side ends the quest there. The trolls above throw at the mid-water piece
// (Wiki: "swim through the water, again avoiding the thrown rocks"), so the way on is clicked as soon as each crossing lands.
const CAVE_WAY = [
  ["the narrow gap", 33237, [2703, 5794], [2704, 5793]],
  ["into the water", 33238, [2710, 5782], [2714, 5781]],
  ["out of it on the east shore", 33238, [2730, 5781], [2733, 5781]],
  ["into the northern water", 33331, [2734, 5792], [2734, 5793]],
  ["out of it on the north shore", 33331, [2737, 5808], [2737, 5810]],
];
const ABOVE_WEISS = [2858, 3952, 0];

/** Clicks a crossing and ticks only until it lands the player on `to`, as a player clicking on would. */
async function cross(f, id, at, to) {
  await h.dispatch(f, { type: "object_option", id, x: at[0], y: at[1], clickType: 1 });
  for (let i = 0; i < 30 && tile(f).join() !== to.join(); i++) h.tick(f);
}

test("the quest's cave can be crossed from the hole to its exit", async (t) => {
  const f = h.actor(t, { stage: 50, at: [2853, 3941, 0], done: [], items: [1265] });
  await h.clickObject(f, 33227, [2853, 3943]);
  await finishTalk(f);
  for (const [what, id, at, to] of CAVE_WAY) {
    await cross(f, id, at, [...to, 0]);
    await finishTalk(f);
    assert.deepEqual(tile(f), [...to, 0], what);
  }
  assert.equal(h.stage(f), 65, "no path for My Arm yet");
  // Wiki: "Click the square you want a stone thrown to, and then move one square away when you see the troll's throwing animation
  // begin" - five rocks in the water make the path. Stepping between two shore tiles leaves every rock to land where the player was.
  // Every throw marks the tile it is aimed at (my2arm_snowball, 1615) three ticks before the impact (my2arm_snowhit, 1616);
  // the cache's stepping stones (my2arm_cave_steppingstone_0..4) are shown one per rock dodged.
  const marks = [], impacts = [], stones = [], gone = [];
  const sender = f.player.getPacketSender();
  for (const [name, list] of [["sendObject", stones], ["sendObjectRemoval", gone]]) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (loc) => { list.push(loc.getId()); return send(loc); });
  }
  let seen = f.calls.length; // the crossing's own mid-water throws are not the stepping stones'
  const sent = () => {
    for (const call of f.calls.slice(seen)) {
      if (call.name !== "sendGraphic") continue;
      if (call.args[0].getId() === 1615) marks.push(call.tick);
      if (call.args[0].getId() === 1616) impacts.push({ tick: call.tick, here: tile(f).join(), at: call.args[1].getX() + "," + call.args[1].getY() });
    }
    seen = f.calls.length;
  };
  for (let i = 0; i < 120 && h.stage(f) < 70; i++) {
    f.player.moveTo(new h.core.Location(i % 2 ? 2737 : 2738, 5810, 0));
    h.tick(f);
    sent();
  }
  assert.equal(h.stage(f), 70, "the stepping stones are made");
  assert.equal(marks.length, 5, "every rock is marked first");
  assert.deepEqual(impacts.map((impact) => impact.tick), marks.map((tick) => tick + 3));
  assert.ok(impacts.every((impact) => impact.here !== impact.at), "each lands where the player was, not where they are");
  assert.deepEqual(stones, [33240, 33241, 33242, 33243, 33244]);
  await finishTalk(f);
  await h.clickObject(f, 33247, [2736, 5817]);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 76, "the exit is mined");
  assert.deepEqual(gone, [33240, 33241, 33242, 33243, 33244], "the stones go once the way is made");
});

test("a rock landing on a player standing in the mid-water piece knocks them out of Weiss", async (t) => {
  const f = h.actor(t, { stage: 65, at: [2714, 5781, 0], done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 12 && tile(f).join() !== ABOVE_WEISS.join(); i++) h.tick(f);
  assert.deepEqual(tile(f), ABOVE_WEISS);
  assert.equal(h.shown(f)?.text, "You're knocked unconscious and chucked out of Weiss.");
  assert.equal(h.stage(f), 65, "the way in is the fence again, nothing more is lost");
});

// Review of #10634: a player who logs out while sneaking through the town and back in there is still under fire, west of the
// broken fence too; one who logs in on the ledge above Weiss, outside the fence, is not.
test("a relog inside the town keeps the trolls throwing; a login above Weiss does not start them", async (t) => {
  const f = h.actor(t, { stage: 50, at: [2870, 3930, 0], done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 20 && tile(f).join() !== ABOVE_WEISS.join(); i++) h.tick(f);
  assert.ok(f.calls.some((call) => call.name === "sendGraphic" && call.args[0].getId() === 1615), "a throw is marked");
  assert.deepEqual(tile(f), ABOVE_WEISS, "and it knocks the player out of Weiss");
  await finishTalk(f);
  // The ledge above Weiss, outside the town: no throw.
  for (const at of [ABOVE_WEISS, [2858, 3952, 0], [2860, 3949, 0]]) {
    const g = h.actor(t, { stage: 50, at, done: [] });
    h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername() });
    h.ticks(g, 40);
    assert.ok(!g.calls.some((call) => call.name === "sendGraphic" && call.args[0].getId() === 1615), `nothing is thrown at ${at}, above Weiss`);
  }
  // The town runs on west of the broken fence's tile, around it (the fence blocks only its own step): thrown at there too.
  for (const at of [[2864, 3938, 0], [2860, 3931, 0]]) {
    const w = h.actor(t, { stage: 50, at, done: [] });
    h.PM.emitPlayerLogin({ player: w.player, username: w.player.getUsername() });
    for (let i = 0; i < 40 && !w.calls.some((call) => call.name === "sendGraphic" && call.args[0].getId() === 1615); i++) h.tick(w);
    assert.ok(w.calls.some((call) => call.name === "sendGraphic" && call.args[0].getId() === 1615), `a throw is marked at ${at}, in the town west of the fence`);
  }
});

// Wiki (the quest page): "failing the rockslides can deal up to 15 damage" - the rope's fall, the long one, can deal the full 15.
test("a slip on the rope can deal up to 15 damage", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2855, 3964, 0], done: [] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.AGILITY, 68);
  skills.setCurrentLevel(h.core.Skill.AGILITY, 68, false);
  skills.setMaxLevels(h.core.Skill.HITPOINTS, 99);
  skills.setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);
  // The fall roll always fails the climb; the damage roll is the top of its range.
  t.mock.method(Math, "random", () => (new Error().stack.includes("ropeFallDamage") ? 0.999 : 0));
  const hitpoints = f.player.getHitpoints();
  await h.clickObject(f, 33328, [2854, 3962]);
  h.ticks(f, 4);
  f.player.getCombat().getHitQueue().process(h.core.World.processCycle);
  assert.deepEqual(tile(f), [2852, 3966, 0], "below the first rockslide");
  assert.equal(hitpoints - f.player.getHitpoints(), 15);
});

test("each crossing of the quest's cave leads back as well", async (t) => {
  const f = h.actor(t, { stage: 70, at: [2737, 5810, 0], done: [] });
  const back = [[33331, [2737, 5808], [2737, 5807]], [33331, [2734, 5792], [2734, 5791]], [33238, [2730, 5781], [2729, 5781]],
    [33238, [2710, 5782], [2708, 5782]], [33237, [2703, 5794], [2704, 5795]]];
  for (const [id, at, to] of back) {
    await cross(f, id, at, [...to, 0]); // some of these are a long walk from the last one
    await finishTalk(f);
    assert.deepEqual(tile(f), [...to, 0], `${id} at ${at}`);
  }
  assert.equal(h.stage(f), 70);
});

// Whoever left the cells or died there comes back to where the fight stood. Wiki: "enter through the cave and you will start the fight with
// Mother from the beginning"; Quest Helper sends the player in by the cave from the shore, and by Boulder from the town.
const PRISON = [2852, 10333, 0], HALL = [2869, 3935, 0], BARREL = 33308;
for (const [stage, to, where] of [[145, PRISON, "the cells"], [155, PRISON, "the cells"], [160, HALL, "Mother's hall"], [170, HALL, "Mother's hall"]]) {
  test(`stage ${stage}: the shore's cave and Boulder both lead back to ${where}`, async (t) => {
    const f = h.actor(t, { stage, at: SHORE, done: [] });
    await h.clickObject(f, CAVE, [2858, 3966]);
    h.ticks(f, 5);
    assert.deepEqual(tile(f), to, "by the cave");
    f.player.moveTo(new h.core.Location(2866, 3946, 0));
    h.ticks(f, 2);
    await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.BOULDER_6, [2865, 3946, 0]));
    assert.deepEqual(tile(f), to, "by Boulder");
    assert.equal(h.stage(f), stage);
  });
}

test("the bucket, the water and the fire: Mother turns to Protect from Magic where he stands", async (t) => {
  const f = h.actor(t, { stage: 160, at: HALL, done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const mothers = () => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.isRegistered() && [8428, 8430].includes(npc.getId()));
  assert.deepEqual(mothers().map((npc) => npc.getId()), [8428]);
  const open = (x, y) => !h.core.RegionManager.blocked(new h.core.Location(x, y, 0), null);
  const [at] = mothers().map((npc) => npc.getLocation());
  for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 3; dy++) assert.ok(open(at.getX() + dx, at.getY() + dy), "Mother stands on open floor");
  assert.ok(open(HALL[0], HALL[1]), "and so does the player");
  await h.clickObject(f, 33309, [2867, 3934]);
  h.ticks(f, 3);
  const use = async (itemId, objectId, x, y) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    assert.notEqual(slot, -1, `holds ${itemId}`);
    await h.dispatch(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId, x, y });
    h.ticks(f, 12);
  };
  await use(1925, BARREL, 2868, 3932);
  await use(1929, 33333, 2875, 3932);
  assert.equal(h.stage(f), 170);
  assert.deepEqual(mothers().map((npc) => npc.getId()), [8430], "one Mother only");
});

test("the cave is no way through while it is blocked", async (t) => {
  const f = h.actor(t, { stage: 45, at: SHORE, done: [] });
  await h.clickObject(f, CAVE, [2858, 3966]);
  h.ticks(f, 5);
  assert.notDeepEqual(tile(f), ABOVE);
});

// Wiki (Rockslide/Tree/Ledge (Weiss)): 68 Agility to climb up, none to climb down; the rope and the ledge can be failed going up.
test("after the quest the cliff path is climbed both ways", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2851, 3967, 0], done: [] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.AGILITY, 67);
  skills.setCurrentLevel(h.core.Skill.AGILITY, 67, false);
  await h.clickObject(f, 33184, [2852, 3965]);
  h.ticks(f, 4);
  assert.notDeepEqual(tile(f), [2852, 3964, 0], "67 Agility does not climb the first rockslide");
  assert.ok(f.messages.some((m) => /Agility level of at least 68/.test(m.text)), "and says why");
  f.player.moveTo(new h.core.Location(2851, 3967, 0));
  skills.setMaxLevels(h.core.Skill.AGILITY, 68);
  skills.setCurrentLevel(h.core.Skill.AGILITY, 68, false);
  t.mock.method(Math, "random", () => 0.99); // no slip on the rope or the ledge
  const climb = [
    [33184, [2852, 3965], [2852, 3964]], [33185, [2853, 3964], [2855, 3964]], [33328, [2854, 3962], [2853, 3961]],
    [33190, [2854, 3961], [2857, 3961]], [33191, [2859, 3961], [2859, 3960]], [33192, [2857, 3955], [2857, 3954]],
  ];
  for (const [id, at, to] of climb) {
    await h.clickObject(f, id, at);
    h.ticks(f, 4);
    assert.deepEqual(tile(f), [...to, 0], `up at ${id}`);
  }
  const down = [
    [33192, [2857, 3955], [2857, 3957]], [33191, [2859, 3961], [2859, 3962]], [33190, [2854, 3961], [2853, 3961]],
    [33327, [2853, 3962], [2855, 3964]], [33185, [2854, 3964], [2852, 3964]], [33184, [2852, 3965], [2852, 3966]],
  ];
  for (const [id, at, to] of down) {
    await h.clickObject(f, id, at);
    h.ticks(f, 4);
    assert.deepEqual(tile(f), [...to, 0], `down at ${id}`);
  }
});

// Ours: the rope's fall chance is 20% at 68 Agility and shrinks to none at 88, so a high level is not punished like a low one.
test("the rope's fall chance shrinks with Agility level", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2855, 3964, 0], done: [] });
  const skills = f.player.getSkillManager();
  const roll = { value: 0.15 };
  t.mock.method(Math, "random", () => roll.value);
  const ropeAt = (level) => {
    skills.setMaxLevels(h.core.Skill.AGILITY, level);
    skills.setCurrentLevel(h.core.Skill.AGILITY, level, false);
    f.player.moveTo(new h.core.Location(2855, 3964, 0)); // at the top of the second rockslide
  };
  ropeAt(68);
  await h.clickObject(f, 33328, [2854, 3962]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), [2852, 3966, 0], "a 0.15 roll falls at 68 (20%), below the first rockslide");
  ropeAt(78);
  await h.clickObject(f, 33328, [2854, 3962]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), [2853, 3961, 0], "the same roll holds at 78 (10%)");
  roll.value = 0.001;
  ropeAt(88);
  await h.clickObject(f, 33328, [2854, 3962]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), [2853, 3961, 0], "and from 88 the rope never drops the player");
});

// Quest Helper has 195 with Snowflake's notes in hand ("Read the Weiss fire notes") and 196 with them read ("Talk to Snowflake to finish").
test("the notes from Snowflake show as 195, and as 196 once read", async (t) => {
  const NOTES = 22591, STATUS = 6528;
  const f = h.actor(t, { stage: 190, at: [2872, 3935, 0], done: [], items: [NOTES] });
  assert.equal(h.quest().varbitValue(190), 195);
  const sent = [], sender = f.player.getPacketSender(), send = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { if (id === STATUS) sent.push(value); return send(id, value, ...rest); };
  const slot = f.player.getInventory().getSlotForItemId(NOTES);
  await h.dispatch(f, { type: "inventory_action", itemId: NOTES, slot, widgetId: 149 << 16, option: "Read" });
  assert.deepEqual([h.stage(f), sent.at(-1)], [195, 196]);
});
