// Run after `yarn build`: node --test tests/held-pose.test.cjs
//
// Some animations keep their last frame, or loop, long after they have stopped moving: a teleported player stays folded
// away for 67 ticks (1816), a dead one lies there for over six minutes (836). The client withholds every step the player
// takes meanwhile, so one left behind looks like a player who is invisible or stuck. Live ends them by hand as the player
// lands (rsprox 1703, revision 226: every teleport, three ticks in; 3338, revision 235: the Escape Caves' climb). Here a
// step of the player's own ends one that a scene left behind.
// Real Player, PlayerSession, ClientConnection, plugins, cache and map; clicks and walks are packets
// (tests/quest-capture-harness.cjs). No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { getSequenceHold } = require("../dist/game/cache/NpcAnimationScanner");

const TELE_OTHER = 1816, TELEPORT = 714, DEATH = 836, BLOCK = 424, EAT = 829, CLIMBING_LOOP = 4435;
const LUMBRIDGE = [3222, 3218, 0];
let RESET;

before(async () => {
  await h.setup([[3222, 3218], [3361, 10273], [3285, 3806], [2225, 3133], [3166, 9623]]);
  RESET = h.core.Animation.DEFAULT_RESET_ANIMATION.getId();
});
after(h.teardown);

const actor = (t, options = {}) => {
  const f = h.actor(t, { at: LUMBRIDGE, done: [], ...options });
  h.ticks(f, 2);
  f.animations.length = 0;
  return f;
};
const play = (f, id) => f.player.performAnimation(new h.core.Animation(id));
const played = (f) => f.animations.map(({ id }) => id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** One step east or west, clicked on the ground. */
async function step(f, dx = 1) {
  const from = at(f);
  await f.connection.dispatch([{ type: "move", worldX: from[0] + dx, worldY: from[1], modifierFlags: 0 }]);
  h.tick(f);
  assert.deepEqual(at(f), [from[0] + dx, from[1], from[2]], "the step is taken");
}

test("the cache says which animations are left holding, and for how long", () => {
  assert.equal(getSequenceHold(TELE_OTHER)?.heldTicks, 67);
  assert.equal(getSequenceHold(DEATH)?.heldTicks, 667);
  for (const id of [TELEPORT, CLIMBING_LOOP, 9286, 9285, 831, 2442, 4018, 4195, 14425]) assert.ok(getSequenceHold(id), `${id}`);
  // Swings, blocks, food, ladders, skilling and emotes come to their own end.
  for (const id of [422, BLOCK, EAT, 827, 828, 2796, 855, 866, 862, 621, 733, 711]) assert.equal(getSequenceHold(id), null, `${id}`);
});

for (const [name, id, moving] of [["tele-other", TELE_OTHER, 69], ["teleport", TELEPORT, 3], ["death", DEATH, 2]]) {
  test(`a ${name} left behind ends on the player's next step, once`, async (t) => {
    const f = actor(t);
    play(f, id);
    h.ticks(f, 5);
    assert.deepEqual(played(f), [id], "standing still keeps it");
    await step(f);
    assert.deepEqual(played(f), [id, RESET]);
    await step(f);
    assert.deepEqual(played(f), [id, RESET]);
  });
}

test("an animation still moving is not cut short, and an ordinary one never is", async (t) => {
  const f = actor(t);
  play(f, TELEPORT);
  await step(f);
  assert.deepEqual(played(f), [TELEPORT]);
  h.ticks(f, 3);
  await step(f, -1);
  assert.deepEqual(played(f), [TELEPORT, RESET]);
  play(f, EAT);
  h.tick(f);
  await step(f);
  h.ticks(f, 6);
  await step(f);
  assert.deepEqual(played(f), [TELEPORT, RESET, EAT]);
});

test("a weaker animation leaves the pose on, as in the client; one as strong, or the reset, ends it", async (t) => {
  const f = actor(t);
  play(f, DEATH);
  h.ticks(f, 4);
  play(f, EAT);
  h.tick(f);
  await step(f);
  assert.equal(played(f).at(-1), RESET, "still lying there under the meal");

  play(f, TELE_OTHER);
  h.ticks(f, 4);
  play(f, RESET);
  h.tick(f);
  f.animations.length = 0;
  await step(f);
  assert.deepEqual(played(f), [], "nothing left to end");
});

test("what the player does on the tick their pose ends does not take the end's place", (t) => {
  const f = actor(t);
  const BURY = 827;
  const sent = () => f.player.getAnimation()?.getId();
  play(f, TELE_OTHER);
  h.ticks(f, 4);
  play(f, RESET);
  play(f, BURY); // the client would ignore it under the tele-other, and keep that
  assert.equal(sent(), RESET);
  h.tick(f);
  play(f, BURY);
  assert.equal(sent(), BURY, "a tick later nothing is in its way");
  h.ticks(f, 6);

  play(f, TELE_OTHER);
  h.ticks(f, 4);
  play(f, RESET);
  play(f, DEATH);
  assert.equal(sent(), DEATH, "one the client would show over the pose takes over from it by itself");
  h.tick(f);
  play(f, RESET);
  h.tick(f);

  play(f, EAT);
  h.tick(f);
  play(f, RESET);
  play(f, BURY);
  assert.equal(sent(), BURY, "an animation that holds nothing is replaced as before");
});

test("a scene can still end its pose after a meal the client never showed over it", (t) => {
  const f = actor(t);
  const fall = new h.core.Animation(DEATH), landing = new h.core.Animation(1407);
  for (const pose of [fall, landing]) {
    f.animations.length = 0;
    f.player.performAnimation(pose);
    h.tick(f);
    play(f, EAT);
    h.tick(f);
    f.player.cancelOwnedAnimation(pose);
    assert.deepEqual(played(f), [pose.getId(), EAT, RESET]);
    h.tick(f);
    f.player.cancelOwnedAnimation(pose);
    assert.equal(f.animations.length, 3, "once");
  }
  // A dying player keeps the fall: it is as strong as the pose, so the client shows it.
  f.animations.length = 0;
  f.player.performAnimation(landing);
  h.tick(f);
  play(f, DEATH);
  h.tick(f);
  f.player.cancelOwnedAnimation(landing);
  assert.deepEqual(played(f), [1407, DEATH]);
});

/** A tick with the player's whole turn (Player.process), which the harness's own tick leaves out. */
function turn(f) {
  f.tick++;
  h.core.World.processCycle++;
  h.core.TaskManager.process();
  f.connection.processTurnPackets();
  f.player.process();
  f.player.getSession().flushClient(h.core.World.processCycle);
  f.player.resetUpdating();
}

test("a step taken while the pose is still moving ends it once only the hold is left", async (t) => {
  // The Blast Furnace's shovel (2442), the teleport and the death, and one tile clicked on the next tick.
  for (const id of [2442, TELEPORT, DEATH]) {
    const f = actor(t);
    const { ticks } = getSequenceHold(id);
    assert.ok(ticks > 1, `${id} moves for more than a tick`);
    play(f, id);
    const started = f.tick;
    const [x, y, z] = at(f);
    await f.connection.dispatch([{ type: "move", worldX: x + 1, worldY: y, modifierFlags: 0 }]);
    turn(f);
    assert.deepEqual(at(f), [x + 1, y, z], "the step is taken");
    assert.deepEqual(played(f), [id], "the movement is not cut short");
    for (let i = 0; i < ticks + 5; i++) turn(f);
    assert.deepEqual(played(f), [id, RESET]);
    assert.equal(f.animations[1].tick - started, ticks, `${id} ends as it stops moving`);
  }
  // Nobody stepped: it is the scene's to end.
  const f = actor(t);
  play(f, DEATH);
  for (let i = 0; i < 20; i++) turn(f);
  assert.deepEqual(played(f), [DEATH]);
});

test("a pose that has run out needs no reset", async (t) => {
  const f = actor(t);
  play(f, TELE_OTHER);
  h.ticks(f, 72);
  await step(f);
  assert.deepEqual(played(f), [TELE_OTHER]);
});

test("a step a scene takes for the player keeps the scene's pose", (t) => {
  const f = actor(t);
  play(f, TELE_OTHER);
  h.ticks(f, 4);
  const queue = f.player.getMovementQueue();
  queue.setBlockMovement(true);
  queue.stepWhileHeld(1, 0);
  h.ticks(f, 2);
  assert.deepEqual([at(f)[0], played(f)], [LUMBRIDGE[0] + 1, [TELE_OTHER]]);
  queue.setBlockMovement(false);
});

test("the climb out of the Escape Caves ends as the player lands", async (t) => {
  const f = actor(t, { at: [3361, 10274, 0] });
  await f.connection.dispatch([{ type: "object_option", id: 47149, x: 3361, y: 10273, clickType: 1 }]);
  for (let i = 0; i < 12 && at(f)[1] > 9000; i++) h.tick(f);
  assert.ok(at(f)[1] < 9000, "out in the Wilderness");
  assert.deepEqual(played(f), [CLIMBING_LOOP, RESET]);
  assert.equal(f.animations[1].tick - f.animations[0].tick, 1, "3338: ticks 1124 and 1125");
});

/** Plays on, continuing every line, until `done()`. */
async function until(f, done, what, limit = 400) {
  for (let i = 0; i < limit && !done(); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(done(), what);
}
/** The tick `id` was played and the one its reset came on, with nothing between them. */
function ended(f, id) {
  const from = f.animations.findLastIndex((entry) => entry.id === id);
  assert.ok(from >= 0, `${id} played: ${JSON.stringify(f.animations)}`);
  assert.ok([-1, RESET].includes(f.animations[from + 1]?.id), JSON.stringify(f.animations.slice(from)));
  return f.animations[from + 1].tick - f.animations[from].tick;
}

test("Song of the Elves' clue is dug up in six ticks", (t) => {
  const { CLUE_SCROLL_2, SPADE } = h.core.ItemIdentifiers;
  const f = actor(t, { at: [2225, 3133, 0], items: [SPADE, CLUE_SCROLL_2], attributes: { "quest.song_of_the_elves.meilyr-clue": 1 } });
  h.QuestRuntime.questNamed("Song of the Elves").setStage(f.player, 170);
  h.PM.emitItemAction({ player: f.player, item: f.player.getInventory().getItems()[0], itemId: SPADE, slot: 0, option: "Dig",
    clickType: h.core.CacheDefinitions.getItem(SPADE).inventoryActions.indexOf("Dig") + 1, interfaceId: h.core.Inventory.INTERFACE_ID, handled: false });
  assert.ok(f.messages.some(({ text }) => text.startsWith("You dig up a clue scroll pointing to Zul-Andra")), JSON.stringify(f.messages));
  h.ticks(f, 8);
  assert.equal(ended(f, 831), 6, "rsprox 370, revision 231: ticks 112 and 118");
});

test("pruning a diseased tree ends three ticks in, unless the player has begun something else", (t) => {
  const Data = require("../plugins/skills/farming/Data.Farming"), Model = require("../plugins/skills/farming/Model.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const patch = Data.CACHE.patches.find((entry) => entry.type === "TREE");
  for (const [next, animations] of [[null, [2275, RESET]], [EAT, [2275, EAT]]]) {
    const f = actor(t, { items: [Data.itemId("Secateurs")] });
    const farm = Patches.farmFor(f.player);
    farm.patches[Data.patchKey(patch)] = { ...Model.emptyPatch(Date.now(), farm), crop: "OAK", status: "diseased", stage: 1, nextAt: Date.now() + 3600000 };
    t.mock.method(Math, "random", () => 0.99);
    assert.equal(Patches.cure(f.player, patch), true, JSON.stringify(f.messages));
    h.tick(f);
    if (next) play(f, next);
    h.ticks(f, 5);
    assert.deepEqual(played(f), animations);
    if (!next) assert.equal(ended(f, 2275), 3, "ours: as live ends it at the Garden of Death's vines (garden-of-death-vines.test.cjs)");
    t.mock.restoreAll();
  }
});

test("The Blood Moon Rises: Ivan's teleport ends as the player lands in the hideout", (t) => {
  const api = h.PM.createApi("held-pose-hideout");
  const Scenes = require("../plugins/quests/QuestScenes").createQuestScenes(api);
  let over = false;
  const defence = require("../plugins/quests/bmr/HideoutDefense.TheBloodMoonRises")({
    api, Scenes, stage: () => 1, hideoutStage: 1, speech() {}, done: () => { over = true; },
  });
  const f = actor(t);
  const { runs, FIGHT } = defence;
  assert.equal(defence.depart(f.player), true);
  h.ticks(f, 3);
  assert.equal(defence.speechEnded(f.player), true);
  h.ticks(f, 7);
  const run = runs.get(f.player);
  assert.equal(run.phase, "fight");
  run.next = FIGHT.attackers.length; // nobody comes: straight to the end of the spell
  run.start = h.core.World.getProcessCycle() - FIGHT.doneAt + 1;
  for (let i = 0; i < 10 && !over; i++) h.tick(f);
  assert.ok(over, "back in the hideout");
  assert.equal(ended(f, 14425), 2);
});

const DTTD = { bits: "quest.death_to_the_dorgeshuun.bits", guards: "quest.death_to_the_dorgeshuun.guards", listen: 4195, getUp: 4191 };
function dorgeshuun(t, stage, at, attributes) {
  const f = actor(t, { at, attributes });
  h.QuestRuntime.questNamed("Death to the Dorgeshuun").setStage(f.player, stage);
  return f;
}

test("Death to the Dorgeshuun: the player who listened at the meeting's doors stands up again", async (t) => {
  const f = dorgeshuun(t, 10, LUMBRIDGE, { [DTTD.bits]: 0 });
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.ZANIK_8, [3223, 3218, 0]));
  await until(f, () => f.animations.some(({ id }) => id === DTTD.listen), "listening");
  await until(f, () => at(f)[1] === LUMBRIDGE[1], "back where the player was");
  h.tick(f);
  ended(f, DTTD.listen);
});

test("Death to the Dorgeshuun: caught listening at the meeting room's doors, the player wakes in the cell standing", async (t) => {
  const { ObjectIdentifiers: O, Location, GameObject, ObjectDefinition } = h.core;
  const f = dorgeshuun(t, 5, [3166, 9621, 0], { [DTTD.bits]: 0, [DTTD.guards]: 5 });
  const click = (id) => {
    const object = new GameObject(id, new Location(...at(f)), 10, 0, null);
    return h.PM.emitObjectInteraction({ player: f.player, object, objectId: id, location: object.getLocation(),
      definition: ObjectDefinition.forId(id), option: "Open", clickType: 1, handled: false });
  };
  h.ticks(f, 2);
  click(O.TRAPDOOR_66);
  h.ticks(f, 4);
  assert.notDeepEqual(at(f), [3166, 9621, 0], `down the trapdoor: ${JSON.stringify(f.messages.slice(-2))} ${JSON.stringify(h.shown(f))}`);
  click(O.LARGE_DOOR_51);
  await until(f, () => f.animations.some(({ id }) => id === DTTD.listen), "listening");
  await until(f, () => f.animations.at(-1).id !== DTTD.listen, "in the cell");
  ended(f, DTTD.listen);
  assert.ok(at(f)[1] > 9600, `back in the base, in the cell: ${at(f)}`);
  await until(f, () => f.animations.at(-1).id === DTTD.getUp, "off the floor");
});
