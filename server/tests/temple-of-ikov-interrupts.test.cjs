// Run after `yarn build`: node --test tests/temple-of-ikov-interrupts.test.cjs
//
// The Fire Warrior's door scene of Temple of Ikov, cut short on each of its ticks: by a real spell or tablet teleport, a real death,
// a logout or the player's tasks being cancelled. Real packets, every plugin, the real map, the whole world turn.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const AWAY = [3222, 3222, 0], FIRE_WARRIOR = 3448;
const CAMERA = ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"];
/** Longer than any scene here, any teleport and a death with its respawn. */
const LONG_ENOUGH = 30;
let core, TeleportHandler, TeleportType;

before(async () => {
  h.key = "temple_of_ikov";
  // The world's own turns land stars, which would be written over the saved ones.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[2646, 9870], [3222, 3222]], { definitions: true });
  ({ core } = h);
  ({ TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler"));
  ({ TeleportType } = require("../dist/game/model/teleportation/TeleportType"));
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const teleport = (type) => (f) => TeleportHandler.teleport(f.player, new core.Location(...AWAY), TeleportType[type], false);
const INTERRUPTS = {
  "a teleport spell": teleport("NORMAL"),
  "a teleport tablet": teleport("TELE_TAB"),
  "a death": (f) => { f.died = true; f.player.setHitpoints(0); f.player.appendDeath(); },
  "their tasks cancelled": (f) => core.TaskManager.cancelTasks(f.player),
  "a logout": (f) => { f.player.onLogout(); core.World.getPlayers().remove(f.player); f.gone = true; },
};

/** An actor whose camera packets are kept. */
function actor(t, options) {
  const f = h.actor(t, { done: [], ...options });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.camera = [];
  const sender = f.player.getPacketSender();
  for (const name of CAMERA) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.camera.push({ tick: f.tick, name }); return send(...args); };
  }
  f.player.moveTo(f.player.getLocation().clone()); // placed as a login is, so the NPCs around them are theirs to see
  h.ticks(f, 3);
  return f;
}
/** Takes an actor and everything of theirs out of the world before the next one comes. */
function leave(f) {
  if (!f.gone) INTERRUPTS["a logout"](f);
  for (const npc of [...core.World.getNpcs()].filter((npc) => npc && (npc.getOwner?.() === f.player || f.npcs.includes(npc)))) core.World.getNpcs().remove(npc);
}
// The world's own turn, not the harness's short one: the NPCs near the player, hits and approaches are its too.
const tick = h.tick = (f) => { f.tick++; core.World.process(); };
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const sent = (f, name) => f.camera.filter((call) => call.name === name);

/** Nothing of a scene holds the player afterwards, and a camera that was moved has come back: once, but for a respawn's own reset. */
function letGo(f, how) {
  if (sent(f, "sendCameraMoveTo").length && !f.gone) {
    assert.equal(f.camera.at(-1).name, "sendCameraReset", `${how}: the camera is back, and stays back`);
    if (!f.died) assert.equal(sent(f, "sendCameraReset").length, sent(f, "sendCameraMoveTo").length, `${how}: once`);
  }
  assert.equal(f.player.getForceMovement() == null, true, `${how}: no forced move left`);
  if (f.gone) return;
  assert.equal(f.player.getAttribute("agility.obstacle") == null, true, `${how}: not busy`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${how}: free to walk`);
  assert.equal(f.player.busy(), false, `${how}: free to act`);
}

const fireWarriorOf = (f) => [...core.World.getNpcs()].find((npc) => npc?.getId() === FIRE_WARRIOR && npc.getOwner() === f.player);
const openDoor = (f) => f.connection.dispatch([{ type: "object_option", id: 93, x: 2646, y: 9870, clickType: 1 }]);

/** The Fire Warrior's door opened, on the tick its camera moves. */
async function atTheDoor(t) {
  const f = actor(t, { stage: 30, at: [2646, 9870, 0] });
  await openDoor(f);
  for (let i = 0; i < 5 && !f.camera.length; i++) tick(f);
  assert.equal(sent(f, "sendCameraMoveTo").length, 1, "the camera has moved");
  f.began = f.tick;
  return f;
}
/** The door scene for `after` ticks, checked to have come as far as it should: his first line turns the camera at 3, his blast at 5. */
function playDoor(f, after) {
  ticks(f, after);
  assert.equal(sent(f, "sendCameraLookAt").length, 2 + (after >= 3) + (after >= 5), `the scene plays, tick ${after}`);
  assert.equal(at(f)[1], after < 8 ? 9870 : 9869, `the knock-back, tick ${after}`);
}
const resetAt = (f) => sent(f, "sendCameraReset")[0]?.tick - f.began;

test("the Fire Warrior's door, left alone: the camera is back ten ticks on", async (t) => {
  const f = await atTheDoor(t);
  ticks(f, LONG_ENOUGH);
  letGo(f, "left alone");
  assert.equal(resetAt(f), 10); // 20d69018 t920-930
  assert.deepEqual(at(f), [2646, 9869, 0]);
});

for (const [how, interrupt] of Object.entries(INTERRUPTS)) {
  test(`the Fire Warrior's door, cut short by ${how} on every tick`, async (t) => {
    for (let after = 0; after <= 9; after++) {
      const f = await atTheDoor(t), name = `${how} on tick ${after}`;
      playDoor(f, after);
      interrupt(f);
      const landing = { "a teleport spell": 3, "a teleport tablet": 4 }[how];
      ticks(f, LONG_ENOUGH);
      letGo(f, name);
      if (f.gone) { assert.equal(fireWarriorOf(f) === undefined, true, `${name}: no Fire Warrior left`); leave(f); continue; }
      if (landing) assert.ok(resetAt(f) <= Math.min(10, after + landing), `${name}: the camera is back by the landing, not ${resetAt(f)}`);
      if (how === "a death") assert.ok(resetAt(f) <= after + 1, `${name}: the camera is back at once, not ${resetAt(f)}`);
      if (how === "their tasks cancelled") {
        assert.equal(resetAt(f), after, `${name}: the camera is back at once`);
        assert.equal(at(f)[1], after < 8 ? 9870 : 9869, name);
        const npc = fireWarriorOf(f);
        assert.equal(npc === undefined, after === 0, `${name}: he is there once he has appeared`);
        assert.equal(npc?.getCombat().getTarget() == null, true, `${name}: and waits`);
        leave(f);
        continue;
      }
      assert.equal(fireWarriorOf(f) === undefined, true, `${name}: no Fire Warrior left`);
      if (landing) assert.deepEqual(at(f), AWAY, name);
      // Nothing of the old scene is in the way of the next one.
      f.player.moveTo(new core.Location(2646, 9870, 0));
      ticks(f, 2);
      f.camera.length = 0;
      await openDoor(f);
      ticks(f, LONG_ENOUGH);
      assert.deepEqual([sent(f, "sendCameraMoveTo").length, sent(f, "sendCameraReset").length], [1, 1], `${name}: the door plays again`);
      assert.equal(fireWarriorOf(f) !== undefined, true, `${name}: with him`);
      leave(f);
    }
  });
}

test("the Fire Warrior's door: a step south is not his knock-back, on any tick", async (t) => {
  for (let after = 0; after <= 6; after++) {
    const f = await atTheDoor(t), name = `tick ${after}`;
    playDoor(f, after);
    await f.connection.dispatch([{ type: "move", worldX: 2646, worldY: 9869, modifierFlags: 0, run: false }]);
    let left;
    for (let i = 0; i < LONG_ENOUGH; i++) {
      tick(f);
      if (left === undefined && at(f)[1] === 9869) left = f.tick - f.began;
    }
    letGo(f, name);
    // On tick 6 the knock-back has them before the click does.
    assert.deepEqual([left, resetAt(f)], after < 6 ? [after + 1, after + 2] : [8, 10], `${name}: the camera is back the tick after their step`);
    assert.deepEqual(at(f), [2646, 9869, 0]);
    leave(f);
  }
});

test("the Fire Warrior's door: a knock-back stopped early gives the camera back", async (t) => {
  const f = await atTheDoor(t);
  for (let i = 0; i < 12 && f.player.getForceMovement() == null; i++) tick(f);
  assert.equal(f.tick - f.began, 7);
  f.player.setForceMovement(null);
  ticks(f, LONG_ENOUGH);
  letGo(f, "stopped early");
  assert.equal(resetAt(f), 8);
});

test("the Fire Warrior's door: his death in the scene ends it", async (t) => {
  for (const after of [2, 4, 6, 8]) {
    const f = await atTheDoor(t);
    playDoor(f, after);
    const npc = fireWarriorOf(f);
    core.CombatFactory.addPendingHit(new core.PendingHit(f.player, npc, core.CombatFactory.getMethod(f.player),
      { statusDamage: true, damage: npc.getHitpoints(), handleAfterHitEffects: false }));
    ticks(f, LONG_ENOUGH);
    letGo(f, `he dies on tick ${after}`);
    assert.equal(h.stage(f), 40);
    leave(f);
  }
});
