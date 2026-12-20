// Run after `yarn build`: node --test tests/pvp-tick-eat.test.cjs
//
// Veteran and elite PvP bots tick-eat: they eat above their usual line when a hit that could kill them is coming.
// Before the bots moved to the player SDK they read the server's queued damage; a client cannot, so they go by what
// a player sees: someone is attacking them and their hitpoints are no more than the biggest hit they have taken in
// the fight. These fights are real players on a real world: the attack, the hits and the eat click.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { asTurn, playerServer } = require("../plugins/player-sdk/Queries.PlayerSdk");
const { EatFoodActionNode } = require("../plugins/bots/bot-scripts/pvp/EatFoodActionNode.BotScripts");

// Level 20 Wilderness, open ground north of the Edgeville ditch.
const AT = { x: 3094, y: 3660 };
let core;
let nextIndex = 2300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
});
after(() => PM.emitServerShutdown({}));

function fighter(name, dx, strength) {
  const p = new Player(new BotPlayerSession(), new core.Location(AT.x + dx, AT.y, 0));
  p.setUsername(`${name}${nextIndex++}`);
  p.setPlayerBot(true);
  p.setAttribute("bot-skip-persistence", true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.RANGED, core.Skill.PRAYER, core.Skill.MAGIC]) {
    const at = skill === core.Skill.STRENGTH ? strength : 99;
    p.getSkillManager().setMaxLevels(skill, at, false).setCurrentLevels(skill, at, false);
  }
  p.setHitpoints?.(99);
  assert.equal(core.World.getPlayers().add(p), true);
  for (let tick = 0; tick < 4 && p.isNeedsPlacement(); tick++) core.World.process();
  p.needsPlacement = false;
  p.setRegistered(true);
  WeaponInterfaceManager.assign(p);
  p.setArea(AreaManager.get(p.getLocation()));
  return p;
}

function cleanup(players) {
  for (const p of players) {
    TaskManager.cancelTasks(p.getIndex());
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
  }
}

const sharks = (p) => p.getInventory().getItems().filter((item) => item?.getId() === core.ItemIdentifiers.SHARK).length;

/**
 * A bot of `profileId` with four sharks is attacked by a player of its level with 1 Strength (it hits at most 1), takes one hit of `bigHit`
 * from it, then the fight goes on for a few ticks with the bot's food check every turn (its dice always roll a tick-eat).
 * Returns the hitpoints it first ate at, or null.
 */
function fight(t, profileId, bigHit, { attacked = true } = {}) {
  const bot = fighter("eater", 0, 99);
  const foe = fighter("foe", 1, 1);
  t.after(() => cleanup([bot, foe]));
  for (let slot = 0; slot < 4; slot++) bot.getInventory().set(slot, new core.Item(core.ItemIdentifiers.SHARK, 1));
  const states = new Map([[bot.getUsername(), { mode: "pvp", pvp: { profileId, kitId: "zerker_whip" } }]]);
  const state = states.get(bot.getUsername());
  const node = new EatFoodActionNode(states, null);
  const turn = () => {
    const random = Math.random;
    Math.random = () => 0;
    try {
      return asTurn(playerServer(bot), () => node.tick({ player: bot, state, nowMs: Date.now() }));
    } finally {
      Math.random = random;
    }
  };
  if (attacked) foe.getCombat().attack(bot);
  for (let tick = 0; tick < 3; tick++) { core.World.process(); turn(); }
  bot.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(bigHit, core.HitMask.RED).setSource(foe)]);
  bot.getCombat().getHitQueue().process(core.World.getProcessCycle());
  for (let tick = 0; tick < 8; tick++) {
    core.World.process();
    const hp = bot.getHitpoints();
    if (turn() === "success") {
      bot.getSession().processPackets();
      assert.equal(sharks(bot), 3, "the eat click was eaten at the bot's turn");
      return hp;
    }
  }
  return null;
}

test("an elite bot attacked within the reach of the biggest hit it has taken eats above its usual line", (t) => {
  // Elite eats at 39 HP of 99 by its usual line; after a 50 it is at 49 or less, inside another 50.
  const ateAt = fight(t, "elite", 50);
  assert.ok(ateAt !== null, "it tick-ate");
  assert.ok(ateAt > 39, `it ate above its usual line (at ${ateAt})`);
});

test("a veteran tick-eats too; a standard bot keeps to its usual line", (t) => {
  const veteran = fight(t, "veteran", 50); // usual line 47 of 99
  assert.ok(veteran !== null && veteran > 47, `veteran ate at ${veteran}`);
  assert.equal(fight(t, "standard", 50), null, "standard (40 of 99) does not tick-eat");
});

test("no tick-eat outside the reach of the biggest hit, or with nobody attacking", (t) => {
  assert.equal(fight(t, "elite", 20), null, "at 79 HP a 20 cannot kill it");
  assert.equal(fight(t, "elite", 50, { attacked: false }), null, "nobody is swinging at it");
});
