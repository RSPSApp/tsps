// Run after `yarn build`: node --test tests/cox-shaman-jump-shake.test.cjs
// A Lizardman shaman's jump in a real raid: the camera shake of whoever it lands on ends, wherever they are by then.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const SHAMANS_OFF = 16107; // option_camera_effect_shamans_disabled

before(() => cox.start());

/** A raider in the shamans' room under a jump, with every camera shake (true) and reset (false) they are sent, by tick. */
async function underTheJump(t, { off = false } = {}) {
  const { raid, clients } = await cox.party(t, 2, { challenge: true });
  const room = cox.room(raid, "LIZARDMEN_SHAMAN");
  const { player } = clients[1];
  const [shaman, second] = room.shamans;
  const { Location, RegionManager } = cox.core;
  const from = shaman.getLocation();
  const open = (x, y) => [-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => !RegionManager.blocked(new Location(x + dx, y + dy, from.getZ()), raid.map)));
  let spot = null;
  for (let r = 2; r < 8 && !spot; r++) {
    for (let dx = -r; dx <= r && !spot; dx++) for (let dy = -r; dy <= r && !spot; dy++) {
      const at = new Location(from.getX() + dx, from.getY() + dy, from.getZ());
      if (open(at.getX(), at.getY()) && raid.roomAt(at) === room) spot = at;
    }
  }
  assert.ok(spot, "room for the jump");
  for (const other of room.shamans.slice(2)) room.removeNpc(other);
  room.attack = () => {}; // only the jumps a test asks for
  player.setAutoRetaliate(false);
  cox.place(clients[1], spot);
  const sender = player.getPacketSender();
  if (off) sender.sendVarbit(SHAMANS_OFF, 1);
  let tick = 0;
  const camera = [];
  for (const [method, shake] of [["sendCameraShake", true], ["sendCameraReset", false]]) {
    const send = sender[method].bind(sender);
    sender[method] = (...args) => {
      camera.push([tick, shake]);
      return send(...args);
    };
  }
  const pass = (n) => { for (let i = 0; i < n; i++) { player.setHitpoints(Math.max(player.getHitpoints(), 90)); tick++; cox.ticks(1); } };
  return { raid, room, shaman, second, client: clients[1], player, camera, pass };
}

test("the shake of a jump that lands on a raider ends 2 ticks after it began", async (t) => {
  const { room, shaman, player, camera, pass } = await underTheJump(t);
  assert.equal(room.jump(shaman, player), true);
  pass(10);
  const [[began, shake], [ended, again], ...more] = camera;
  assert.deepEqual([shake, again, more], [true, false, []]);
  assert.equal(ended - began, 2);
});

test("two jumps a tick apart: the first shake's end leaves the second going its full time", async (t) => {
  const { room, shaman, second, player, camera, pass } = await underTheJump(t);
  assert.equal(room.jump(shaman, player), true);
  pass(1);
  assert.equal(room.jump(second, player), true);
  pass(12);
  const [[began]] = camera;
  assert.deepEqual(camera, [[began, true], [began + 1, true], [began + 3, false]]);
});

test("a raider who leaves the raid while their camera shakes is stilled outside", async (t) => {
  const { raid, room, shaman, player, camera, pass } = await underTheJump(t);
  room.jump(shaman, player);
  for (let i = 0; i < 12 && camera.length === 0; i++) pass(1);
  const [[began]] = camera;
  raid.leave(player);
  pass(10);
  assert.ok(cox.Shared.onMount(player), "outside");
  assert.ok(camera.some(([tick, shake]) => !shake && tick === began + 2), JSON.stringify(camera));
  assert.equal(camera.at(-1)[1], false);
});

test("a raid that ends while a raider's camera shakes still stills it", async (t) => {
  const { raid, room, shaman, player, camera, pass } = await underTheJump(t);
  room.jump(shaman, player);
  for (let i = 0; i < 12 && camera.length === 0; i++) pass(1);
  const [[began]] = camera;
  raid.destroy("empty");
  pass(10);
  assert.ok(camera.some(([tick, shake]) => !shake && tick === began + 2), JSON.stringify(camera));
  assert.equal(camera.at(-1)[1], false);
});

test("with the shamans' shake off in the settings nothing is sent", async (t) => {
  const { room, shaman, player, camera, pass } = await underTheJump(t, { off: true });
  assert.equal(room.jump(shaman, player), true);
  pass(10);
  assert.deepEqual(camera, []);
});
