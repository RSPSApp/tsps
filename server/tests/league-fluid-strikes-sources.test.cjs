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

test("a combat hit is cut once, with the incoming-damage modifiers, and not again where it lands", () => {
  const { applyIncomingDamageModifiers } = require("../dist/game/content/combat/EquipmentEffects");
  const owner = wearer();
  const hit = new core.HitDamage(20, core.HitMask.RED);
  applyIncomingDamageModifiers(owner, hit, {});
  assert.equal(hit.getDamage(), 17, "cut where main cut it, before anything reads the hit");
  applyIncomingDamageModifiers(owner, hit, {});
  assert.equal(hit.getDamage(), 17, "a second pass does not cut it again");
  assert.equal(owner.decrementHealth(hit).getDamage(), 17, "nor does its landing");
  assert.equal(owner.getHitpoints(), 82);
  const low = wearer();
  low.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 20, false);
  low.setHitpoints(20);
  const fatal = new core.HitDamage(20, core.HitMask.RED);
  applyIncomingDamageModifiers(low, fatal, {});
  assert.equal(fatal.getDamage(), 20, "a fatal combat hit is not cut");
});

// Finding on #8399: ring of recoil, Vengeance, Smite, XP and the escape crystal read a combat hit's damage
// before it lands, so they must see the cut hit. Wiki: ring of recoil returns 10% + 1 and Vengeance 75% of the
// damage taken; the player takes 17 of a 20, so 2 and 12.
test("an NPC's 20 cut to 17: the ring of recoil returns 2 and Vengeance 12", () => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { Equipment } = require("../dist/game/model/container/impl/Equipment");
  const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3222, 3218));
  player.setIndex(3301);
  player.setUsername("fluidvenger");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  leagueOf.set(player, 2);
  player.setAttribute("league:relics", { 2: 2 });
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setHitpoints(99);
  player.getEquipment().set(Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
  player.setHasVengeance(true);
  const npc = NPC.create(NpcIdentifiers.MAN, new core.Location(3223, 3218));
  npc.setIndex(3300);
  npc.setRegistered(true);
  npc.setHitpoints(500);
  try {
    const hit = new PendingHit(npc, player, CombatFactory.getMethod(npc), { damage: 20, rollAccuracy: false, delay: 0 });
    CombatFactory.executeHit(hit);
    player.getCombat().getHitQueue().process(2_000_001);
    assert.equal(player.getHitpoints(), 99 - 17, "the player takes the cut hit");
    npc.getCombat().getHitQueue().process(2_000_002);
    assert.equal(npc.getHitpoints(), 500 - 2 - 12, "recoil 2 + Vengeance 12 land on the NPC");
    assert.equal(player.getAttribute(CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), 2, "the ring spends 2 charges");
    assert.equal(player.hasVengeanceReturn(), false);
  } finally {
    player.setRegistered(false);
    npc.setRegistered(false);
  }
});

test("poison and venom ticks from the real CombatPoisonEffect are cut", () => {
  const { CombatPoisonEffect } = require("../dist/game/task/impl/CombatPoisonEffect");
  const tickUntilHit = (player) => {
    const before = player.getHitpoints();
    const effect = new CombatPoisonEffect(player);
    for (let tick = 0; tick < 200 && player.getHitpoints() === before; tick++) {
      effect.execute();
      player.getCombat().getHitQueue().process(3_000_000 + tick);
    }
    effect.stop();
    return before - player.getHitpoints();
  };
  const registered = (player) => { player.isRegistered = () => true; player.sendMessage = () => {}; return player; };
  const poisoned = registered(wearer());
  poisoned.setPoisonDamage(30); // a first hit of 6 (severity 30)
  assert.equal(tickUntilHit(poisoned), 5, "poison 6 -> 5");
  const venomed = registered(wearer());
  venomed.setVenomed(true);
  venomed.setPoisonDamage(8);
  assert.equal(tickUntilHit(venomed), 7, "venom 8 -> 7");
});
