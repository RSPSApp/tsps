// Run after `yarn build`: node --test tests/blood-moon-venator-screech.test.cjs
//
// The Blood Moon Rises' castle Venators screech after four or five attacks (rsprox_transcripts/239/04288.txt ticks
// 4709-4789, Blood_moon_rises_p1.txt ticks 4548-4640): roar 14050, then two to four ticks later the red
// "The venator's screech disrupts your concentration!", impact 13948 and splats of 1, 3 and 5 on a player with a
// protection prayer up; nothing with prayers off. The refinery's sentinels name themselves with each blood orb
// (Blood_moon_rises_p1.txt ticks 2116 and 2241).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const STAGE_CASTLE = 40;
const BASEMENT_VENATOR_ROOM = 49;
const PROTECT_FROM_MELEE = 18;
const SCREECH = "@mes_hl_red@The venator's screech disrupts your concentration!";
let loaded = null;

async function fight(t, praying) {
  await boot();
  loaded ??= new NpcDefinitionLoader().load();
  const { quest, syncCastleActors } = require("../plugins/quests/quests/TheBloodMoonRises.Quest")._test;
  const s = await scenario(t, { at: [2569, 7383], seed: 11, skills: { hitpoints: 99, defence: 99, prayer: 99 } });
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

  let tick = 0;
  const roars = [], impacts = [], messages = [], hits = [];
  const npcAnimate = venator.performAnimation;
  venator.performAnimation = function (animation) {
    if (animation?.getId?.() === 14050) roars.push(tick);
    return npcAnimate.call(this, animation);
  };
  const playerAnimate = player.performAnimation;
  player.performAnimation = function (animation) {
    if (animation?.getId?.() === 13948) impacts.push(tick);
    return playerAnimate.call(this, animation);
  };
  const send = player.sendMessage;
  player.sendMessage = function (text, ...rest) {
    messages.push([tick, text]);
    return send.call(this, text, ...rest);
  };
  venator.getCombat().attack(player);
  let last = player.getHitpoints();
  for (; tick < 60; tick++) {
    if (praying) player.getPrayerActive()[PROTECT_FROM_MELEE] = true;
    player.getSkillManager().setCurrentLevel(require("../dist/game/model/Skill").Skill.PRAYER, 99, true);
    s.core.World.process();
    const now = player.getHitpoints();
    if (now < last && impacts.at(-1) === tick) hits.push(last - now);
    if (now < 50) player.setHitpoints(99);
    last = player.getHitpoints();
  }
  return { roars, impacts, messages, hits };
}

test("a castle Venator's screech lands on a praying player", async (t) => {
  const { roars, impacts, messages, hits } = await fight(t, true);
  assert.ok(roars.length >= 1, "the Venator roars within 60 ticks");
  const roar = roars[0];
  assert.deepEqual(impacts.filter((at) => at > roar && at <= roar + 5).map((at) => at - roar), [2, 3, 4]);
  const lines = messages.filter(([, text]) => text === SCREECH);
  assert.equal(lines.length, roars.length, "one screech line per roar");
  assert.equal(lines[0][0] - roar, 2);
  assert.deepEqual(hits.slice(0, 3), [1, 3, 5]);
});

test("the screech does nothing to a player with no prayer up", async (t) => {
  const { roars, impacts, messages } = await fight(t, false);
  assert.ok(roars.length >= 1, "the Venator still roars");
  assert.equal(impacts.length, 0);
  assert.equal(messages.filter(([, text]) => text === SCREECH).length, 0);
});

test("each refinery blood orb names the sentinel that summoned it", async () => {
  await boot();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const core = PluginManager.getCoreApi();
  const api = new Proxy({ core }, { get: (target, key) => key in target ? target[key] : () => {} });
  const refinery = require("../plugins/quests/bmr/Refinery.TheBloodMoonRises")(api, () => 0);
  const messages = [];
  const attrs = new Map([["the-blood-moon-rises:refinery-progress", { started: true, phase: "fight", killed: [] }]]);
  const player = {
    getAttribute: (key) => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    sendMessage: (text) => messages.push(text), getLocation: () => new core.Location(0, 0, 0),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage() {} }) }),
  };
  const area = new refinery.RefineryArea(player);
  const sentinel = (id) => ({ getId: () => id, getLocation: () => new core.Location(0, 0, 0) });
  area.cast.set(3, sentinel(core.NpcIdentifiers.VYREWATCH_SENTINEL_17));
  area.cast.set(4, sentinel(core.NpcIdentifiers.VYREWATCH_SENTINEL_18));
  try {
    while (area.orbs.length === 0 && area.ticks < 200) area.process(player);
    assert.deepEqual(messages, ["@mes_hl_red@A vyrewatch sentinel summons a magical blood orb!</col>"]);
    area.cast.delete(4);
    const orbs = area.orbIndex;
    while (area.orbIndex === orbs && area.ticks < 400) area.process(player);
    assert.equal(messages.at(-1), "@mes_hl_red@The vyrewatch sentinel summons a magical blood orb!</col>");
  } finally {
    for (const orb of area.orbs) core.ObjectManager.deregister(orb.object, true);
    area.destroy?.();
  }
});
