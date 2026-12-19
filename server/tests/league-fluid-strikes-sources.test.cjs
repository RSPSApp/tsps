// Run after `yarn build`: node --test tests/league-fluid-strikes-sources.test.cjs
// Fluid Strikes (Trailblazer League 2020): "15% less damage from all sources as long as the taken damage is
// not fatal" (Wiki). Poison, recoil and other hits queued without a combat roll land through decrementHealth too.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

let core;
let Common;
const leagueOf = new Map();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const real = PluginManager.createApi("fluid-strikes-sources-test");
  const api = new Proxy(real, {
    get: (target, key) => {
      if (key === "emitCustomEvent") {
        return (name, event) => {
          if (name === "league:profile" && leagueOf.has(event.player)) event.league = leagueOf.get(event.player);
          else if (name !== "league:profile") PluginManager.emitCustomEvent(name, event);
        };
      }
      return target[key];
    },
  });
  Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  Common.init(api);
  require("../plugins/modes/leaguerelics/Trailblazer2020.LeagueRelics")(api);
});

// Only the network is stubbed: the skill packet of a player with no connection.
const quiet = (player) => { player.getPacketSender().sendSkill = () => {}; return player; };

function wearer(pick = 2) {
  const player = quiet(new Player(null));
  leagueOf.set(player, 2);
  player.setAttribute("league:relics", { 2: pick });
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setHitpoints(99);
  return player;
}
const land = (player, damage) => player.decrementHealth(new core.HitDamage(damage, core.HitMask.GREEN));

test("a direct hit (poison, recoil, typeless) is cut by 15% for the relic's owner only", () => {
  const owner = wearer();
  const hit = land(owner, 20);
  assert.equal(hit.getDamage(), 17);
  assert.equal(owner.getHitpoints(), 82);
  assert.equal(land(wearer(1), 20).getDamage(), 20, "another tier 2 relic");
  const main = quiet(new Player(null));
  main.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  main.setHitpoints(99);
  assert.equal(land(main, 20).getDamage(), 20, "a main character");
});

test("the cut is taken against the hitpoints left at that moment: a fatal hit is not reduced", () => {
  const owner = wearer();
  owner.setHitpoints(10);
  assert.equal(land(owner, 10).getDamage(), 10, "exactly fatal");
  assert.equal(owner.getHitpoints(), 0);
  const second = wearer();
  second.setHitpoints(11);
  assert.equal(land(second, 10).getDamage(), 9, "survivable: 10 -> 9 (rounded), not fatal");
  assert.equal(second.getHitpoints(), 2);
});

test("a combat hit is cut once, not again where it lands", () => {
  const { applyIncomingDamageModifiers } = require("../dist/game/content/combat/EquipmentEffects");
  const owner = wearer();
  const hit = new core.HitDamage(20, core.HitMask.GREEN);
  applyIncomingDamageModifiers(owner, hit, {});
  assert.equal(hit.getDamage(), 20, "the roll-time modifiers no longer cut it");
  assert.equal(owner.decrementHealth(hit).getDamage(), 17);
  assert.equal(owner.getHitpoints(), 82);
});
