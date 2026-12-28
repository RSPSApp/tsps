// Run after `yarn build`: node --test tests/writings-on-the-wall-capture.test.cjs
//
// The scenes of The Writing's on the Wall with everybody really walking: a real Player, the real plugins and map, clicks
// as packets. writings-on-the-wall.test.cjs has its walkers arrive at once, so it can't see one kept out by a door. Tiles
// and ticks are those of a live playthrough (RSProx, revision 243).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");

h.key = "writings_on_the_wall";
const FLAGS = "writings-on-the-wall:";
const BETTY = 16850, HUDSON = 16861;
const HIDEOUT_BLOOD = 63327, HIDEOUT_MESSAGE = 989;
const LOBSTER = 379, AMULET_OF_SIGHT = 34762;

before(() => h.setup([[1785, 3520], [1749, 9933], [1787, 3780], [1754, 3780], [1616, 3581], [1623, 9940], [3222, 3218]], { definitions: true }));
after(h.teardown);

// The player's own NPCs take their steps as the world's do.
h.tick = (f) => {
  h.worldTick(f);
  for (const npc of h.core.World.getNpcs()) if (npc?.getOwner?.() === f.player) npc.process();
};

function actor(t, stage, at, { flags = {}, items = [] } = {}) {
  const f = h.actor(t, { stage, at: [...at, 0], items, done: [], attributes: { [`${FLAGS}stage-v2`]: true, [`${FLAGS}flags`]: flags } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  return f;
}
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const own = (f, matches) => [...h.core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && matches(npc));
const inScene = (f) => f.player.getArea()?.constructor.name === "QuestScene";
const has = (f, id) => f.player.getInventory().getAmount(id);

/** Ticks on, continuing whatever is said, until `done`. */
async function playUntil(f, done, seen = () => {}, limit = 90) {
  for (let i = 0; i < limit; i++) {
    seen();
    if (done()) return;
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`not reached in ${limit} ticks; at ${tileOf(f.player)}, stage ${h.stage(f)}`);
}

/** Eats the lobster, as a click on it in the pack: it closes the chatbox. */
async function eat(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === LOBSTER);
  await f.connection.dispatch([{ type: "widget_action", groupId: 149, childId: 0, widgetId: 149 << 16, buttonNum: 2, opId: 2, slot, itemId: LOBSTER }]);
  h.tick(f);
}

const ELEMENTARY = 897;
const playing = (f) => f.player.getSession().lastMusicTrack;

// rsprox 243/923220 and 243/923503: a tile the song was heard on, with the first and the last stage it was heard at there.
const CRIME_SCENES = [
  ["Land's End", [1510, 3418, 0], 4, 6],
  ["the uncle's house", [1782, 3516, 0], 16, 20],
  ["Jensen's first floor", [1755, 3779, 1], 28, 32],
  ["Jensen's top floor", [1756, 3775, 2], 28, 32],
  ["Edwards' house", [1448, 3636, 0], 36, 40],
  ["the hideout", [1623, 9933, 0], 42, 42],
];
for (const [name, tile, from, until] of CRIME_SCENES) {
  test(`Elementary plays at ${name} while it is investigated, and again on coming back`, async (t) => {
    const f = actor(t, from, tile.slice(0, 2));
    const to = (at) => { f.player.moveTo(new h.core.Location(...at)); h.ticks(f, 3); };
    for (const stage of [from, until]) {
      h.quest().setStage(f.player, stage);
      to(tile);
      assert.equal(playing(f), ELEMENTARY, `stage ${stage}`);
      to([3222, 3218, 0]);
      assert.notEqual(playing(f), ELEMENTARY, "not in Lumbridge");
    }
    for (const stage of [from - 2, until + 2]) {
      h.quest().setStage(f.player, stage);
      to(tile);
      assert.notEqual(playing(f), ELEMENTARY, `stage ${stage}: the place's own music`);
      to([3222, 3218, 0]);
    }
  });
}

test("Elementary waits until Hudson's leave has been read (rsprox 243/923220 ticks 210-215)", async (t) => {
  const f = actor(t, 2, [1520, 3438]);
  await h.talk(f, own(f, (npc) => npc.getId() === HUDSON));
  for (let i = 0; i < 20 && h.stage(f) === 2; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 4);
  h.ticks(f, 3);
  assert.ok(h.shown(f)?.text.startsWith("Hmm... Well"), h.shown(f)?.text);
  assert.notEqual(playing(f), ELEMENTARY);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(playing(f), ELEMENTARY);
});

test("Elementary keeps playing through a later talk when Hudson's last line was walked away from", async (t) => {
  const f = actor(t, 2, [1520, 3438]);
  const hudson = own(f, (npc) => npc.getId() === HUDSON);
  await h.talk(f, hudson);
  for (let i = 0; i < 20 && h.stage(f) === 2; i++) await h.continueLine(f);
  h.ticks(f, 3);
  f.player.getDialogueManager().reset(); // what a walk away does
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(playing(f), ELEMENTARY);
  await h.talk(f, hudson);
  h.ticks(f, 3);
  assert.ok(h.shown(f), "a second talk is open");
  assert.equal(playing(f), ELEMENTARY);
});

const DOORS = [
  { name: "front", door: [50800, [1785, 3520]], from: [1784, 3523], through: [[1785, 3520], [1785, 3521]] },
  { name: "back", door: [50801, [1788, 3527]], from: [1787, 3524], through: [[1788, 3527], [1788, 3526]] },
];
for (const { name, door, from, through } of DOORS) {
  test(`Betty walks in through the ${name} door and down the ladder, and the player follows`, async (t) => {
    const f = actor(t, 14, from, { flags: { foundWindow: 1 } });
    await h.dispatch(f, { type: "object_option", id: door[0], x: door[1][0], y: door[1][1], clickType: 1 });
    const walked = [];
    await playUntil(f, () => h.stage(f) === 16, () => {
      const betty = own(f, (npc) => npc.__questSceneOwner === f.player);
      if (betty && String(walked.at(-1)) !== String(tileOf(betty))) walked.push(tileOf(betty));
    });
    const doorway = walked.findIndex((tile) => String(tile) === String(through[0]));
    assert.ok(doorway >= 0, `she stands in the doorway: ${JSON.stringify(walked)}`);
    assert.deepEqual(walked.slice(doorway, doorway + 2), through, "and comes in through it");
    assert.deepEqual(walked.at(-1), [1788, 3521], "to the foot of the ladder");
    const opened = f.calls.find((call) => call.name === "sendSoundEffect" && call.args[0] === 62)?.tick;
    assert.ok(opened, "the door is heard opening");
    assert.ok(f.said[0].tick - opened <= 6, `she speaks as she is in, not after a wait: ${f.said[0].tick - opened} ticks`);
    assert.deepEqual(tileOf(f.player), [1788, 3521]);
  });
}

test("food is not eaten in a scene, and the scene plays on", async (t) => {
  const f = actor(t, 14, [1784, 3523], { flags: { foundWindow: 1 }, items: [LOBSTER] });
  await h.dispatch(f, { type: "object_option", id: 50800, x: 1785, y: 3520, clickType: 1 });
  await playUntil(f, () => h.shown(f)?.text.startsWith("Maybe he's downstairs"));
  await eat(f);
  assert.equal(has(f, LOBSTER), 1);
  assert.ok(inScene(f));
  await playUntil(f, () => h.stage(f) === 16);
});

test("the quest is completed once Hudson has gone, whatever closes the last box", async (t) => {
  const f = actor(t, 44, [1616, 3581], { items: [LOBSTER] });
  await h.talk(f, own(f, (npc) => npc.getId() === HUDSON));
  await playUntil(f, () => h.stage(f) === 46);
  h.ticks(f, 4);
  assert.equal(h.shown(f)?.text, "Sergeant Hudson departs.");
  await eat(f);
  h.ticks(f, 4);
  assert.equal(h.stage(f), 48);
  h.ticks(f, 10);
  assert.equal(has(f, AMULET_OF_SIGHT), 1, "rewarded once");
});

async function readMessage(t) {
  const f = actor(t, 42, [1625, 9942]);
  await h.dispatch(f, { type: "object_option", id: HIDEOUT_BLOOD, x: 1625, y: 9942, clickType: 1 });
  h.ticks(f, 4);
  assert.equal(f.player.getInterfaceId(), HIDEOUT_MESSAGE, "the message on the wall is up");
  return f;
}

test("closing the message in the hideout starts the finale", async (t) => {
  const f = await readMessage(t);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.ok(inScene(f));
});

for (const [how, leave] of [
  ["a teleport", (f) => TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), TeleportType.NORMAL, false)],
  ["a death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
]) {
  test(`${how} with the message open does not start the finale`, async (t) => {
    const f = await readMessage(t);
    leave(f);
    for (let i = 0; i < 15; i++) {
      h.tick(f);
      assert.equal(inScene(f), false, `tick ${i + 1}`);
    }
    assert.equal(h.stage(f), 42, "it is there to be read again");
    assert.notDeepEqual(tileOf(f.player), [1625, 9942]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("a death on the way to Port Piscarilius is not followed by the rest of the journey", async (t) => {
  const f = actor(t, 20, [1749, 9933], { flags: { hosidiusNotify: 1 } });
  await h.talk(f, own(f, (npc) => npc.getId() === BETTY));
  for (let i = 0; i < 20 && !f.player.getMovementQueue().isMovementBlocked(); i++) {
    const current = f.player.getDialogueManager().getCurrent?.();
    if (current instanceof h.core.OptionDialogue) {
      f.player.getDialogueManager().handleOption(current.getOptions().indexOf("Let's get going.") + 1);
      h.tick(f);
    } else if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(f.player.getMovementQueue().isMovementBlocked(), "on the way");
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 20);
  assert.ok(f.player.getHitpoints() > 0, "back on their feet");
  assert.equal(h.stage(f), 20, "Betty is still to be left with");
  assert.deepEqual(tileOf(f.player), [3222, 3218], "where the dead come back, and nowhere else");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
