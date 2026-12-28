// Run after `yarn build`: node --test tests/regicide-obstacles.test.cjs
// Regicide's ways in and through Isafdar (regicide/Isafdar.Regicide.js) against the user's capture "Regicide"
// (rev 243.1): the Well of Voyage, the cave exit, the dense forest and its guard, the leaves, the sticks, the logs
// and the trees. Real packets, real plugins, cache and map; chances fixed with Math.random.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BITS = "quest.regicide.varp329";
const REGIONS = [[2008, 4711], [2343, 9622], [2312, 3216], [2268, 3204], [2235, 3181], [2201, 3237], [2238, 3148],
  [2187, 3163], [2266, 3206], [2314, 9657], [2302, 3214], [2261, 3250], [2277, 3261], [2143, 4648], [2014, 4712], [2209, 3204], [2275, 3163]];
let core;

before(async () => {
  h.key = "regicide";
  await h.setup(REGIONS);
  core = h.core;
});
after(() => h.teardown());

function actor(t, at, { stage = 8, bits = 0, agility = 60 } = {}) {
  const f = h.actor(t, { stage, at, done: ["underground_pass"], attributes: { [BITS]: bits } });
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [[core.Skill.AGILITY, agility], [core.Skill.HITPOINTS, 40]]) {
    skills.setMaxLevels(skill, level);
    skills.setCurrentLevel(skill, level, false);
  }
  return f;
}
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const texts = (f) => f.messages.map((m) => m.text).filter((text) => !/new music track/.test(text));
const bit = (f, b) => ((Number(f.player.getAttribute(BITS)) | 0) >>> b) & 1;
async function click(f, id, x, y, ticks = 12) {
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  for (let i = 0; i < ticks; i++) {
    h.tick(f);
    f.player.getCombat().getHitQueue().process(core.World.processCycle);
  }
}

test("the Well of Voyage: the journey box and the landing in the cave (t1029-t1031)", async (t) => {
  const f = actor(t, [2009, 4713, 1], { stage: 2 });
  await h.dispatch(f, { type: "object_option", id: 4004, x: 2008, y: 4711, clickType: 1 });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "You journey through the Well of Voyage.");
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2343, 9622, 0]);
  assert.equal(bit(f, 1), 1, "regicide_down_well");
});

test("the cave exit: out to Isafdar at (2312,3216) behind the fade, and Idris comes (t1048-t1089)", async (t) => {
  const f = actor(t, [2313, 9623, 0], { stage: 2, bits: 1 << 1 });
  await h.dispatch(f, { type: "object_option", id: 4007, x: 2312, y: 9623, clickType: 1 });
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "You exit the cave...");
  for (let i = 0; i < 20 && tile(f)[1] !== 3216; i++) h.tick(f);
  assert.deepEqual(tile(f), [2312, 3216, 0]);
  for (let i = 0; i < 15 && h.shown(f)?.text !== "Halt human! What are you doing here?"; i++) {
    if (h.shown(f) && h.shown(f).npcId == null) await h.continueLine(f); else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, "Halt human! What are you doing here?");
});

test("the dense forest: a 3-tile squeeze at stage 8, refused before, and below 56 Agility on the way in only (t1676-t1684)", async (t) => {
  const early = actor(t, [2240, 3149, 0], { stage: 7 });
  await click(early, 3939, 2238, 3148);
  assert.deepEqual(tile(early).slice(0, 2), [2240, 3149], "not before the tracker's tip");
  const weak = actor(t, [2240, 3149, 0], { agility: 50 });
  await click(weak, 3939, 2238, 3148);
  assert.deepEqual(tile(weak).slice(0, 2), [2240, 3149]);
  const back = actor(t, [2237, 3149, 0], { agility: 50 });
  await click(back, 3939, 2238, 3148);
  assert.deepEqual(tile(back).slice(0, 2), [2240, 3149], "Wiki: not needed to go back the other way");
  // The chain at x 2216 is crossed north on the way in (t1835) and south on the way back (t2038-t2042).
  const home = actor(t, [2217, 3163, 0], { stage: 10, agility: 50 });
  await click(home, 3939, 2216, 3161);
  assert.deepEqual(tile(home).slice(0, 2), [2217, 3160], "back south from Tyras Camp without 56 Agility");
  const deeper = actor(t, [2217, 3160, 0], { stage: 10, agility: 50 });
  await click(deeper, 3939, 2216, 3161);
  assert.deepEqual(tile(deeper).slice(0, 2), [2217, 3160], "north is the way in");
  assert.ok(texts(deeper).includes("You need an Agility level of 56 to get through this."));
  const f = actor(t, [2240, 3149, 0]);
  await click(f, 3939, 2238, 3148);
  assert.deepEqual(tile(f), [2237, 3149, 0], "t1684");
  assert.ok(f.animations.some((a) => a.id === 1237), "regicide_tightfit");
});

test("through the last forest into Tyras's camp: stage 10 (t1877)", async (t) => {
  const f = actor(t, [2188, 3165, 0], { stage: 9 });
  await click(f, 3999, 2187, 3163);
  assert.deepEqual(tile(f), [2188, 3162, 0]);
  assert.equal(h.stage(f), 10);
});

test("leaves: a clean jump across, or a fall into the spike pit (t1152-t1157, t552)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, [2267, 3205, 0]);
  await click(f, 3923, 2268, 3204);
  assert.ok(texts(f).includes("You safely jump across."), texts(f).join(" | "));
  assert.deepEqual(tile(f), [2267, 3201, 0]);
  t.mock.restoreAll();
  t.mock.method(Math, "random", () => 0.999);
  const fall = actor(t, [2267, 3205, 0]);
  await click(fall, 3923, 2268, 3204, 16);
  assert.ok(texts(fall).includes("You fall through and onto some spikes."), texts(fall).join(" | "));
  assert.deepEqual(tile(fall), [2314, 9657, 0], "the pit");
  assert.ok(fall.player.getHitpoints() < 40);
});

test("sticks: passed with the message, or sprung (t1178-t1184)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, [2235, 3182, 0]);
  await click(f, 3922, 2235, 3181);
  assert.ok(texts(f).includes("You manage to skillfully pass the trap."), texts(f).join(" | "));
  t.mock.restoreAll();
  t.mock.method(Math, "random", () => 0.999);
  const sprung = actor(t, [2235, 3182, 0]);
  await click(sprung, 3922, 2235, 3181);
  assert.equal((Number(sprung.player.getAttribute(BITS)) >>> 12) & 7, 1, "regicide_spring_count");
  assert.ok(sprung.player.getHitpoints() < 40);
});

test("sticks with a tree against one end are crossed there and back, never into the tree", async (t) => {
  t.mock.method(Math, "random", () => 0);
  for (const [sticks, west, east] of [[[2200, 3169], [2199, 3169, 0], [2202, 3169, 0]], [[2275, 3163], [2274, 3163, 0], [2277, 3163, 0]]]) {
    const f = actor(t, west);
    await click(f, 3922, ...sticks);
    assert.deepEqual(tile(f), east);
    await click(f, 3922, ...sticks);
    assert.deepEqual(tile(f), west);
  }
});

test("a passed stick trap emits regicide:trap-passed for the league's trap task, a sprung one does not (237/01103 t1152)", async (t) => {
  const passed = [];
  h.PM.createApi("regicide sticks test").onCustomEvent("regicide:trap-passed", ({ trap }) => passed.push(trap));
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, [2235, 3182, 0]);
  await click(f, 3922, 2235, 3181);
  assert.ok(texts(f).includes("You manage to skillfully pass the trap."), texts(f).join(" | "));
  assert.deepEqual(passed, ["pass"]);
  t.mock.restoreAll();
  t.mock.method(Math, "random", () => 0.999);
  const sprung = actor(t, [2235, 3182, 0]);
  await click(sprung, 3922, 2235, 3181);
  assert.deepEqual(passed, ["pass"], "a sprung trap is no crossing");
});

test("a clean leaves jump emits regicide:trap-passed with trap jump, a fall into the pit does not (task text, 66ab64fc1's parent)", async (t) => {
  const passed = [];
  h.PM.createApi("regicide leaves test").onCustomEvent("regicide:trap-passed", ({ trap }) => passed.push(trap));
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, [2267, 3205, 0]);
  await click(f, 3923, 2268, 3204);
  assert.ok(texts(f).includes("You safely jump across."), texts(f).join(" | "));
  assert.deepEqual(passed, ["jump"]);
  t.mock.restoreAll();
  t.mock.method(Math, "random", () => 0.999);
  const fall = actor(t, [2267, 3205, 0]);
  await click(fall, 3923, 2268, 3204, 16);
  assert.ok(texts(fall).includes("You fall through and onto some spikes."), texts(fall).join(" | "));
  assert.deepEqual(passed, ["jump"], "a failed jump is no crossing");
});

test("the log balance crosses at 45 Agility and refuses below (Wiki)", async (t) => {
  const f = actor(t, [2202, 3237, 0]);
  await click(f, 3931, 2201, 3237, 12);
  assert.equal(tile(f)[0], 2196);
  const weak = actor(t, [2202, 3237, 0], { agility: 40 });
  await click(weak, 3931, 2201, 3237);
  assert.ok(texts(weak).includes("You need an Agility level of 45 to cross this log balance."));
});

test("the forest guard appears after the first squeeze, shouts and fights; his death is stage 9 (t1691-t1795)", async (t) => {
  const f = actor(t, [2234, 3149, 0]);
  await click(f, 3937, 2232, 3148, 10);
  assert.equal(bit(f, 2), 1, "regicide_seen_guard");
  const guard = Array.from(core.World.getNpcs()).find((npc) => npc && npc.getId() === 639 && npc.getOwner?.() === f.player);
  assert.ok(guard, "the old camp guard, owner-spawned");
  h.PM.emitNpcDeath({ npc: guard, killer: f.player });
  assert.equal(h.stage(f), 9);
});

test("the guard by Tyras Camp's entrance counts instead; an idle forest guard leaves and comes back (Wiki)", async (t) => {
  const f = actor(t, [2234, 3149, 0]);
  await click(f, 3937, 2232, 3148, 10);
  const mine = () => Array.from(core.World.getNpcs()).filter((npc) => npc && npc.getId() === 639 && npc.getOwner?.() === f.player);
  const guard = mine()[0];
  assert.ok(guard);
  guard.getCombat().reset?.();
  t.mock.method(guard.getCombat(), "getTarget", () => null);
  t.mock.method(guard.getCombat(), "getAttacker", () => null);
  h.ticks(f, 110);
  assert.equal(mine().length, 0, "gone once out of combat a while");
  await click(f, 3937, 2232, 3148, 10);
  assert.equal(mine().length, 1, "summoned again by the next squeeze");

  const other = actor(t, [2234, 3149, 0]);
  const campGuard = h.spawn(other, 3433, [2190, 3170, 0]);
  h.PM.emitNpcDeath({ npc: campGuard, killer: other.player });
  assert.equal(h.stage(other), 9);
});

test("Isafdar's trees answer Chop down with nothing (t1136-t1143)", async (t) => {
  const f = actor(t, [2267, 3207, 0]);
  f.player.getInventory().add(new core.Item(1351, 1), false);
  await click(f, 3879, 2266, 3206, 4);
  assert.deepEqual(texts(f), []);
  assert.deepEqual(f.animations, []);
});

test("both ways over the logs and the Meilyr thicket (the placements the old plugin's tests covered)", async (t) => {
  const cross = async (id, x, y, from, ticks = 14) => {
    const f = actor(t, from, { stage: 15 });
    await click(f, id, x, y, ticks);
    return tile(f).slice(0, 2);
  };
  assert.deepEqual(await cross(3931, 2201, 3237, [2202, 3237, 0]), [2196, 3237], "camp log east to west");
  assert.deepEqual(await cross(3931, 2197, 3237, [2196, 3237, 0]), [2202, 3237], "camp log west to east");
  assert.deepEqual(await cross(3932, 2259, 3250, [2258, 3250, 0]), [2264, 3250], "bridge log west to east");
  assert.deepEqual(await cross(3932, 2263, 3250, [2264, 3250, 0]), [2258, 3250], "bridge log east to west");
  // Rotation 0 here: its two-tile side runs north-south, so it is crossed that way (as the captured ones, t1684).
  assert.deepEqual(await cross(3937, 2302, 3214, [2301, 3215, 0]), [2303, 3213], "Meilyr thicket from the west path");
  assert.deepEqual(await cross(3937, 2302, 3214, [2303, 3213, 0]), [2303, 3216], "and back");
  // A round trip by one player: the north landing has to reach the thicket again.
  const trip = actor(t, [2305, 3213, 0], { stage: 15 });
  await click(trip, 3937, 2302, 3214, 14);
  assert.deepEqual(tile(trip).slice(0, 2), [2303, 3216], "over to the north");
  await click(trip, 3937, 2302, 3214, 14);
  assert.deepEqual(tile(trip).slice(0, 2), [2303, 3213], "and straight back from the landing");
  // From the cave exit and the path south-west of it: one click crosses.
  for (const from of [[2312, 3216, 0], [2308, 3215, 0], [2298, 3209, 0]]) {
    assert.deepEqual(await cross(3937, 2302, 3214, from, 24), [2303, 3216], `one click from ${from.slice(0, 2)}`);
  }
});

test("Iban's temple doors lead to the Well of Voyage copy once Regicide is under way, and back out (t974-t979)", async (t) => {
  const f = actor(t, [2144, 4648, 1], { stage: 2 });
  const sent = [];
  const sender = f.player.getPacketSender();
  const sendObject = sender.sendObject.bind(sender);
  t.mock.method(sender, "sendObject", (object) => { sent.push([object.getId(), object.getLocation().getX(), f.tick]); return sendObject(object); });
  await click(f, 3333, 2143, 4648, 6);
  assert.deepEqual(tile(f), [2014, 4712, 1]);
  assert.deepEqual(sent[0]?.slice(0, 2), [3335, 2143], "t977: upass_templedoor_open_right with the message");
  assert.deepEqual(texts(f), ["You pull open the large doors...", "...and enter the temple."]);
  await click(f, 3333, 2015, 4712, 6);
  assert.deepEqual(tile(f), [2144, 4648, 1]);
});

test("walking onto the leaves instead of jumping drops the player in the pit; the hand holds bring them back (Wiki)", async (t) => {
  const f = actor(t, [2209, 3205, 0]);
  await h.dispatch(f, { type: "move", worldX: 2209, worldY: 3203, modifierFlags: 0, run: false });
  for (let i = 0; i < 10 && tile(f)[1] !== 9657; i++) {
    h.tick(f);
    f.player.getCombat().getHitQueue().process(core.World.processCycle);
  }
  assert.deepEqual(tile(f), [2314, 9657, 0]);
  assert.ok(texts(f).includes("It's a trap!") && texts(f).includes("You fall through and onto some spikes."), texts(f).join(" | "));
  await click(f, 3927, 2314, 9657, 6);
  assert.deepEqual(tile(f), [2209, 3205, 0], "back where they stepped on from");
  // The northern pit, its leaves at y 3261-3263.
  const north = actor(t, [2275, 3262, 0]);
  await h.dispatch(north, { type: "move", worldX: 2277, worldY: 3262, modifierFlags: 0, run: false });
  for (let i = 0; i < 10 && tile(north)[1] !== 9657; i++) h.tick(north);
  assert.deepEqual(tile(north), [2314, 9657, 0], "the northern pit drops the player too");
});
