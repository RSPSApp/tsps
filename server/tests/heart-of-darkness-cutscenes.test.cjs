// Run after `yarn build`: node --test tests/heart-of-darkness-cutscenes.test.cjs
// The fourth trial's tower entry as RSProx 1140 ticks 6762-6781 (and 1695 tick 3848) shows it: a fade, the
// cutscene view on Janus and the combat-ready prince, his lines, then a fade back to the duel with the
// camera and cutscene state restored.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "the_heart_of_darkness";
const STAIRS = 54369, TRAITOR = 42, TRIAL_4 = 44;
const JANUS = 13766, READY = 13772, OPPONENT = 13784;
const CUTSCENE_STATUS = 542, MINIMAP_STATE = 6719;

before(() => h.setup([[1640, 3230]], { definitions: true }));
after(() => h.teardown());

const actors = (f) => { const list = []; h.core.World.getNpcs().forEach((npc) => { if (npc?.__questSceneOwner === f.player) list.push(npc); }); return list; };
const at = (npc) => [npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()];

/** Up the tower's stairs at the traitor stage, with the camera packets spied on. */
async function inFourth(t) {
  const f = h.actor(t, { stage: TRAITOR, at: [1636, 3222, 0], done: [] });
  f.cameras = [];
  let resets = 0;
  const sender = f.player.getPacketSender();
  for (const [name, note] of [["sendCameraMoveTo", (x, y, height) => f.cameras.push(["from", x, y, height])],
    ["sendCameraLookAt", (x, y, height) => f.cameras.push(["at", x, y, height])],
    ["sendCameraReset", () => resets++]]) {
    const real = sender[name];
    sender[name] = function (...args) { note(...args); return real.apply(this, args); };
  }
  f.resets = () => resets;
  await h.clickObject(f, STAIRS, [1635, 3221]);
  for (let i = 0; i < 20 && !f.cameras.length; i++) h.tick(f);
  return f;
}

test("climbing to the fourth trial plays the captured camera on Janus and the ready prince", async (t) => {
  const f = await inFourth(t);
  assert.deepEqual(f.cameras, [["from", 1640, 3215, 500], ["at", 1640, 3224, 20]]);
  assert.deepEqual(at(f.player), [1639, 3222, 2]);
  assert.deepEqual(at(actors(f).find((npc) => npc.getId() === JANUS)), [1640, 3225, 2]);
  const prince = actors(f).find((npc) => npc.getId() === READY);
  assert.deepEqual(at(prince), [1642, 3222, 2]);
  assert.equal(prince.getEnabledOps(), 0);
  const sender = f.player.getPacketSender();
  assert.equal(Number(sender.getVarbit(CUTSCENE_STATUS)) || 0, 1);
  assert.equal(Number(sender.getVarbit(MINIMAP_STATE)) || 0, 2);
});

test("the duel begins behind the fade with the camera and cutscene state back", async (t) => {
  const f = await inFourth(t);
  for (let i = 0; i < 60 && !actors(f).some((npc) => npc.getId() === OPPONENT); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|")[0]);
    else if (line?.text) await h.continueLine(f); else h.tick(f);
  }
  h.ticks(f, 3);
  assert.ok(actors(f).some((npc) => npc.getId() === OPPONENT), "the fighting prince is in");
  assert.equal(h.stage(f), TRIAL_4);
  assert.ok(f.resets() >= 1, "the camera was reset");
  const sender = f.player.getPacketSender();
  assert.equal(Number(sender.getVarbit(CUTSCENE_STATUS)) || 0, 0);
  assert.equal(Number(sender.getVarbit(MINIMAP_STATE)) || 0, 0);
});

test("leaving the tower mid-scene restores the camera and controls and keeps the traitor stage", async (t) => {
  const f = await inFourth(t);
  f.player.moveTo(new h.core.Location(1637, 3221, 0));
  h.ticks(f, 3);
  assert.ok(f.resets() >= 1, "the camera was reset");
  const sender = f.player.getPacketSender();
  assert.equal(Number(sender.getVarbit(CUTSCENE_STATUS)) || 0, 0);
  assert.equal(Number(sender.getVarbit(MINIMAP_STATE)) || 0, 0);
  assert.equal(h.stage(f), TRAITOR);
});

test('"Goodbye." at the fourth trial gives the controls and camera back and keeps the traitor stage', async (t) => {
  const f = await inFourth(t);
  for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) {
    const line = h.shown(f);
    if (line?.text) await h.continueLine(f); else h.tick(f);
  }
  assert.equal(h.shown(f)?.who, "menu", "Janus asks whether the player is ready");
  await h.choose(f, "Goodbye.");
  h.ticks(f, 5);
  assert.ok(f.resets() >= 1, "the camera was reset");
  const sender = f.player.getPacketSender();
  assert.equal(Number(sender.getVarbit(CUTSCENE_STATUS)) || 0, 0, "cutscene_status restored");
  assert.equal(Number(sender.getVarbit(MINIMAP_STATE)) || 0, 0, "the minimap is back");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "controls released");
  assert.equal(h.stage(f), TRAITOR, "the traitor stage stands: the duel can be begun again");
  assert.ok(!actors(f).some((npc) => npc.getId() === OPPONENT), "no duel began");
});

test("Escape and a world click on the fourth trial's first line keep it up", async (t) => {
  const f = await inFourth(t);
  for (let i = 0; i < 40 && !h.shown(f)?.text; i++) h.tick(f);
  const line = h.shown(f);
  assert.ok(line?.text, "a line of the opening talk is up");
  const at = f.player.getLocation().clone();
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, line.text, "Escape did not close the line");
  await f.connection.dispatch([{ type: "move", worldX: at.getX() + 2, worldY: at.getY(), modifierFlags: 0 }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, line.text, "a world click did not close the line");
  assert.ok(f.player.getLocation().equals(at), "the player did not walk off");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "still held under the scene camera");
});
