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
// player, by walking: a landing in the rock or on the wrong side ends the quest there.
const CAVE_WAY = [
  ["the narrow gap", 33237, [2703, 5794], [2704, 5793]],
  ["into the water", 33238, [2710, 5782], [2714, 5781]],
  ["out of it on the east shore", 33238, [2730, 5781], [2733, 5781]],
  ["into the northern water", 33331, [2734, 5792], [2734, 5793]],
  ["out of it on the north shore", 33331, [2737, 5808], [2737, 5810]],
];

test("the quest's cave can be crossed from the hole to its exit", async (t) => {
  const f = h.actor(t, { stage: 50, at: [2853, 3941, 0], done: [], items: [1265] });
  await h.clickObject(f, 33227, [2853, 3943]);
  await finishTalk(f);
  for (const [what, id, at, to] of CAVE_WAY) {
    await h.clickObject(f, id, at);
    h.ticks(f, 3);
    await finishTalk(f);
    assert.deepEqual(tile(f), [...to, 0], what);
  }
  await h.clickObject(f, 33247, [2736, 5817]);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 76, "the exit is mined");
});

test("each crossing of the quest's cave leads back as well", async (t) => {
  const f = h.actor(t, { stage: 70, at: [2737, 5810, 0], done: [] });
  const back = [[33331, [2737, 5808], [2737, 5807]], [33331, [2734, 5792], [2734, 5791]], [33238, [2730, 5781], [2729, 5781]],
    [33238, [2710, 5782], [2708, 5782]], [33237, [2703, 5794], [2704, 5795]]];
  for (const [id, at, to] of back) {
    await h.clickObject(f, id, at);
    h.ticks(f, 15); // some of these are a long walk from the last one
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

test("after the quest the cliff path is climbed both ways", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2851, 3967, 0], done: [] });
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
