// Run after `yarn build`: node --test tests/royal-trouble-cutscenes.test.cjs
//
// Royal Trouble's quest start (rsprox 227/00091 ticks 20604-20783): talking to Astrid after
// Ghrim's brief fades out, restages the throne room in a copy with the player at (2501, 3861, 1)
// and Brand 3918 / Astrid 3919 facing them, holds the camera at (2506, 3862, 475) looking at
// (2501, 3860, 300) while the conversation auto-plays, and ends back on that tile at stage 20.
// Real packets, plugins, cache and map through the capture harness.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ASTRID = 3667, BRAND_SCENE = 3918, ASTRID_SCENE = 3919;
let core;

before(async () => {
  h.key = "royal_trouble";
  await h.setup([[2503, 3869], [2501, 3861]], { definitions: true });
  ({ core } = h);
});
after(() => h.teardown());

const xy = (l) => [l.getX(), l.getY(), l.getZ()];
const own = (f, id) => [...core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getOwner?.() === f.player && n.getId() === id);
const calls = (f, name) => f.sent.filter(([, what]) => what === name);
const cutsceneVarbit = (f) => calls(f, "sendVarbit").filter(([, , id]) => id === 542).at(-1)?.[3] ?? 0;

function actor(t) {
  const f = h.actor(t, { stage: 10, at: [2503, 3870, 1], done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const [name, keep] of [["sendCameraMoveTo", 4], ["sendCameraLookAt", 4], ["sendCameraReset", 0], ["sendVarbit", 2]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push([f.tick, name, ...args.slice(0, keep)]); return send(...args); };
  }
  return f;
}

/** Plays the talk out (lines auto-advance in the scene) until `stop(f)` holds. */
async function play(f, stop) {
  for (let i = 0; i < 1200; i++) {
    if (stop(f)) return;
    const line = h.shown(f);
    if (line && line.text) { await h.continueLine(f); continue; }
    h.tick(f);
  }
  assert.fail(`talk never ended; stage=${h.stage(f)} said=${JSON.stringify(f.said.slice(-4))}`);
}
/** Ticks with no click at all: the throne talk must play itself out. */
function noClick(f, stop, limit = 900) {
  for (let i = 0; i < limit; i++) {
    if (stop(f)) return;
    h.tick(f);
  }
  assert.fail(`the talk never played itself out; stage=${h.stage(f)} said=${JSON.stringify(f.said.slice(-4))} shown=${JSON.stringify(h.shown(f))}`);
}

test("quest start: the throne room is restaged under the captured camera and ends at stage 20", async (t) => {
  const f = actor(t);
  await h.talk(f, h.spawn(f, ASTRID, [2503, 3869, 1]));
  let expected = null;
  await play(f, (g) => {
    if (!expected && calls(g, "sendCameraMoveTo").length) {
      const area = g.player.getPrivateArea();
      assert.ok(area, "the player is in the throne-room copy");
      const move = area.sourceTile(2506, 3862, 1), look = area.sourceTile(2501, 3860, 1);
      expected = [[move.getX(), move.getY(), 475], [look.getX(), look.getY(), 300]];
      assert.equal(own(g, BRAND_SCENE).length, 1, "Brand stands in the copy");
      assert.equal(own(g, ASTRID_SCENE).length, 1, "Astrid stands in the copy");
      assert.equal(cutsceneVarbit(g), 1, "cutscene_status is on");
    }
    return h.stage(g) === 20 && !h.shown(g) && calls(g, "sendCameraReset").length > 0;
  });
  assert.ok(expected, "the camera shot was sent");
  assert.deepEqual(calls(f, "sendCameraMoveTo").map(([, , x, y, height]) => [x, y, height]), [expected[0]]);
  assert.deepEqual(calls(f, "sendCameraLookAt").map(([, , x, y, height]) => [x, y, height])[0], expected[1]);
  assert.deepEqual(calls(f, "sendCameraMoveTo")[0][5], { rate: 50, rate2: 0 }, "the captured camera rate");
  assert.equal(cutsceneVarbit(f), 0, "cutscene_status restored");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released");
  assert.deepEqual(xy(f.player.getLocation()), [2501, 3861, 1], "back on the throne tile");
  assert.equal(own(f, BRAND_SCENE).length + own(f, ASTRID_SCENE).length, 0, "the staged cast is gone");
  assert.equal(h.stage(f), 20);
});

test("quest start interrupted by logout: stage stays 10, camera and controls come back", async (t) => {
  const f = actor(t);
  await h.talk(f, h.spawn(f, ASTRID, [2503, 3869, 1]));
  await play(f, (g) => calls(g, "sendCameraMoveTo").length > 0);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(calls(f, "sendCameraReset").length > 0, "camera reset on logout");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released on logout");
  assert.equal(h.stage(f), 10, "an interrupted start leaves the stage where it was");
  assert.deepEqual(xy(f.player.getLocation()), [2501, 3861, 1], "saved at the scene exit");
});

test("quest start: the throne talk plays itself out with no click", async (t) => {
  const f = actor(t);
  await h.talk(f, h.spawn(f, ASTRID, [2503, 3869, 1]));
  await play(f, (g) => calls(g, "sendCameraMoveTo").length > 0);
  noClick(f, (g) => h.stage(g) === 20 && !h.shown(g) && calls(g, "sendCameraReset").length > 0);
  assert.ok(f.calls.some((c) => c.name === "sendString" && String(c.args[0]).includes("What has happened while I've been away?")), "the opening throne line was spoken");
  assert.equal(cutsceneVarbit(f), 0, "cutscene_status restored");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released");
  assert.deepEqual(xy(f.player.getLocation()), [2501, 3861, 1], "back on the throne tile");
});

test("quest start: Escape and a world click cannot close the throne talk mid-scene", async (t) => {
  const f = actor(t);
  await h.talk(f, h.spawn(f, ASTRID, [2503, 3869, 1]));
  await play(f, (g) => calls(g, "sendCameraMoveTo").length > 0);
  const at = f.player.getLocation().clone();
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "Escape did not drop the scene's hold");
  await f.connection.dispatch([{ type: "move", worldX: at.getX() + 2, worldY: at.getY(), modifierFlags: 0 }]);
  h.ticks(f, 2);
  assert.ok(f.player.getLocation().equals(at), "a world click did not walk the player off");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "still held under the scene camera");
  noClick(f, (g) => h.stage(g) === 20 && !h.shown(g) && calls(g, "sendCameraReset").length > 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released at the scene's end");
});
