// Run after `yarn build`: node --test tests/mountain-daughter-burial.test.cjs
// Asleif's burial, her cairn and the completion scroll as rsprox.com a9ef97797f5b42799d7db87cf93980b7 t1157-t1175
// shows them (the same in ef167fcf0e574c6e8a2779b2f3f738b0 and 3ac3fac39b014acebf189be44eec969e).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "mountain_daughter";

const CORPSE = 4488, NECKLACE = 4489, ROCK = 4492, BEARHEAD = 4502, GRAVE = 5861, GRAVE_AT = [2783, 3694];
const SIDE = [2782, 3694, 0], LUMBRIDGE = [3222, 3218, 0], SCROLL = 153;
const A = (name) => `mountain-daughter:${name}`;
const ASKED = { [A("relations")]: 60, [A("food")]: 20, [A("kendal-dead")]: true, [A("burial-task")]: true, [A("has-necklace")]: true };
const BURIED = { ...ASKED, [A("buried")]: true };
const ROCKS = Array(5).fill(ROCK);
const THANKS = "You think you can hear a soft 'thank you' as the singing quietens down.";

before(() => h.setup([[2782, 3694]], { definitions: true }));
after(() => h.teardown());

function visitor(t, options) {
  const f = h.actor(t, { stage: 60, at: SIDE, done: [], ...options });
  f.jingles = []; f.faced = [];
  const sender = f.player.getPacketSender(), jingle = sender.sendJingle.bind(sender), face = f.player.setPositionToFace.bind(f.player);
  sender.sendJingle = (id, ...rest) => { f.jingles.push([f.tick, id]); return jingle(id, ...rest); };
  f.player.setPositionToFace = (at, ...rest) => { if (at) f.faced.push([at.getX(), at.getY()]); return face(at, ...rest); };
  h.tick(f);
  f.calls.length = 0;
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const bit = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 273).at(-1)?.args[1] ?? 0;
const texts = (f) => f.messages.filter((m) => m.type === undefined && !/music track/.test(m.text)).map((m) => m.text);
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const bury = (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 3214, slot: f.player.getInventory().getSlotForItemId(CORPSE), itemId: CORPSE, option: "Bury" }]);
const build = (f) => f.connection.dispatch([{ type: "item_on_object", itemId: ROCK, slot: f.player.getInventory().getSlotForItemId(ROCK), widgetId: 149 << 16, objectId: GRAVE, x: GRAVE_AT[0], y: GRAVE_AT[1] }]);
/** Ticks until `done`, at most ten. */
const until = (f, done) => { for (let i = 0; i < 10 && !done(); i++) h.tick(f); assert.equal(done(), true); return f.tick; };
const acted = (f, id) => f.animations.find((a) => a.id === id)?.tick;
const LEAVING = [
  ["a teleport", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))],
  ["a death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
  ["cancelled tasks", (f) => h.core.TaskManager.cancelTasks(f.player)],
];

test("the burial: two ticks to the digging, the box on the next, and she is laid down as it is continued (t1157-t1168)", async (t) => {
  const f = visitor(t, { items: [CORPSE, NECKLACE], attributes: ASKED });
  const from = f.tick;
  await bury(f);
  const dug = until(f, () => acted(f, 1768) !== undefined);
  assert.ok(dug - from >= 2 && dug - from <= 3, `${dug - from}`);
  assert.deepEqual(f.faced.at(-1), GRAVE_AT);
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.match(h.shown(f).text, /^You dig a hole in the ground, then carefully lay down the skeleton of the chieftain's daughter, together with her necklace\./);
  assert.deepEqual(f.calls.filter((c) => /^sendItemOnInterface/.test(c.name)).at(-1).args.slice(1, 3), [CORPSE, 400]);
  assert.deepEqual([count(f, CORPSE), count(f, NECKLACE), bit(f)], [1, 1, 0]);
  await h.continueLine(f);
  assert.deepEqual([count(f, CORPSE), count(f, NECKLACE), bit(f), h.shown(f)], [0, 0, 1, null]);
});

test("from elsewhere on the island the player steps to the grave's side", async (t) => {
  const f = visitor(t, { at: [2779, 3692, 0], items: [CORPSE, NECKLACE], attributes: ASKED });
  await bury(f);
  until(f, () => h.shown(f) !== null);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], SIDE.slice(0, 2));
});

test("no burial without Hamal's word, the necklace or the island", async (t) => {
  const early = visitor(t, { stage: 50, items: [CORPSE], attributes: { [A("kendal-dead")]: true } });
  await bury(early); h.ticks(early, 2);
  assert.deepEqual(texts(early), ["You'd better bring this back to the chieftain instead."]);
  const bare = visitor(t, { items: [CORPSE], attributes: ASKED });
  await bury(bare); h.ticks(bare, 2);
  assert.equal(h.shown(bare).text, "She needs to be buried with some of her possessions, like jewelry.");
  const away = visitor(t, { at: [2772, 3678, 0], items: [CORPSE, NECKLACE], attributes: ASKED });
  await bury(away); h.ticks(away, 5);
  assert.deepEqual([texts(away), count(away, CORPSE), acted(away, 1768)], [["Nothing interesting happens."], 1, undefined]);
});

test("the necklace dropped while the box is open: nothing is buried", async (t) => {
  const f = visitor(t, { items: [CORPSE, NECKLACE], attributes: ASKED });
  await bury(f);
  until(f, () => h.shown(f) !== null);
  f.player.getInventory().deleteNumber(NECKLACE, 1);
  await h.continueLine(f);
  assert.deepEqual([count(f, CORPSE), bit(f)], [1, 0]);
});

test("the cairn: the rocks go two ticks after the crouch, and the quest is done two later with its scroll (t1171-t1175)", async (t) => {
  const f = visitor(t, { items: [...ROCKS, ROCK], attributes: BURIED });
  const skills = f.player.getSkillManager(), xp = () => [h.core.Skill.PRAYER, h.core.Skill.ATTACK].map((s) => skills.getExperience(s));
  const before = xp();
  await build(f);
  const from = until(f, () => acted(f, 1767) !== undefined);
  for (let i = f.tick; i < from + 2; i++) { assert.equal(count(f, ROCK), 6); h.tick(f); }
  assert.deepEqual([count(f, ROCK), bit(f), texts(f), h.stage(f)], [1, 2, [THANKS], 60]);
  assert.equal(held(f), true);
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), held(f)], [70, false]);
  assert.deepEqual(f.jingles, [[from + 4, 166]]);
  assert.deepEqual(xp().map((now, i) => now - before[i]), [2000, 1000]);
  const at = (child) => f.calls.filter((c) => c.name === "sendString" && c.args.includes((SCROLL << 16) | child)).flatMap((c) => c.args).filter((arg) => typeof arg === "string").at(-1);
  const shown = [9, 10, 11, 12, 13].map(at);
  assert.deepEqual(shown, ["2 Quest Points", "2,000 Prayer XP", "1,000 Attack XP", "A Bearhead", ""]);
  assert.deepEqual(f.calls.filter((c) => /^sendItemOnInterface/.test(c.name)).at(-1).args.slice(0, 3), [(SCROLL << 16) | 5, BEARHEAD, 400]);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((q) => q.key === h.key);
  assert.equal(quest.isComplete(f.player), true);
});

test("too few rocks: how many are missing", async (t) => {
  const f = visitor(t, { items: [ROCK, ROCK], attributes: BURIED });
  await build(f); h.ticks(f, 6);
  assert.deepEqual([texts(f), count(f, ROCK), held(f)], [["You don't have enough rocks to build a cairn. You need 3 more rock(s)."], 2, false]);
});

for (const [how, act] of LEAVING) test(`${how} on any tick lets go: before the rocks go nothing is done, after it the quest is`, async (t) => {
  for (let after = 0; after < 4; after++) {
    const f = visitor(t, { items: ROCKS, attributes: BURIED });
    await build(f);
    until(f, () => acted(f, 1767) !== undefined);
    h.ticks(f, after);
    const placed = count(f, ROCK) === 0;
    act(f); h.ticks(f, 1);
    if (how !== "a death") assert.equal(held(f), false, `tick ${after}`);
    h.ticks(f, 5);
    assert.equal(placed, after >= 2);
    assert.deepEqual([h.stage(f), f.jingles.filter(([, id]) => id === 166).length], placed ? [70, 1] : [60, 0], `tick ${after}`);
  }
  for (let after = 0; after < 3; after++) { // the box opens on the third
    const f = visitor(t, { items: [CORPSE, NECKLACE], attributes: ASKED });
    await bury(f); until(f, () => held(f)); h.ticks(f, after);
    act(f); h.ticks(f, 6);
    assert.deepEqual([count(f, CORPSE) === 1 || how === "a death", bit(f), h.shown(f)], [true, 0, null], `burial, tick ${after}`);
  }
});

test("a logout between the last rock and the scroll: the next login finishes the quest", async (t) => {
  const f = visitor(t, { attributes: { ...BURIED, [A("cairn-built")]: true } });
  assert.equal(h.stage(f), 60);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 70);
});

test("two players bury and build at once, each their own", async (t) => {
  const f = visitor(t, { items: [CORPSE, NECKLACE], attributes: ASKED }), g = visitor(t, { items: ROCKS, attributes: BURIED });
  await bury(f); await build(g);
  for (let i = 0; i < 8; i++) { h.tick(f); g.connection.processTurnPackets(); h.core.TaskManager.processWalkTo(g.player.getIndex()); }
  assert.deepEqual([h.stage(g), h.stage(f)], [70, 60]);
  await h.continueLine(f);
  assert.deepEqual([count(f, CORPSE), bit(f)], [0, 1]);
});
