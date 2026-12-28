// Run after `yarn build`: node --test tests/blood-moon-castle-venator-combat.test.cjs
//
// The Blood Moon Rises' castle Venators 16213-16217 are not the Slayer Venator (15765-15769): the cache and the
// Wiki's "Venator (The Blood Moon Rises)" page give them combat 195 and 160 hitpoints. rsprox_transcripts/239/04288.txt
// has their melee land every 5 ticks; the page has no max hit, so the quest sets 21 (the NPC formula for strength 200).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const STAGE_CASTLE = 40;
const BASEMENT_VENATOR_ROOM = 49;
let loaded = null;

test("the basement Venator has 160 hitpoints, swings every 5 ticks and hits up to 21", async (t) => {
  await boot();
  loaded ??= new NpcDefinitionLoader().load();
  const { quest, syncCastleActors } = require("../plugins/quests/quests/TheBloodMoonRises.Quest")._test;
  const s = await scenario(t, { at: [2569, 7383], seed: 7, skills: { hitpoints: 99, defence: 1, prayer: 1 } });
  const player = s.player;
  quest.setStage(player, STAGE_CASTLE);
  player.setAttribute("quest.the_blood_moon_rises.castle-native-stage", 72);
  player.setAttribute("quest.the_blood_moon_rises.castle-room", BASEMENT_VENATOR_ROOM);
  player.setAttribute("quest.the_blood_moon_rises.castle-story", { defeated: [] });

  const before = new Set(s.core.World.getNpcs().toArray?.() ?? []);
  syncCastleActors(player);
  const venator = (s.core.World.getNpcs().toArray?.() ?? [...s.core.World.getNpcs()])
    .find((npc) => npc && npc.getId() === 16217 && !before.has(npc));
  assert.ok(venator, "the basement Venator (16217) spawns for the player");
  t.after(() => s.core.World.getNpcs().remove?.(venator));

  assert.equal(venator.getDefinition().getHitpoints(), 160);
  assert.equal(venator.getHitpoints(), 160);

  const swings = [];
  const animate = venator.performAnimation;
  venator.performAnimation = function (animation) {
    if (animation?.getId?.() === 14046 || animation?.getId?.() === 14049) swings.push(tick);
    return animate.call(this, animation);
  };
  const hits = [];
  let tick = 0, last = player.getHitpoints();
  venator.getCombat().attack(player);
  for (; tick < 80 && swings.length < 12; tick++) {
    s.core.World.process();
    const now = player.getHitpoints();
    if (now < last) hits.push(last - now);
    if (now < 40) player.setHitpoints(99);
    last = player.getHitpoints();
  }

  assert.ok(swings.length >= 6, `the Venator kept attacking (swings at ${swings.join(", ")})`);
  const gaps = swings.slice(1).map((value, i) => value - swings[i]);
  // A screech takes a swing's place and the next swing comes 8 ticks after it (13 between swings), as live has it.
  assert.ok(gaps.every((gap) => gap === 5 || gap === 13), `every swing is 5 ticks after the last, or 13 across a screech: ${gaps.join(", ")}`);
  assert.ok(hits.length > 0, "the Venator hit the player");
  assert.ok(Math.max(...hits) <= 21, `no hit above 21: ${hits.join(", ")}`);
  assert.ok(Math.max(...hits) > 1, `its hits are not capped at 1: ${hits.join(", ")}`);
});
