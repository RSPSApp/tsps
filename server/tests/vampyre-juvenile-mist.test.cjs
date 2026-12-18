// Run after `yarn build`: node --test tests/vampyre-juvenile-mist.test.cjs
//
// The juveniles and juvinates of Burgh de Rott, Slepe, Meiyerditch and Darkmeyer turn into mist and escape a tick after
// a hit leaves them at 25% of their hitpoints or less, held or not, 0 included (plugins/npcs/vampyrejuveniles/
// Mist.VampyreJuveniles.js). Recorded: rsprox 391, 396, 399, 2503 and 3051, 17 escapes.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const PLAYER_TILE = [3730, 3357];
const NPC_TILE = [3730, 3359];

let loaded = null;
async function world(t) {
  await boot();
  loaded ??= new NpcDefinitionLoader().load();
  const s = await scenario(t, { at: PLAYER_TILE, skills: { hitpoints: 99, defence: 99 } });
  const messages = [];
  const send = s.player.sendMessage;
  s.player.sendMessage = function (message, ...rest) {
    messages.push(message);
    return send.call(this, message, ...rest);
  };
  const deaths = [];
  const emitNpcDeath = PluginManager.emitNpcDeath;
  PluginManager.emitNpcDeath = (event) => {
    deaths.push(event);
    return emitNpcDeath.call(PluginManager, event);
  };
  t.after(() => { PluginManager.emitNpcDeath = emitNpcDeath; });
  return { s, messages, deaths };
}

function spawn(t, s, gameval, [x, y] = NPC_TILE) {
  const npc = PluginManager.spawnNpc({ id: s.core.CacheDefinitions.getNpcId(gameval), x, y, z: 0, wanderRadius: 0 });
  assert.ok(npc, gameval);
  t.after(() => PluginManager.removeNpc(npc));
  return npc;
}

/** A hit from the player, as combat lands one: its damage recorded, then the health taken. */
function hit(s, npc, damage) {
  const { HitDamage, HitMask } = s.core;
  npc.getCombat().addDamage(s.player, damage);
  npc.decrementHealth(new HitDamage(damage, HitMask.RED));
}

function npcsAround(s, id, [x, y], radius = 3) {
  return [...s.core.World.getNpcs()].filter((npc) => npc && npc.getId() === id
    && Math.abs(npc.getLocation().getX() - x) <= radius && Math.abs(npc.getLocation().getY() - y) <= radius);
}

/** Steps until `npc` has left the world; the ticks it took. */
async function untilGone(s, npc, limit = 5) {
  for (let tick = 1; tick <= limit; tick++) {
    await s.ticks(1);
    if (!npc.isRegistered()) return tick;
  }
  assert.fail("it never left");
}

test("at a quarter of its hitpoints a juvenile escapes as mist the tick after the hit, as recorded", async (t) => {
  const { s, messages, deaths } = await world(t);
  const { CacheDefinitions, World } = s.core;
  const npc = spawn(t, s, "burgh_vampire_juvenile_2");
  await s.ticks(1);
  assert.equal(npc.getHitpoints(), 60);
  hit(s, npc, 45); // 15 of 60
  assert.equal(npc.isRegistered(), true, "still there on the hit's tick");
  const escapedAt = World.getProcessCycle() + 1;
  await s.ticks(1);
  assert.deepEqual(messages, ["The vampyre transforms into a vaporous cloud and escapes."]);
  const line = s.player.getDialogueManager().getCurrent();
  assert.equal(line?.constructor?.name, "NpcDialogue");
  assert.equal(line.getText(), "Ha, ha, ha, time to disappear and rejuvenate!");
  assert.equal(line.getNpcId(), CacheDefinitions.getNpcId("burgh_vampire_juvenile_2"));
  assert.equal(line.expression, 567, "chathap1");
  assert.equal(await untilGone(s, npc, 1), 1, "it leaves on the escape tick");
  assert.deepEqual(deaths, [], "no death: no drop, no Slayer credit");

  const [mist] = npcsAround(s, CacheDefinitions.getNpcId("burgh_juvinate_vampyre_misty"), NPC_TILE);
  assert.ok(mist, "mist where it stood");
  assert.ok([-1, -2].includes(mist.getLocation().getX() - NPC_TILE[0]), "one or two tiles west");
  assert.ok([-1, -2].includes(mist.getLocation().getY() - NPC_TILE[1]), "one or two tiles south");
  assert.ok(mist.getInteractingMobile() === s.player, "it faces the player as they move");
  const fades = [];
  const animate = mist.performAnimation;
  mist.performAnimation = function (animation) {
    fades.push([World.getProcessCycle() - escapedAt, animation.getId()]);
    return animate.call(this, animation);
  };
  while (World.getProcessCycle() - escapedAt < 9) await s.ticks(1);
  assert.deepEqual(fades, [[9, CacheDefinitions.getSeqId("mist_disappear")]], "the mist fades 9 ticks on");
  assert.equal(mist.isRegistered(), true);
  await s.ticks(1);
  assert.equal(mist.isRegistered(), false, "and leaves 10 ticks after it came");

  const back = () => npcsAround(s, CacheDefinitions.getNpcId("burgh_vampire_juvenile_2"), NPC_TILE, 0).find((other) => other !== npc);
  while (!back() && World.getProcessCycle() - escapedAt < 60) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "it comes back");
  t.after(() => PluginManager.removeNpc(clone));
  assert.equal(World.getProcessCycle() - escapedAt, 50, "50 ticks after it left");
});

test("above a quarter of its hitpoints it stays and fights on", async (t) => {
  const { s, messages } = await world(t);
  const npc = spawn(t, s, "burgh_vampire_juvenile_1");
  await s.ticks(1);
  hit(s, npc, 44); // 16 of 60
  await s.ticks(3);
  assert.equal(npc.isRegistered(), true);
  assert.deepEqual(messages, []);
});

test("a hit to 0 does not kill it: it escapes the same way", async (t) => {
  const { s, messages, deaths } = await world(t);
  const npc = spawn(t, s, "darkm_juvinate_01");
  await s.ticks(1);
  hit(s, npc, npc.getHitpoints());
  assert.equal(npc.getHitpoints(), 0);
  assert.ok(!npc.isDyingFunction(), "no death");
  await untilGone(s, npc, 1);
  assert.deepEqual(messages, ["The vampyre transforms into a vaporous cloud and escapes."]);
  assert.deepEqual(deaths, []);
});

test("a held vampyre escapes too, with its held form's chat head, and its hold is over", async (t) => {
  const { s, messages } = await world(t);
  const { CacheDefinitions } = s.core;
  const npc = spawn(t, s, "sang_myq3_male_juvenile");
  await s.ticks(1);
  hit(s, npc, 30);
  PluginManager.emitCustomEvent("vampyres:hold", { player: s.player, npc, held: false });
  const held = CacheDefinitions.getNpcId("sang_myq3_male_juvenile_held");
  assert.equal(npc.getId(), held);
  hit(s, npc, 15); // 15 of 60
  await untilGone(s, npc, 1);
  assert.deepEqual(messages, ["The vampyre transforms into a vaporous cloud and escapes."]);
  assert.equal(s.player.getDialogueManager().getCurrent().getNpcId(), held);
  const probe = { npc, held: false };
  PluginManager.emitCustomEvent("vampyres:held", probe);
  assert.equal(probe.held, false, "no longer held");
});

test("a Meiyerditch juvenile comes back 25 ticks after it escaped", async (t) => {
  const { s } = await world(t);
  const { CacheDefinitions, World } = s.core;
  const npc = spawn(t, s, "sang_myq3_female_juvenile");
  await s.ticks(1);
  hit(s, npc, npc.getHitpoints());
  const escapedAt = World.getProcessCycle() + 1;
  await untilGone(s, npc, 1);
  const back = () => npcsAround(s, CacheDefinitions.getNpcId("sang_myq3_female_juvenile"), NPC_TILE, 0).find((other) => other !== npc);
  while (!back() && World.getProcessCycle() - escapedAt < 40) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "it comes back");
  t.after(() => PluginManager.removeNpc(clone));
  assert.equal(World.getProcessCycle() - escapedAt, 25);
});

test("Temple Trekking's juvinates and In Aid of the Myreque's still die at 0", async (t) => {
  const { s, messages } = await world(t);
  for (const gameval of ["templetrek_vampire_1", "burgh_vampire_juve_1_attackable"]) {
    const npc = spawn(t, s, gameval);
    await s.ticks(1);
    hit(s, npc, npc.getHitpoints());
    assert.equal(npc.isDyingFunction(), true, `${gameval} dies`);
  }
  assert.deepEqual(messages, []);
});
