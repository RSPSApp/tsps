"use strict";

/**
 * The Path of Glouphrie: the final scene starts by itself after the last warped terrorbird and plays in the player's own copy
 * of the guards' room (rsprox 226/1694 ticks 4254 to 4399, 243/970523 ticks 6284 to 6489). The heavy door starts it again.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const BIRDS = [12499, 12500, 12501], GUARD_21 = 12482, GUARD_72 = 12483, HAZELMERE = 12473;
const CUTSCENE = 542, MINIMAP = 6719, POG = 15288;
const FIGHT_AT = [1512, 4318, 1], BY_DOOR = [1520, 4319, 1], ROOM_AT = [1392, 4383, 1], STUCK_AT = [1386, 4383, 1], HOUSE = [2677, 3086, 1];
const EXIT = "the-path-of-glouphrie:scene-exit";
const FIRST_LINE = "So, how did you get this ropey old job then, Seventy Two?";
const LAMPS = [28587, 28588, 28589, 28590];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[1507, 4319], [1392, 4383], [2677, 3086]], { definitions: true }));
after(() => h.teardown());

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const cast = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getRealId?.() === id && npc.getOwner?.() === f.player && npc.isRegistered());
const facing = (f) => { const way = f.player.getFacingDirection(); return [way.getX(), way.getY()]; };
const EAST = [1, 0], WEST = [-1, 0];
const inCopy = (f) => Boolean(f.player.getPrivateArea());
/** A mobile's tile, on the map's own tiles also in the copy. */
function where(mobile) {
  const at = mobile.getLocation(), area = mobile.getPrivateArea?.();
  const tile = area?.toSource ? area.toSource(at) : at;
  return [tile.getX(), tile.getY(), tile.getZ()];
}
const tick = (f, count = 1) => {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const id of [GUARD_21, GUARD_72]) cast(f, id)?.getMovementQueue().process();
  }
};
function until(f, text, limit = 25) {
  for (let i = 0; i < limit && h.shown(f)?.text !== text; i++) tick(f);
  assert.equal(h.shown(f)?.text, text);
}
/** Continues every line until `text` is up. */
async function playTo(f, text) {
  for (let i = 0; i < 400 && h.shown(f)?.text !== text; i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else tick(f);
  }
  assert.equal(h.shown(f)?.text, text);
}
function watchCamera(f) {
  const sender = f.player.getPacketSender();
  f.shots = [];
  for (const [name, kind] of [["sendCameraMoveTo", "move"], ["sendCameraLookAt", "look"]]) {
    const real = sender[name].bind(sender);
    sender[name] = (x, y, height, ...rest) => {
      const area = f.player.getPrivateArea();
      const at = area ? area.toSource(new h.core.Location(x, y, 0)) : new h.core.Location(x, y, 0);
      f.shots.push([f.tick, kind, at.getX(), at.getY(), height]);
      return real(x, y, height, ...rest);
    };
  }
}
/** The fight, with its three birds dead on tick `f.dead`. */
function winFight(t) {
  const f = h.actor(t, { stage: 44, at: FIGHT_AT });
  tick(f, 2);
  watchCamera(f);
  const birds = [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && BIRDS.includes(npc.getId()));
  assert.equal(birds.length, 3);
  for (const npc of birds) h.PM.emitNpcDeath({ npc, killer: f.player });
  f.player.setPositionToFace(new h.core.Location(FIGHT_AT[0] - 5, FIGHT_AT[1], 1)); // the last bird died west of them
  f.dead = f.tick;
  return f;
}
function released(f) {
  assert.deepEqual([inCopy(f), varbit(f, CUTSCENE), varbit(f, MINIMAP), f.player.getMovementQueue().isMovementBlocked()], [false, 0, 0, false]);
  assert.deepEqual([GUARD_21, GUARD_72, HAZELMERE].map((id) => Boolean(cast(f, id))), [false, false, false]);
  assert.equal(f.player.getAttribute(EXIT) ?? null, null);
}
async function clickDoor(f) {
  f.player.moveTo(new h.core.Location(...BY_DOOR));
  tick(f);
  await h.dispatch(f, { type: "object_option", id: 49909, x: 1521, y: 4319, clickType: 1 });
}

test("the scene starts by itself after the last bird, in a copy of the guards' room", (t) => {
  const f = winFight(t);
  assert.equal(varbit(f, POG), 46);
  tick(f); // 4255
  assert.deepEqual([inCopy(f), f.player.getMovementQueue().isMovementBlocked()], [false, true]);
  assert.deepEqual(facing(f), WEST);
  tick(f, 2); // 4257
  assert.deepEqual([inCopy(f), varbit(f, CUTSCENE), varbit(f, MINIMAP)], [true, 1, 2]);
  assert.deepEqual([where(f.player), where(cast(f, GUARD_21)), where(cast(f, GUARD_72))], [ROOM_AT, [1398, 4383, 1], [1396, 4384, 1]]);
  assert.deepEqual(facing(f), EAST, "turned to the guards");
  assert.deepEqual(f.player.getAttribute(EXIT), FIGHT_AT, "a server stop comes back to the chamber");
  until(f, FIRST_LINE);
  assert.equal(f.tick - f.dead, 7, "4254 to 4261");
  assert.deepEqual(f.shots, [[f.dead + 4, "move", 1392, 4381, 420], [f.dead + 4, "look", 1402, 4386, 220]]);
});

test("played to its end: the guards, the tar, Hazelmere and the reward at his house", async (t) => {
  const f = winFight(t);
  await playTo(f, "Press the red button! Quickly!");
  assert.deepEqual([GUARD_21, GUARD_72].map((id) => cast(f, id).getNpcTransformationId()), [12484, 12485]);
  await playTo(f, "I'm not panicking, you're panicking! Press the red button!");
  let from = f.tick + 1; // the continue's own tick
  await h.continueLine(f);
  until(f, "This might be a problem...");
  assert.equal(f.tick - from, 5, "4282 to 4287");
  assert.deepEqual(where(cast(f, GUARD_21)), [1399, 4382, 1]);
  await playTo(f, "Oh good. Now I'm stuck!");
  assert.deepEqual(where(f.player), STUCK_AT);
  assert.deepEqual(facing(f), WEST);
  assert.ok(f.animations.some(({ id }) => id === 10440), "stuck in the tar");
  await playTo(f, "Pull yourself together! We haven't got much time.");
  assert.deepEqual(where(cast(f, HAZELMERE)), [1385, 4383, 1]);
  assert.deepEqual(f.shots.filter(([, kind]) => kind === "move").map(([, , ...at]) => at),
    [[1392, 4381, 420], [1390, 4383, 700], [1395, 4383, 500], [1389, 4389, 300], [1387, 4389, 400]]);
  await playTo(f, "Nothing you need to worry about now. We need to get out of here.");
  assert.equal(h.stage(f), 46);
  from = f.tick + 1;
  await h.continueLine(f);
  while (h.stage(f) === 46 && f.tick < from + 20) tick(f);
  assert.deepEqual([f.tick - from, inCopy(f)], [5, true], "4361 to 4366");
  while (inCopy(f) && f.tick < from + 20) tick(f);
  assert.deepEqual([f.tick - from, where(f.player)], [9, HOUSE], "4370");
  assert.deepEqual(facing(f), EAST, "turned to Hazelmere");
  until(f, "Phew, that was a close one! Thanks for saving me.");
  assert.equal(f.tick - from, 13, "4374");
  released(f);
  await playTo(f, "Now, I'm sure you have more important matters to attend to than chatting to a cranky old gnome. Take these and be on your way.");
  assert.equal(h.stage(f), 48);
  await h.continueLine(f);
  tick(f, 2);
  assert.equal(h.stage(f), 50);
  assert.deepEqual(LAMPS.map((id) => f.player.getInventory().getAmount(id)), [1, 1, 1, 1]);
});

test("a logout mid-scene is saved in the chamber, and the heavy door starts the scene again", async (t) => {
  const f = winFight(t);
  await playTo(f, "Yup, that's a problem!");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  assert.deepEqual([where(f.player), h.stage(f)], [FIGHT_AT, 46]);
  released(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  tick(f, 10);
  assert.equal(inCopy(f), false, "it does not start by itself then");
  assert.match(h.quest().buildJournal(f.player, h.quest()).join(" "), /heavy door/);
  await clickDoor(f);
  until(f, FIRST_LINE);
  assert.deepEqual([inCopy(f), where(f.player)], [true, ROOM_AT]);
});

test("a player saved inside the copy comes back in the chamber", (t) => {
  const f = h.actor(t, { stage: 46, at: [6400, 6400, 1], attributes: { [EXIT]: FIGHT_AT } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(where(f.player), FIGHT_AT);
  released(f);
});

test("death mid-scene ends it where the player respawns; teleports are refused", async (t) => {
  const f = winFight(t);
  await playTo(f, "What for?");
  await refusesTeleports(f, tick);
  assert.equal(inCopy(f), true);
  f.player.setHitpoints(0);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  tick(f, 5);
  f.player.setHitpoints(10);
  released(f);
  assert.deepEqual([where(f.player), h.stage(f)], [[3222, 3218, 0], 46]);
});

test("a player who is gone or dead the tick after the last bird has the door instead", (t) => {
  for (const leave of [(f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)), (f) => f.player.setHitpoints(0)]) {
    const f = winFight(t);
    leave(f);
    tick(f, 8);
    assert.deepEqual([inCopy(f), varbit(f, CUTSCENE) ?? 0, h.stage(f)], [false, 0, 46]);
    f.player.setHitpoints(10);
  }
});

test("a player who left during Hazelmere's last words hears them from him again", async (t) => {
  const f = h.actor(t, { stage: 48, at: HOUSE });
  const journal = () => h.quest().buildJournal(f.player, h.quest()).join(" ");
  assert.match(journal(), /Hazelmere.* at his house/);
  assert.doesNotMatch(journal(), /heavy door/);
  const hazelmere = h.spawn(f, 1422, [2678, 3086, 1]);
  await h.talk(f, hazelmere);
  assert.equal(h.shown(f)?.text, "Phew, that was a close one! Thanks for saving me.");
  await h.converse(f, () => {});
  assert.equal(h.stage(f), 50);
});
