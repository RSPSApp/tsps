// Run after `yarn build`: node --test tests/falcon-return.test.cjs
//
// Falconry (Wiki: Falconry): the outbound flight is projectile 922 from the glove to the
// kebbit. The return was removed with the falcon NPC on the same tick, so nothing flew back.
// The return reuses 922 from the prey to the player, climbing back to the glove's height.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { Location } = require("../dist/game/model/Location");
const Catching = require("../plugins/skills/hunter/Catching.Hunter");
const Context = require("../plugins/skills/hunter/Context.Hunter");

test("the falcon returns with the travel graphic from the prey to the player", () => {
  const sent = [];
  class RecordingProjectile {
    constructor(from, to, lockon, projectileId, delay, speed, startHeight, endHeight, privateArea) {
      Object.assign(this, { from, to, lockon, projectileId, delay, speed, startHeight, endHeight, privateArea });
    }
    withAngle(angle) { this.angle = angle; return this; }
    withProgress(progress) { this.progress = progress; return this; }
    sendProjectile() { sent.push(this); }
    static arrivalCycles() { return 120; }
  }
  const previousCore = Context.H.core;
  Context.H.core = { Projectile: RecordingProjectile };
  try {
    const player = {
      isRegistered: () => true, getIndex: () => 1, isPlayer: () => true, getSize: () => 1,
      getLocation: () => new Location(3222, 3218, 0), getPrivateArea: () => null,
    };
    const falcon = {
      isRegistered: () => true,
      getLocation: () => new Location(3226, 3218, 0),
      getPrivateArea: () => null,
    };
    Catching.returnFlight({ player, falcon });
  } finally {
    Context.H.core = previousCore;
  }

  assert.equal(sent.length, 1, "one return projectile");
  const flight = sent[0];
  assert.equal(flight.projectileId, 922, "the same travel graphic as the outbound flight");
  assert.deepEqual([flight.from.getX(), flight.from.getY()], [3226, 3218], "starts at the prey");
  assert.deepEqual([flight.to.getX(), flight.to.getY()], [3222, 3218], "ends at the player");
  assert.equal(flight.startHeight, 5, "leaves the prey at the outbound landing height");
  assert.equal(flight.endHeight, 150, "climbs back to the glove");
  assert.equal(flight.angle, 10);
  assert.equal(flight.progress, 64);
});
