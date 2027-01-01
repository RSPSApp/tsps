// What the tests of The Path of Glouphrie's scenes share: the cast and the packets of a scene in tiles of the map it copies, and every way out.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");

const CUTSCENE = 542, MINIMAP = 6719, STAGE = 15288;
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

function source(player, at) {
  const area = player.getPrivateArea?.();
  const tile = area?.toSource && area.contains(at) ? area.toSource(at) : at;
  return [tile.getX(), tile.getY(), tile.getZ()];
}
/** Where a mobile stands, on the map's own tiles whether or not it is in a copy of them. */
const where = (mobile) => source(mobile, mobile.getLocation());
/** The player's own actor of a scene. */
const cast = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player && npc.isRegistered()
  && npc.getPrivateArea() && npc.getPrivateArea() === f.player.getPrivateArea());

/** The harness's tick moves only the player: here the actors of their scene walk as well. */
const playerTick = h.tick;
h.tick = (f) => {
  playerTick(f);
  const area = f.player.getPrivateArea?.();
  if (area) for (const npc of h.core.World.getNpcs()) if (npc?.getPrivateArea?.() === area && npc.isRegistered()) {
    npc.getMovementQueue().process();
    npc.resetUpdating();
  }
};

/** Records what the scene sends as [tick, kind, ...], and the head over each line, in `f.cut` and `f.heads`. */
function watch(f) {
  const { World, Location } = h.core, sender = f.player.getPacketSender();
  const tile = (x, y) => source(f.player, new Location(x, y, 0)).slice(0, 2);
  f.cut = [];
  f.heads = {};
  for (const [name, note] of [
    ["sendCameraReset", () => ["reset"]],
    ["sendCameraMoveTo", (x, y, height) => ["move", ...tile(x, y), height]],
    ["sendCameraLookAt", (x, y, height) => ["look", ...tile(x, y), height]],
    ["sendJingle", (id, length = 0) => ["jingle", id, length]],
    ["sendSound", (id, _volume, delay) => ["sound", id, delay]],
    ["sendSong", (id) => ["song", id]],
    ["sendGraphic", (graphic) => ["graphic", graphic.id]],
    ["sendObjectAnimation", (object, animation) => ["loc", object.getId(), animation.getId()]],
    ["mountSubInterface", (uid, id) => (id !== 174 && uid === ((161 << 16) | 1) ? ["overlay", id] : null)],
  ]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => {
      const row = note(...args);
      if (row) f.cut.push([f.tick, ...row]);
      return real(...args);
    };
  }
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return World;
}
/** The recorded packets of these kinds, ticks counted from `from`. */
const sent = (f, from, ...kinds) => f.cut.filter(([tick, kind]) => tick >= from && kinds.includes(kind)).map(([tick, ...what]) => [tick - from, ...what]);

/** Ticks until the line that starts with `text`, a thought's colour aside, is up. */
function until(f, text, limit = 60) {
  const up = () => h.shown(f)?.text?.replace(/^<col=\w+>/, "").startsWith(text);
  for (let i = 0; i < limit && !up(); i++) h.tick(f);
  assert.ok(up(), `"${text}" and not ${JSON.stringify(h.shown(f))}`);
}

/** Plays `lines` ([speaker, start of the text, head]) and returns the ticks waited for each since the start or the last continue. */
async function play(f, lines) {
  const waits = [];
  let since = f.tick;
  for (const [who, text, head] of lines) {
    until(f, text);
    waits.push(f.tick - since);
    assert.equal(h.shown(f).who, who, text);
    assert.equal(f.heads[who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], head, text);
    await h.continueLine(f);
    since = f.tick;
  }
  return waits;
}

function assertFree(f) {
  assert.deepEqual([varbit(f, CUTSCENE), varbit(f, MINIMAP), f.player.getNpcTransformationId()], [0, 0, -1]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getPrivateArea(), null);
  assert.equal(h.shown(f), null);
}

const LUMBRIDGE = [3222, 3218, 0];
const WAYS_OUT = {
  "a teleport": (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
/** What the scene sets on the client: cutscene_status, minimap_state, the view, the area sounds, busy, and the inventory tab. */
const view = (f) => {
  const sender = f.player.getPacketSender();
  return { cutscene: varbit(f, CUTSCENE), minimap: varbit(f, MINIMAP), view: [4606, 18141, 17775].map((id) => varbit(f, id)),
    sounds: [5589, 5588].map((id) => sender.getVarp(id)), busy: varbit(f, 12393), tab: sender.getSubInterfaceAt((161 << 16) | 79)?.groupId ?? null };
};
const inScene = (hideRoofs = 1) => ({ cutscene: 1, minimap: 2, view: [3, 1, hideRoofs], sounds: [100, 1], busy: 1, tab: null });
const backOutside = (busy) => ({ cutscene: 0, minimap: 0, view: [0, 0, 0], sounds: [0, 0], busy, tab: 149 });
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
/** The way a player faces: [dx, dy] from their tile to the one they look at. */
const facing = (f) => { const at = f.player.getLocation(), to = f.player.getPositionToFace(); return [Math.sign(to.getX() - at.getX()), Math.sign(to.getY() - at.getY())]; };

/** Takes the player out of a scene and lets the world run on: the scene must be gone and hold nothing. */
function takeOut(f, way) {
  WAYS_OUT[way](f);
  h.ticks(f, 45);
  const [x, y, z] = where(f.player);
  assert.ok(z === 0 && Math.max(Math.abs(x - LUMBRIDGE[0]), Math.abs(y - LUMBRIDGE[1])) <= 12, `${way}: in Lumbridge, not ${[x, y, z]}`);
  assertFree(f);
}
/** A connection lost in the scene: where the player is saved. */
function logOut(f) {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  return where(f.player);
}
const logIn = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

const DIARY = 854, CHAPTER_BUTTONS = [5, 9, 13], MACHINE = 49662;
const DISCS = [9622, 9597, 9608];
const BITS = "quest.the_path_of_glouphrie.bits";
const CHIME = 1 << 1, READ = [0, 1 << 8, (1 << 8) | (1 << 9)];

const press = async (f, chapter) => {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (DIARY << 16) | CHAPTER_BUTTONS[chapter], groupId: DIARY, childId: CHAPTER_BUTTONS[chapter], buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  h.tick(f);
};
/** The diary opened on the lectern and a chapter chosen; `f.start` is the choice's tick. */
async function openDiary(t, chapter, beforePress) {
  const f = h.actor(t, { at: [2776, 4253, 0], stage: 14, done: [], attributes: { [BITS]: CHIME | READ[chapter], "the-path-of-glouphrie:migration": 2 } });
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: 49673, x: 2776, y: 4252, clickType: 1 });
  h.ticks(f, 8);
  assert.equal(f.player.getInterfaceId(), DIARY);
  watch(f);
  beforePress?.(f.player);
  await press(f, chapter);
  f.start = f.tick;
  return f;
}
/** The machine worked by its real panel; `f.start` is the lever's tick. */
async function startReveal(t, beforePress) {
  const f = h.actor(t, { at: [2775, 4256, 0], stage: 16, done: [], items: DISCS, attributes: { "the-path-of-glouphrie:migration": 2, "the-path-of-glouphrie:machine-discs": [9611, 9613, 9611] } });
  watch(f);
  const press = async (group, child, slot = -1, itemId = -1) => {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot, itemId }]);
    h.tick(f);
  };
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: MACHINE, x: 2774, y: 4256, clickType: 1 });
  h.ticks(f, 8);
  for (const [index, id] of DISCS.entries()) {
    await press(852, 0, index, id);
    await press(848, 19 + index);
  }
  f.cut.length = 0;
  beforePress?.(f.player);
  await press(848, 26);
  f.start = f.tick;
  return f;
}

function testControls(test, scene, start) {
  const magic = (161 << 16) | 82;
  test(`${scene} leaves a second factory's cinematic controls until it releases them`, async (t) => {
    const f = await start(t), { player } = f, sender = player.getPacketSender();
    h.ticks(f, 6);
    const other = require("../../plugins/quests/QuestScenes").createQuestScenes({ core: h.core });
    const state = () => [player.getMovementQueue().isMovementBlocked(), varbit(f, MINIMAP),
      player.isUntargetable(), varbit(f, CUTSCENE), sender.getSubInterfaceAt(magic)?.groupId];
    other.controls(player, true, true);
    h.tick(f);
    assert.equal(player.getPrivateArea(), null);
    assert.deepEqual(state(), [true, 2, true, 1, undefined]);
    other.controls(player, false);
    assert.deepEqual(state(), [false, 0, false, 0, 218]);
  });

  test(`${scene} ended by a teleport leaves the controls of a cinematic that has just begun`, async (t) => {
    const f = await start(t), { player } = f;
    h.ticks(f, 6);
    const other = require("../../plugins/quests/QuestScenes").createQuestScenes({ core: h.core });
    other.controls(player, true, true);
    player.moveTo(new h.core.Location(...LUMBRIDGE));
    f.player.getArea()?.leave(player, false); // the copy is left before the scene's own tick sees the new controls
    assert.ok(!player.getPrivateArea());
    assert.deepEqual([player.getMovementQueue().isMovementBlocked(), varbit(f, MINIMAP), player.isUntargetable(), varbit(f, CUTSCENE)], [true, 2, true, 1]);
    other.controls(player, false);
    assert.equal(player.getPacketSender().getSubInterfaceAt(magic)?.groupId, 218);
    assertFree(f);
  });

  test(`${scene} ended by a teleport leaves a replacement tab mounted`, async (t) => {
    const f = await start(t), sender = f.player.getPacketSender();
    h.ticks(f, 6);
    const replacement = sender.mountSubInterface(magic, 999, 1);
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    h.ticks(f, 2);
    assert.equal(sender.getSubInterfaceAt(magic), replacement);
    assert.equal(sender.getSubInterfaceAt((161 << 16) | 79)?.groupId, 149);
    assertFree(f);
  });
}

module.exports = { press, openDiary, startReveal, testControls, STAGE, CUTSCENE, WAYS_OUT: Object.keys(WAYS_OUT), varbit, where, cast, watch, sent, until, play, assertFree, view, inScene, backOutside, held, facing, takeOut, logOut, logIn };
