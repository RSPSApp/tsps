// A read that needs only the client's own tile does not work out everyone in view, and what is in view is the same
// whichever is read first. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { clientScene } = require("../plugins/player-sdk/client/mirror/ClientScene.PlayerSdk");

/** Two men and a rat beside `at` for one test. */
async function people(t, { core, sdk, ticks }, at = [3222, 3218]) {
  const { World, NPC, Location } = core;
  const npcs = [3106, 3106, 2854].map((id, i) => NPC.create(id, new Location(at[0] + 2 + i, at[1] + 1, 0)));
  for (const npc of npcs) World.getAddNPCQueue().push(npc);
  t.after(() => { for (const npc of npcs) if (npc.isRegistered()) World.getNpcs().remove(npc); });
  sdk.client.read.getPlayer(); // from here on this client is sent its frames
  await ticks(3);
  return npcs;
}

test("the client's own entry is read without working out the NPCs in view", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player, ticks } = s;
  await people(t, s);
  const list = core.World.getNpcs();
  const { get } = list;
  let looked = 0;
  list.get = function counted(index) { looked++; return get.call(this, index); };
  t.after(() => { delete list.get; });
  const scene = clientScene(core, player);
  assert.deepEqual([scene.self.x, scene.self.y], [player.getLocation().getX(), player.getLocation().getY()]);
  assert.equal(scene.self.faces, null);
  assert.equal(looked, 0);
  assert.ok(scene.npcs.length >= 3, "they are in view");
  assert.equal(scene.npcs, scene.npcs, "worked out once");
  assert.equal(looked, scene.npcs.length);
  assert.equal(scene.players[0], scene.self);
  const [npc] = scene.npcs;
  assert.equal(scene.of(npc.actor), npc);
});

test("who the client faces is the entry in view", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player, ticks } = s;
  await people(t, s);
  const target = clientScene(core, player).npcs[0].actor;
  player.setMobileInteraction(target);
  await ticks(1);
  const scene = clientScene(core, player);
  assert.equal(scene.self.faces, target);
  assert.equal({ ...scene.self }.faces, target, "a copy of the entry has it too");
});

test("the player's own state says who attacks it without working out everyone in view", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player, sdk, ticks } = s;
  await people(t, s);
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
