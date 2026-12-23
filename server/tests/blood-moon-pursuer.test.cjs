// Run after `yarn build`: node --test tests/blood-moon-pursuer.test.cjs
//
// The Blood Moon Rises: Lowerniel hunts the player through Sangvesti from the moment the crank turns, and a player he
// catches is attacked. The crank is 11 tiles from where he appears, further than an NPC follows its target by itself.
// The real world loop, plugins, cache and map.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const PURSUER = 16227;
const HUNT = "quest.the_blood_moon_rises.blood-hunt";

test("Lowerniel catches a player who stays at the crank, and hits them", async (t) => {
  await boot();
  new NpcDefinitionLoader().load();
  const { quest } = require("../plugins/quests/quests/TheBloodMoonRises.Quest")._test;
  const s = await scenario(t, { at: [2588, 7854], seed: 7, skills: { hitpoints: 99, defence: 1, prayer: 1 } });
  const { player, core } = s;
  player.setBotRules({ fullSpeed: true }); // a turn every tick, as a real player gets
  quest.setStage(player, 50);
  player.setAttribute(HUNT, { nativeStage: 84, crankStarted: true, crankTurns: 1, pursuitStarted: true, pursuitSpawn: "crank" });

  const hits = [];
  let last = player.getHitpoints(), pursuer = null, caught = 0;
  for (let tick = 0; tick < 70; tick++) {
    core.World.process();
    pursuer ??= [...core.World.getNpcs()].find((npc) => npc?.getId?.() === PURSUER && npc.getOwner?.() === player);
    const now = player.getHitpoints();
    if (now < last) hits.push([tick, last - now]);
    player.setHitpoints(99);
    last = 99;
    if (pursuer && pursuer.getLocation().getDistance(player.getLocation()) <= 1) caught++;
  }
  assert.ok(pursuer, "he appears");
  assert.ok(pursuer.getSpawnPosition().getDistance(player.getLocation()) > 8, "far from where he came from");
  assert.ok(caught > 30, `he stays with the player (${caught} ticks)`);
  assert.ok(hits.length >= 2, `he hits: ${JSON.stringify(hits)}`);
  assert.ok(Math.max(...hits.map(([, hit]) => hit)) <= 37, `no harder than recorded: ${JSON.stringify(hits)}`);
});
