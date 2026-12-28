// Run after `yarn build`: node --test tests/story-varbits-great-brain-robbery.test.cjs
//
// The Great Brain Robbery's side varbits and the steps they belong to, on a real player: what the Quest Helper guide
// (TheGreatBrainRobbery) reads to know which step comes next, and what the map's multilocs show for it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { diver, throughDoor: door, confront, tile } = require("./helpers/great-brain-robbery.cjs")(h);

const MAIN = 980; // varp
const V = { intro: 3383, flood: 3384, words: 3387, wall: 3404, operation: 3408, lampUsed: 3409, steps: 3385, prayers: 3386, fenk: 3388, doorMessage: 3389, crate: 3390, harmlessCrate: 3391, cats: 3392,
  clamp: 3396, tongs: 3397, hammer: 3398, jars: 3399, staples: 3400, statue: 3401, monks: 3407, wallbreaker: 3410 };
const Q = "quest.great_brain_robbery.";
const DOOR = 22119;
const OUTSIDE = [3804, 2844, 0];
let I, N;

before(async () => {
  h.key = "great_brain_robbery";
  await h.setup([[3550, 3554], [3785, 9225], [3805, 2844], [3681, 2963]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(() => h.teardown());

const login = (f) => {
  h.QuestRuntime.sendQuestVarps({ player: f.player });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
};
function actor(t, options) {
  const f = diver(t, { at: OUTSIDE, ...options });
  login(f);
  h.ticks(f, 2);
  return f;
}
const varbit = (f, name) => f.player.getPacketSender().getVarbit(V[name]) || 0;
const main = (f) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === MAIN).at(-1)?.args[1];
/** The values the client has that are not 0. */
const story = (f) => Object.fromEntries(Object.keys(V).map((name) => [name, varbit(f, name)]).filter(([, value]) => value !== 0));
const amount = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, id, count = 1) => f.player.getInventory().add(new h.core.Item(id, count), false);
const shown = (f, id) => h.core.ObjectDefinition.forPlayer(id, f.player)?.id;
const heard = (f) => [...f.messages.map((m) => String(m.text)), ...f.said.map((s) => s.text)].join("\n");
function use(f, itemId, id, [x, y, z]) {
  const location = new h.core.Location(x, y, z);
  const event = { player: f.player, itemId, objectId: id, location, object: new h.core.GameObject(id, location, 10, 0, null),
    definition: h.core.ObjectDefinition.forPlayer(id, f.player), handled: false };
  h.PM.emitItemOnObject(event);
  return event;
}
const queued = (id, f) => [...h.core.World.getAddNPCQueue(), ...h.core.World.getNpcs()]
  .filter((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const at = (f) => { const p = f.player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };

test("a login sends every value the saved progress comes to, old saves too", (t) => {
  const f = actor(t, { stage: 0 });
  const spied = { intro: 2, statue: 2 }, prayed = { ...spied, prayers: 1 };
  const shipped = { ...prayed, fenk: 5, harmlessCrate: 1, cats: 10 };
  const operated = { ...shipped, operation: 1, monks: 1, clamp: 1, tongs: 1, hammer: 1, jars: 3, staples: 30 };
  // RSProx 20261225T122747-4522a0d: 10 (tick 1158), 20 (1303), 30 (1380), 50 (1627), 60 (1656), 70 (2691), 80 (2976 with
  // the doctor's list), 90 (3393 with all of it), 100 (3403), 110 (3431), 120 (3619) and 130 (3670).
  const cases = [
    [1, 10, { intro: 2 }],
    [2, 20, spied],
    [3, 30, spied],
    [4, 30, spied],
    [5, 40, spied],
    [6, 50, prayed],
    [7, 60, prayed],
    [8, 60, { ...prayed, fenk: 2 }],
    [9, 60, { ...prayed, fenk: 3, crate: 1 }],
    [10, 60, { ...prayed, fenk: 4, crate: 2 }],
    [11, 60, { ...prayed, fenk: 4, crate: 3 }],
    [12, 60, { ...prayed, fenk: 4, crate: 4, cats: 10 }],
    [13, 60, { ...prayed, fenk: 5, crate: 5, cats: 10 }],
    [14, 70, shipped],
    [15, 70, shipped],
    [16, 80, shipped],
    [17, 100, operated],
    [18, 110, operated],
    [19, 120, { ...operated, wall: 2, wallbreaker: 1 }],
  ];
  for (const [stage, value, expected] of cases) {
    h.quest().setStage(f.player, stage);
    assert.deepEqual([main(f), story(f)], [value, expected], `at the change to stage ${stage}`);
    for (const id of Object.values(V)) f.player.getPacketSender().sendVarbit(id, id % 2);
    login(f);
    assert.deepEqual([main(f), story(f)], [value, expected], `at a login at stage ${stage}`);
  }
  // rsprox 3311: a finished account's two whole varps, less brain_lamp_used.
  f.player.setAttribute(`${Q}stairs-fixed`, true);
  h.quest().setStage(f.player, 20);
  assert.equal(main(f), 130);
  assert.deepEqual(story(f), { steps: 1, prayers: 1, fenk: 5, doorMessage: 1, harmlessCrate: 1, statue: 2, monks: 1, wall: 2 });
});

test("reading the prayer book is the guide's step on from stage 4", async (t) => {
  const f = actor(t, { stage: 4, items: [I.PRAYER_BOOK_2] });
  assert.equal(varbit(f, "prayers"), 0);
  const slot = f.player.getInventory().getSlotForItemId(I.PRAYER_BOOK_2);
  await h.dispatch(f, { type: "inventory_action", itemId: I.PRAYER_BOOK_2, slot, widgetId: 3214, option: "Read" });
  assert.equal(varbit(f, "prayers"), 1);
});

test("the crate is the map's own and one use puts every cat held in it", async (t) => {
  const tile = [3550, 3554, 2];
  const f = actor(t, { stage: 11, at: [3550, 3553, 2] });
  assert.equal(shown(f, 22489), 22454);
  for (let i = 0; i < 4; i++) give(f, I.WOODEN_CAT);
  assert.equal(use(f, I.WOODEN_CAT, 22489, tile).handled, true);
  assert.deepEqual([varbit(f, "cats"), amount(f, I.WOODEN_CAT), h.stage(f)], [4, 0, 11]);
  f.player.getDialogueManager().reset();
  for (let i = 0; i < 8; i++) give(f, I.WOODEN_CAT);
  await h.converse(f, () => h.dispatch(f, { type: "object_option", id: 22489, x: tile[0], y: tile[1], clickType: 1 }));
  assert.deepEqual([varbit(f, "cats"), amount(f, I.WOODEN_CAT), h.stage(f), shown(f, 22489)], [10, 2, 12, 22455]);
});

test("the ship's deck has a tinderbox that comes back (rsprox 231/03032)", () => {
  const found = h.core.World.getItems().filter((item) => item.getItem().getId() === I.TINDERBOX_3
    && item.getPosition().getX() === 3806 && item.getPosition().getY() === 2873 && item.getPosition().getZ() === 1);
  assert.deepEqual(found.map((item) => item.respawns()), [true]);
});

test("the tinderbox from the ship's deck lights the fuse at the door", async (t) => {
  const f = actor(t, { stage: 15, items: [I.KEG_2, I.FUSE_2, I.TINDERBOX_3] });
  for (const [itemId, ticks] of [[I.KEG_2, 4], [I.FUSE_2, 12]]) {
    await h.converse(f, () => { use(f, itemId, DOOR, [3805, 2844, 0]); h.ticks(f, ticks); });
  }
  await h.converse(f, async () => { use(f, I.TINDERBOX_3, 22492, [3803, 2844, 0]); h.tick(f); });
  h.ticks(f, 14);
  assert.equal(h.stage(f), 16, heard(f));
  assert.equal(amount(f, I.TINDERBOX_3), 1);
});

test("the doctor's list moves the guide on, and he takes the implements as they come", async (t) => {
  const f = actor(t, { stage: 15, at: [3785, 9225, 0], items: [I.HAMMER] });
  const doctor = h.spawn(f, N.DR_FENKENSTRAIN, [3786, 9225, 0]);
  const talk = async () => { const said = await h.converse(f, () => h.talk(f, doctor)); return said.join("\n"); };
  await talk();
  assert.deepEqual([main(f), amount(f, I.HAMMER)], [80, 1], "his list first");
  h.quest().setStage(f.player, 16);
  give(f, I.SKULL_STAPLE, 12);
  give(f, I.BELL_JAR);
  const said = await talk();
  for (const line of [/I have a hammer for you/, /some skull staples/, /I have a bell jar for you/]) assert.match(said, line);
  assert.doesNotMatch(said, /some bell jars|cranial clamp for you/);
  const given = () => ["clamp", "tongs", "hammer", "jars", "staples"].map((name) => varbit(f, name));
  assert.deepEqual(given(), [0, 0, 1, 1, 12]);
  assert.deepEqual([I.HAMMER, I.SKULL_STAPLE, I.BELL_JAR].map((id) => amount(f, id)), [0, 0, 0]);
  for (const id of Object.values(V)) f.player.getPacketSender().sendVarbit(id, 0);
  login(f);
  assert.deepEqual(given(), [0, 0, 1, 1, 12], "kept over a login");
  give(f, I.SKULL_STAPLE, 20);
  give(f, I.BELL_JAR, 1);
  give(f, I.BELL_JAR, 1);
  give(f, I.CRANIAL_CLAMP);
  await talk();
  assert.deepEqual([...given(), amount(f, I.SKULL_STAPLE), h.stage(f)], [1, 0, 1, 3, 30, 2, 16]);
  give(f, I.BRAIN_TONGS);
  const last = await talk();
  h.ticks(f, 8); // the operation
  assert.equal(h.stage(f), 17, last);
  assert.deepEqual([main(f), varbit(f, "monks"), ...given()], [100, 1, 1, 1, 1, 3, 30], "he keeps them until the quest is over");
});

test("the fight is in the player's own monastery, which waits for them while the Barrelchest is out", async (t) => {
  const f = actor(t, { stage: 18, items: [I.FUSE_2] });
  await door(f);
  const area = f.player.getPrivateArea();
  assert.equal(area?.usesTemplateMap(), true, "an instance for the guide");
  assert.equal(amount(f, I.FUSE_2), 1, "walking in is no teleport off the island");
  const inside = area.toMap(f.player.getLocation());
  assert.deepEqual([inside.getX(), inside.getY()], [3806, 2844]);
  const [migor] = queued(547, f);
  assert.ok(migor?.getPrivateArea() === area, "Mi-Gor inside");
  await confront(f);
  const [boss] = queued(600, f);
  assert.ok(boss?.getPrivateArea() === area, "the Barrelchest inside");
  assert.equal(varbit(f, "wallbreaker"), 1);

  const grave = { player: f.player, tile: null };
  h.PM.emitCustomEvent("gravestones:grave-location", grave);
  assert.deepEqual(grave.tile, { x: 3804, y: 2844, z: 0 });
  await door(f);
  assert.deepEqual([at(f), f.player.getPrivateArea() ?? null, area.isDestroyed()], [OUTSIDE, null, false]);
  await door(f);
  assert.ok(f.player.getPrivateArea() === area, "back to the same fight");
  assert.equal(queued(600, f).length, 1);

  h.PM.emitNpcDeath({ npc: boss, npcId: 600, killer: f.player, player: f.player, location: boss.getLocation() });
  assert.deepEqual([h.stage(f), main(f), varbit(f, "wallbreaker")], [19, 120, 1]);
  const anchor = [...h.core.World.getItems()].find((item) => item.getPrivateArea?.() === area);
  assert.equal(anchor?.getItem().getId(), I.BARRELCHEST_ANCHOR_2, "the anchor lies in the instance");
  await door(f);
  assert.deepEqual([at(f), area.isDestroyed()], [OUTSIDE, true]);
});

test("the ladder from the tunnel leads to the same fight", async (t) => {
  const f = actor(t, { stage: 18, at: [3830, 9254, 0] });
  const climb = async (id, x, y) => {
    const own = f.player.getPrivateArea()?.fromMap(new h.core.Location(x, y, 0));
    await h.dispatch(f, { type: "object_option", id, x: own?.getX() ?? x, y: own?.getY() ?? y, clickType: 1 });
    h.ticks(f, 6);
  };
  await climb(22372, 3831, 9254);
  const area = f.player.getPrivateArea();
  assert.equal(area?.usesTemplateMap(), true, "up into the instance");
  const [migor] = queued(547, f);
  assert.ok(migor?.getPrivateArea() === area, "Mi-Gor inside");
  f.player.moveTo(area.fromMap(tile(3812, 2844))); // round by the library's doors
  f.player.setNeedsPlacement(false);
  await confront(f);
  await climb(22164, 3819, 2843);
  assert.deepEqual([at(f)[1] > 9000, f.player.getPrivateArea() ?? null, area.isDestroyed()], [true, null, false]);
  await climb(22372, 3831, 9254);
  assert.ok(f.player.getPrivateArea() === area, "back to the same fight");
  assert.equal(queued(600, f).length, 1);
});
test("a logout in the fight ends it before the door", async (t) => {
  const f = actor(t, { stage: 18 });
  await door(f);
  const area = f.player.getPrivateArea();
  assert.ok(area);
  assert.equal(f.player.getAttribute(`${Q}in-monastery`), true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([at(f), area.isDestroyed(), f.player.getAttribute(`${Q}in-monastery`)], [OUTSIDE, true, false]);
  // A world that went down saved them in the copy.
  f.player.setAttribute(`${Q}in-monastery`, true);
  f.player.setLocation(new h.core.Location(8260, 1630, 0));
  login(f);
  assert.deepEqual(at(f), OUTSIDE);
});
