// Run after `yarn build`: node --test tests/fremennik-exiles-cutscenes.test.cjs
//
// The Fremennik Exiles' captured cutscenes (rsprox 227/01768):
// - the exile report (ticks 1585-1635): fade out, the longhall restaged in a copy with Brundt 9265,
//   Agnar 9273 running in and five onlookers, cameras (2659, 3665, 600) -> (2659, 3670, 100) then
//   (2655, 3670, 600) and (2659, 3675, 600) -> (2659, 3669, 100), ending back at (2658, 3669);
// - the prison entry (ticks 4139-4163): fade out, land at (2455, 10393) with the bound Jormungand
//   9289, Bakuna, Typhor, Vritra and Brundt cast, camera (2466, 10385, 800) -> (2452, 10391, 400).
// Real packets, plugins, cache and map through the capture harness.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LONGHALL_BRUNDT = 9263, AGNAR = 9273, CAVE = 37433;
let core;

before(async () => {
  h.key = "the_fremennik_exiles";
  await h.setup([[2658, 3670], [2705, 3633], [2465, 4010], [2455, 10390]], { definitions: true });
  ({ core } = h);
});
after(() => h.teardown());

const xy = (l) => [l.getX(), l.getY(), l.getZ()];
const own = (f, id) => [...core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getOwner?.() === f.player && n.getId() === id);

/** An actor with the exile scene's packets kept as [tick, name, ...args]. */
function actor(t, stage, at, attributes = {}) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "the-fremennik-exiles:schema": 1, "fremennik-trials:name": "Dalkar", ...attributes } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const [name, keep] of [["sendCameraMoveTo", 4], ["sendCameraLookAt", 4], ["sendCameraReset", 0], ["sendVarbit", 2], ["sendSong", 1]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push([f.tick, name, ...args.slice(0, keep)]); return send(...args); };
  }
  return f;
}

const calls = (f, name) => f.sent.filter(([, what]) => what === name);
const cutsceneVarbit = (f) => calls(f, "sendVarbit").filter(([, , id]) => id === 542).at(-1)?.[3] ?? 0;

/**
 * Clicks the cave without h.clickObject's chase to the first shown line. That chase ticks
 * until the entry dialogue at landing+11, running past the (2455, 10393) landing and the
 * whole eight-tile walk to (2455, 10385) -- so a landing assert after it sees 10385.
 */
async function clickCave(f) {
  await h.dispatch(f, { type: "object_option", id: CAVE, x: 2464, y: 4011, clickType: 1 });
}

/** Plays the current conversation (menus answered with `pick`) until it closes or `stop(f)` holds. */
async function play(f, pick, stop = null) {
  for (let i = 0; i < 900; i++) {
    if (stop?.(f)) return;
    const line = h.shown(f);
    if (line?.who === "menu") { await h.choose(f, pick); continue; }
    if (line && line.text) { await h.continueLine(f); continue; }
    h.tick(f);
    if (!h.shown(f) && stop?.(f)) return;
  }
  assert.fail(`conversation never ended; stage=${h.stage(f)} said=${JSON.stringify(f.said.slice(-4))}`);
}

test("exile report: the longhall is restaged under the captured cameras and ends at (2658, 3669)", async (t) => {
  const f = actor(t, 20, [2657, 3670, 0], { "quest.the_fremennik_exiles.letter-read": true });
  const brundt = h.spawn(f, LONGHALL_BRUNDT, [2659, 3670, 0]);
  await h.talk(f, brundt);
  let expected = null;
  await play(f, "Ask about the investigation.", (g) => {
    if (!expected && calls(g, "sendCameraMoveTo").length) {
      const area = g.player.getPrivateArea();
      assert.ok(area);
      expected = [area.sourceTile(2659, 3665).getX(), area.sourceTile(2659, 3665).getY(), area.sourceTile(2659, 3670).getX(), area.sourceTile(2659, 3670).getY()];
      assert.equal(own(g, AGNAR).length, 1, "Agnar stands in the copy");
      assert.ok(own(g, 9265).length === 1, "the staged Brundt stands in the copy");
      assert.equal(cutsceneVarbit(g), 1, "cutscene_status is on");
    }
    return h.stage(g) === 35 && !h.shown(g) && calls(g, "sendCameraReset").length > 0;
  });
  assert.ok(expected, "the first camera shot was sent");
  const moves = calls(f, "sendCameraMoveTo").map(([, , x, y, height]) => [x, y, height]);
  const looks = calls(f, "sendCameraLookAt").map(([, , x, y, height]) => [x, y, height]);
  assert.deepEqual(moves[0], [expected[0], expected[1], 600], "camera move (2659, 3665, 600) in the copy");
  assert.deepEqual(looks[0], [expected[2], expected[3], 100], "camera look (2659, 3670, 100) in the copy");
  assert.ok(moves.slice(1).some(([x, y, height]) => height === 600), "the later tracking shots were sent");
  assert.ok(calls(f, "sendCameraReset").length > 0, "camera reset on release");
  assert.equal(cutsceneVarbit(f), 0, "cutscene_status restored");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released");
  assert.deepEqual(xy(f.player.getLocation()), [2658, 3669, 0], "back on the real tile");
  assert.equal(own(f, AGNAR).length, 0, "the staged cast is gone");
  assert.equal(h.stage(f), 35);
});

test("exile report interrupted by logout: camera and controls come back at the exit tile", async (t) => {
  const f = actor(t, 20, [2657, 3670, 0], { "quest.the_fremennik_exiles.letter-read": true });
  const brundt = h.spawn(f, LONGHALL_BRUNDT, [2659, 3670, 0]);
  await h.talk(f, brundt);
  await play(f, "Ask about the investigation.", (g) => calls(g, "sendCameraMoveTo").length > 0);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(calls(f, "sendCameraReset").length > 0, "camera reset on logout");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released on logout");
  assert.deepEqual(xy(f.player.getLocation()), [2658, 3669, 0], "saved at the scene exit");
  assert.equal(h.stage(f), 35, "the exile sentence already given stands, as before the cutscene");
});

test("prison entry: fade, cast and camera (2466, 10385, 800) -> (2452, 10391, 400), released on Brundt's charge", async (t) => {
  const f = actor(t, 95, [2465, 4010, 0]);
  await clickCave(f);
  for (let i = 0; i < 40 && f.player.getLocation().getY() < 10000; i++) h.tick(f);
  assert.deepEqual(xy(f.player.getLocation()), [2455, 10393, 0], "landed on the recorded tile");
  for (let i = 0; i < 20 && !calls(f, "sendCameraMoveTo").length; i++) h.tick(f);
  assert.deepEqual(calls(f, "sendCameraMoveTo").map(([, , x, y, height]) => [x, y, height]).at(-1), [2466, 10385, 800]);
  assert.deepEqual(calls(f, "sendCameraLookAt").map(([, , x, y, height]) => [x, y, height])[0], [2452, 10391, 400]);
  assert.equal(cutsceneVarbit(f), 1, "cutscene_status is on");
  assert.equal(own(f, core.NpcIdentifiers.THE_JORMUNGAND).length, 1, "the bound Jormungand stands over the cast");
  assert.equal(own(f, core.NpcIdentifiers.BAKUNA).length, 1);
  assert.equal(own(f, core.NpcIdentifiers.VRITRA).length, 1);
  // Walk south with Brundt, then read the entry lines out.
  await play(f, "", (g) => h.stage(g) === 100 && !h.shown(g) && calls(g, "sendCameraReset").length > 0);
  assert.deepEqual(xy(f.player.getLocation()), [2455, 10385, 0], "walked to Typhor's tile");
  assert.equal(cutsceneVarbit(f), 0, "cutscene_status restored");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released");
});

test("prison entry interrupted by logout mid-walk keeps the run setting and resets the camera", async (t) => {
  const f = actor(t, 95, [2465, 4010, 0]);
  f.player.setRunning(true);
  await clickCave(f);
  for (let i = 0; i < 40 && f.player.getLocation().getY() < 10000; i++) h.tick(f);
  for (let i = 0; i < 6 && f.player.getLocation().getY() === 10393; i++) h.tick(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(calls(f, "sendCameraReset").length > 0, "camera reset on logout");
  assert.equal(f.player.isRunningReturn(), true, "run restored as the player leaves");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released on logout");
  assert.equal(cutsceneVarbit(f), 0, "cutscene_status restored on logout");
});

test("exile report: Escape and a world click cannot close the scene's talk", async (t) => {
  const f = actor(t, 20, [2657, 3670, 0], { "quest.the_fremennik_exiles.letter-read": true });
  const brundt = h.spawn(f, LONGHALL_BRUNDT, [2659, 3670, 0]);
  await h.talk(f, brundt);
  await play(f, "Ask about the investigation.", (g) => calls(g, "sendCameraMoveTo").length > 0 && !!h.shown(g)?.text);
  const line = h.shown(f);
  const at = f.player.getLocation().clone();
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, line.text, "Escape did not close the line");
  await f.connection.dispatch([{ type: "move", worldX: at.getX() + 2, worldY: at.getY(), modifierFlags: 0 }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, line.text, "a world click did not close the line");
  assert.ok(f.player.getLocation().equals(at), "the player did not walk off");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "still held under the scene camera");
  await play(f, "Ask about the investigation.", (g) => h.stage(g) === 35 && !h.shown(g) && calls(g, "sendCameraReset").length > 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released at the scene's end");
});

test("prison entry: Escape and a world click cannot close the entry talk", async (t) => {
  const f = actor(t, 95, [2465, 4010, 0]);
  await clickCave(f);
  for (let i = 0; i < 60 && !h.shown(f)?.text; i++) h.tick(f);
  const line = h.shown(f);
  assert.ok(line?.text, "the entry talk is up");
  const at = f.player.getLocation().clone();
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, line.text, "Escape did not close the line");
  await f.connection.dispatch([{ type: "move", worldX: at.getX() + 2, worldY: at.getY(), modifierFlags: 0 }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, line.text, "a world click did not close the line");
  assert.ok(f.player.getLocation().equals(at), "the player did not walk off");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "still held under the scene camera");
  assert.equal(f.player.isUntargetable(), true, "still untargetable in the staged entry");
  await play(f, "", (g) => h.stage(g) === 100 && !h.shown(g) && calls(g, "sendCameraReset").length > 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released on Brundt's charge");
});
