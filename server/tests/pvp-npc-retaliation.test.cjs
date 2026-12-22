// Run after `yarn build`: node --test tests/pvp-npc-retaliation.test.cjs
// A deployed pvp_fighter bot, real ticks: a monster that attacks it is fought steadily (no Stand clicks
// cancelling the fight), and an NPC that merely faces it, with no Attack option, is ignored without errors.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const Effects = require("../plugins/bots/bot-scripts/pvp/PvpEffects.BotScripts");

const AT = { x: 3100, y: 3800 };
const MOLANISK = 1; // attackable, has an Attack option
const OPEN_GROUND = { x: 3091, y: 3797 }; // nothing solid within five tiles
const BANKER = 766; // Talk-to, Bank, Collect

let core;
// The scripts run on the clock: every tick is 600 ms of it, as in tests/helpers/pvp-golden.cjs.
const START_CLOCK = 1_800_000_000_000;
let clock = START_CLOCK;
Date.now = () => clock;
performance.now = () => clock - START_CLOCK;
const step = () => { clock += 600; core.World.process(); };
let nextName = 1;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "Bots:allowedActivities": ["developer"] };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  RegionManager.init();
  for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) RegionManager.loadMapFiles(AT.x + dx, AT.y + dy);
  core = PM.getCoreApi();
  core.World.processCycle = 1000;
  clock = START_CLOCK + 3_600_000;
  step();
  step();
});
after(() => PM.emitServerShutdown({}));

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deployBot(kit = "main_whip", profile = "standard") {
  Math.random = seeded(7); // the same bot behaviour every run
  const event = {
    action: "deploy", script: "pvp_fighter", count: 1, names: [`NpcBot${nextName++}`], source: "test",
    params: { profile, kit, hotspot: "roaming", fightsPerHour: 0 },
    location: { x: AT.x, y: AT.y, z: 0 },
  };
  PM.emitCustomEvent("bots:control", event);
  if (event.error) throw new Error(event.error);
  const username = event.result.spawned[0];
  const online = () => [...core.World.getPlayers()].find((p) => p?.getUsername() === username && p.isRegistered?.());
  for (let tick = 0; tick < 6 && !online(); tick++) step();
  const bot = online();
  assert.ok(bot, "the bot spawned");
  for (let tick = 0; tick < 25; tick++) step(); // its script starts and its first frames arrive
  return bot;
}

function spawnNpc(id, bot) { // next to wherever the bot has wandered to
  const at = bot.getLocation();
  const npc = core.NPC.create(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc, true);
  step();
  return npc;
}

function stopBot(bot, npc) {
  core.World.getNpcs().remove(npc);
  const event = { action: "stop", names: [bot.getUsername()], source: "test" };
  PM.emitCustomEvent("bots:control", event);
}

test("a PvP bot fights the monster that attacks it, without Stand clicks undoing the fight", () => {
  const bot = deployBot();
  const npc = spawnNpc(MOLANISK, bot);
  try {
    bot.setAutoRetaliate(false); // bots log in with it off (Spawn.Bots.js)
    npc.getCombat().attack(bot);
    const start = npc.getHitpoints();
    Effects.startTrace();
    let targeting = 0;
    let ticks = 0;
    for (; ticks < 30 && npc.getHitpoints() > 0; ticks++) { // until the monster dies
      if (npc.getCombat().getTarget() !== bot) npc.getCombat().attack(bot); // a monster keeps coming at a bot that walks off
      step();
      if (bot.getCombat().getTarget() === npc) targeting++;
    }
    const raw = Effects.stopTrace();
    const effects = raw.filter((e) => e.player === bot.getUsername()).map((e) => e.effect);
    assert.ok(effects.includes("attack"), `the bot clicked Attack on the monster: ${effects}`);
    assert.equal(effects.filter((e) => e === "stand").length, 0, `no Stand clicks while it fights the monster: ${effects}`);
    assert.ok(ticks >= 6 && targeting >= ticks - 3, `it keeps the monster as its target (${targeting}/${ticks} ticks)`);
    assert.ok(npc.getHitpoints() < start, "the monster took damage");
  } finally {
    stopBot(bot, npc);
  }
});

test("an NPC with no Attack option that faces the bot is ignored: no click, no error", () => {
  const bot = deployBot();
  const npc = spawnNpc(BANKER, bot);
  try {
    npc.setMobileInteraction(bot);
    Effects.startTrace();
    for (let tick = 0; tick < 10; tick++) step();
    const effects = Effects.stopTrace().filter((e) => e.player === bot.getUsername() && e.effect === "attack");
    assert.deepEqual(effects, [], "no Attack click on a banker");
  } finally {
    stopBot(bot, npc);
  }
});

for (const scenario of ["spare bolts", "no bolts", "frozen without food", "blocked retreat"]) {
  test(`a maxed PKer defends against a skeleton (${scenario})`, () => {
    const bot = deployBot("max_range_tank", "elite");
    // It wanders among rocks. Frozen with one between it and the skeleton, neither can reach the other.
    bot.moveTo(new core.Location(OPEN_GROUND.x, OPEN_GROUND.y, 0));
    step();
    const npc = spawnNpc(core.NpcIdentifiers.SKELETON, bot);
    try {
      bot.setAutoRetaliate(false);
      // Recoil damage would make a passive bot look like it fought back.
      bot.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(-1, 0));
      const bag = bot.getInventory();
      const retreating = scenario === "frozen without food" || scenario === "blocked retreat";
      if (retreating) {
        bag.resetItems();
        bot.getTimers().registers(core.TimerKey.FREEZE, 30);
        if (scenario === "frozen without food") bot.performGraphic(new core.Graphic(369)); // Ice Barrage, visible to the client
      } else {
        bot.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(-1, 0));
        if (scenario === "no bolts") bag.delete(core.ItemIdentifiers.DRAGONSTONE_BOLTS_E_, 100);
      }
      bot.getEquipment().refreshItems();
      bag.refreshItems();
      bot.setHitpoints(14);
      bot.getPacketSender().sendSkill(core.Skill.HITPOINTS);
      const start = npc.getHitpoints();
      npc.getCombat().attack(bot);
      for (let tick = 0; tick < 22 && npc.getHitpoints() === start; tick++) step();
      if (scenario === "no bolts") {
        assert.equal(bot.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), -1, "unarmed after the quest-locked dagger was refused");
        assert.ok(bag.contains(core.ItemIdentifiers.RUNE_CROSSBOW), "the empty crossbow was put back in the bag");
      }
      assert.ok(npc.getHitpoints() < start, "the skeleton took damage");
      if (scenario === "spare bolts") assert.equal(bot.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getId(), core.ItemIdentifiers.DRAGONSTONE_BOLTS_E_);
      if (!retreating) assert.ok(bot.getHitpoints() > 14, "ate when injured");
    } finally {
      stopBot(bot, npc);
    }
  });
}

test("a PKer re-engages a skeleton after losing its target with Auto Retaliate off", () => {
  const bot = deployBot("max_range_tank", "elite");
  const npc = spawnNpc(core.NpcIdentifiers.SKELETON, bot);
  try {
    assert.equal(bot.autoRetaliateReturn(), false);
    bot.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(-1, 0));
    bot.getEquipment().refreshItems();
    npc.setHitpoints(500); // one bolt can deal a skeleton's 29, and a dead one is nobody's target
    npc.getCombat().attack(bot);
    for (let i = 0; i < 8 && bot.getCombat().getTarget() !== npc; i++) step();
    assert.equal(bot.getCombat().getTarget() === npc, true);
    bot.getCombat().reset();
    assert.equal(bot.getCombat().getTarget() == null, true);
    Effects.startTrace();
    for (let i = 0; i < 8 && bot.getCombat().getTarget() !== npc; i++) step();
    const actions = Effects.stopTrace();
    assert.ok(actions.some(e => e.player === bot.getUsername() && e.effect === "attack"));
    assert.equal(bot.getCombat().getTarget() === npc, true);
    assert.equal(bot.autoRetaliateReturn(), false);
  } finally {
    stopBot(bot, npc);
  }
});
