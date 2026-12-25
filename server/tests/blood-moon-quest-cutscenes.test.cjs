// Run after `yarn build`: node --test tests/blood-moon-quest-cutscenes.test.cjs
//
// The Blood Moon Rises: the captured camera shots around its dialogue beats
// (bmr/Shots.TheBloodMoonRises; RSProx Blood_moon_rises_p1 ticks 255-302 for the hideout
// shrine and ticks 4867-4913 for finding Safalaan). Real quest plugin, player, cache and
// map, real clicks; camera packets are recorded off the player's packet sender.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
let rooms;

/** Records camera packets on this actor's sender, in call order: [name, ...args]. */
function recordCamera(f) {
  const sender = f.player.getPacketSender();
  f.cameras = [];
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendCameraMoveArc", "sendCameraRotateBy", "sendCameraSkybox"]) {
    const original = sender[name]?.bind(sender);
    if (!original) continue;
    sender[name] = (...args) => { f.cameras.push([name, ...args]); return original(...args); };
  }
  return f.cameras;
}
const moves = (f) => f.cameras.filter((c) => c[0] === "sendCameraMoveTo").map((c) => c.slice(1, 4));
const resets = (f) => f.cameras.filter((c) => c[0] === "sendCameraReset").length;
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked() === true;
const login = (f) => {
  const event = { player: f.player, username: f.player.getUsername() };
  h.PM.emitPlayerLogout(event);
  h.PM.emitPlayerLogin(event);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 1);
};

before(async () => {
  h.key = "the_blood_moon_rises";
  const squares = [];
  for (let x = 2304; x < 2624; x += 64) squares.push([x + 5, 7365], [x + 5, 7429]);
  squares.push([3597, 9617]);
  await h.setup(squares, { definitions: true });
  rooms = require("../plugins/quests/bmr/CastleDoors.TheBloodMoonRises")(h.core.ItemIdentifiers).CASTLE_ROOM;
});
after(() => h.teardown());

test("the north cell door plays the Safalaan camera, holds the player, then lets go", async (t) => {
  const f = h.actor(t, { at: [2570, 7368, 0], stage: 40, items: [h.core.ItemIdentifiers.NEW_MOON_KEY],
    attributes: { [`${Q}castle-room`]: rooms.BASEMENT_HALL, [`${Q}castle-native-stage`]: 74 } });
  recordCamera(f);
  await h.dispatch(f, { type: "object_option", id: 61584, x: 2570, y: 7369, clickType: 1 });
  h.ticks(f, 3);
  assert.ok(moves(f).some((m) => m[0] === 2577 && m[1] === 7396 && m[2] === 550),
    `captured move (2577,7396,550) sent: ${JSON.stringify(moves(f))}`);
  assert.ok(f.cameras.some((c) => c[0] === "sendCameraLookAt" && c[1] === 2560 && c[2] === 7397 && c[3] === 150),
    "captured look (2560,7397,150) sent");
  assert.equal(blocked(f), true, "the cutscene holds movement");
  assert.equal(h.shown(f)?.who, "Veliaf Hurtz", "the talk is the captured one");
  // Finish the talk the way a player does; the shot's captured length then expires.
  for (let i = 0; i < 60 && h.shown(f); i++) await h.continueLine(f);
  h.PM.emitPlayerProcess({ player: f.player }); // the tick that sees the talk closed and frees the prisoners
  h.ticks(f, 70);
  assert.ok(resets(f) >= 1, "camera reset sent at the shot's end");
  assert.equal(blocked(f), false, "controls released");
  assert.equal(f.player.getAttribute(`${Q}castle-native-stage`), 76, "stage unchanged by the shot");
});

test("a logout inside the hideout shrine shot releases the camera and nothing resumes it", async (t) => {
  const f = h.actor(t, { at: [3601, 9613, 0], stage: 10 });
  recordCamera(f);
  await h.dispatch(f, { type: "examine_object", id: 61174 });
  h.ticks(f, 4);
  assert.ok(moves(f).some((m) => m[0] === 3597 && m[1] === 9617 && m[2] === 370),
    `captured hideout move sent: ${JSON.stringify(moves(f))}`);
  assert.equal(blocked(f), true, "held mid-shot");
  const seen = f.cameras.length;
  login(f);
  assert.ok(f.cameras.slice(seen).some((c) => c[0] === "sendCameraReset"), "logout resets the camera");
  assert.equal(blocked(f), false, "and releases movement");
  h.ticks(f, 60);
  assert.equal(moves(f).filter((m) => m[0] === 3597 && m[1] === 9617).length, 1,
    "no stale shot camera after the relogin");
});
