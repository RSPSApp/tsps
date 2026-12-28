// A read that needs only the client's own tile does not work out everyone in view, and what is in view is the same
// whichever is read first. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { clientScene } = require("../plugins/player-sdk/client/mirror/ClientScene.PlayerSdk");

test("the client's own entry is read without working out the NPCs in view", async (t) => {
  const { core, player, ticks } = await scenario(t, { at: [3222, 3218] });
  await ticks(2);
  const list = core.World.getNpcs();
  const { get } = list;
  let looked = 0;
  list.get = function counted(index) { looked++; return get.call(this, index); };
  t.after(() => { delete list.get; });
  const scene = clientScene(core, player);
  assert.deepEqual([scene.self.x, scene.self.y], [player.getLocation().getX(), player.getLocation().getY()]);
  assert.equal(scene.self.faces, null);
  assert.equal(looked, 0);
  assert.ok(scene.npcs.length > 0, "Lumbridge has NPCs in view");
  assert.equal(scene.npcs, scene.npcs, "worked out once");
  assert.equal(looked, scene.npcs.length);
  assert.equal(scene.players[0], scene.self);
  const [npc] = scene.npcs;
  assert.equal(scene.of(npc.actor), npc);
});

test("who the client faces is the entry in view", async (t) => {
  const { core, player, ticks } = await scenario(t, { at: [3222, 3218] });
  await ticks(2);
  const target = clientScene(core, player).npcs[0].actor;
  player.setMobileInteraction(target);
  await ticks(1);
  const scene = clientScene(core, player);
  assert.equal(scene.self.faces, target);
  assert.equal({ ...scene.self }.faces, target, "a copy of the entry has it too");
});

test("the player's own state says who attacks it without working out everyone in view", async (t) => {
  const { core, player, sdk, ticks } = await scenario(t, { at: [3222, 3218] });
  await ticks(2);
  const list = core.World.getNpcs();
  const { get } = list;
  let looked = 0;
  list.get = function counted(index) { looked++; return get.call(this, index); };
  t.after(() => { delete list.get; });
  assert.deepEqual([sdk.client.read.getPlayer().attackerIndex, looked], [-1, 0]);
  const npc = clientScene(core, player).npcs[0].actor;
  npc.setMobileInteraction(player);
  await ticks(1);
  const me = sdk.client.read.getPlayer();
  assert.equal(me.attackerIndex, npc.getIndex());
  assert.equal(me.inCombat, true);
});

test("the loc on one tile is read from that tile, not from everything within 64 tiles", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  await people(t, s);
  const { read } = s.sdk.client;
  const all = read.getNearbyLocs({ radius: 20 });
  assert.ok(all.length > 10, "Lumbridge castle has things to click");
  const { mapObjects } = s.core.MapObjects;
  const { get } = mapObjects;
  let tiles = 0;
  mapObjects.get = function counted(key) { tiles++; return get.call(this, key); };
  t.after(() => { delete mapObjects.get; });
  for (const loc of all.slice(0, 10)) assert.deepEqual(read.getNearbyLoc(loc.x, loc.y, loc.id), loc);
  assert.equal(tiles, 10, "a tile each");
  assert.equal(read.getNearbyLoc(3222 + 65, 3218), null, "past what the client has");
});
