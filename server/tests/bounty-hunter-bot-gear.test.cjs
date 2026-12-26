// Run after `yarn build`: node --test tests/bounty-hunter-bot-gear.test.cjs
// The crater's bots and the Bounty Hunter equipment (plan/pvp/data/bounty-hunter-gear.json): every piece of it comes up on
// some kit, the bot can wear and fire what it is given, and its script draws each weapon that has a special. Then the
// weapons themselves on the real engine: the imbued specials' figures and Morrigan's thrown weapons, which are never used
// up (Wiki, each weapon's own page).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const GEAR = require("../plugins/player-sdk/plan/pvp/data/bounty-hunter-gear.json");
const COMBAT = require("../plugins/bots/bot-scripts/pvp-fighter/data/combat.json");

const ARENA = [3446, 4005];
const MAXED = [99, 99, 99, 99, 99, 99, 99];
let core, I, bountyHunterGear, plan;
let next = 9800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
  ({ bountyHunterGear } = require("../plugins/player-sdk/plan/pvp/Minigames.PlanPvp"));
  plan = require("../plugins/player-sdk/plan/pvp/World.PlanPvp").data();
});
after(() => PM.emitServerShutdown({}));

/** The kit after the swap, with the draw and the "takes the others too" roll given. */
function swapped(t, kit, draw, others) {
  const rolls = [draw, others];
  const random = t.mock.method(Math, "random", () => rolls.shift() ?? 0);
  bountyHunterGear(kit);
  random.mock.restore();
  return kit;
}
const wear = (...names) => names.map((name) => ({ id: I[name], amount: 1 }));
const ids = (entries) => entries.map((entry) => entry.id);

test("every version in the table is a real item, and some kit gets it", (t) => {
  for (const list of [GEAR.always, GEAR.sometimes]) {
    for (const [from, versions] of Object.entries(list)) {
      assert.ok(I[from] > 0, from);
      versions.forEach((name, i) => {
        assert.ok(I[name] > 0, name);
        // `sometimes` is for bots that can't wear what `always` lists: 78 Defence for the armour, 70 Attack for the dagger.
        const stats = list === GEAR.always ? MAXED : [60, name.startsWith("CORRUPTED_") ? 20 : 77, 99, 99, 99, 99, 99];
        const kit = swapped(t, { stats, equipment: wear(from), inventory: [] }, (i + 0.5) / versions.length, 0);
        assert.deepEqual(ids(kit.equipment), [I[name]], `${from} -> ${name}`);
      });
    }
  }
});

test("all (bh) equipment is there: weapons, imbued weapons, regular and corrupted armour, and the ornamented items", () => {
  const given = new Set([...Object.values(GEAR.always), ...Object.values(GEAR.sometimes)].flat());
  const pieces = Object.keys(I).filter((name) => name.endsWith("_BH_") && name !== "ABYSSAL_DAGGER_BH_");
  assert.equal(pieces.length, 32); // 28 Ancient Warriors' pieces and four imbued weapons; the 33rd, the dagger, comes poisoned (below)
  assert.deepEqual(pieces.filter((name) => !given.has(name)), []);
  for (const name of ["ABYSSAL_DAGGER_BH_P_PLUS_PLUS_", "HEAVY_BALLISTA_OR_", "ELDER_CHAOS_TOP_OR_", "ELDER_CHAOS_ROBE_OR_", "ELDER_CHAOS_HOOD_OR_", "DRAGON_CLAWS_CR_"]) {
    assert.ok(given.has(name), name);
  }
});

test("a kit never gets what its levels can't wear; the corrupted pieces need 20 Defence (Wiki)", (t) => {
  const armour = ["RUNE_FULL_HELM", "RUNE_PLATEBODY", "RUNE_PLATELEGS", "BLACK_DHIDE_BODY", "MYSTIC_ROBE_TOP"];
  for (const defence of [1, 19]) {
    const kit = swapped(t, { stats: [99, defence, 99, 99, 99, 99, 99], equipment: wear(...armour), inventory: [] }, 0, 0);
    assert.deepEqual(ids(kit.equipment), armour.map((name) => I[name]), `${defence} Defence keeps its own armour`);
  }
  for (const name of Object.keys(I).filter((key) => /^CORRUPTED_(VESTAS|STATIUSS|MORRIGANS|ZURIELS)_.*_BH_$/.test(key))) {
    assert.equal(plan.canWearWithStats([99, 19, 99, 99, 99, 99, 99], I[name]), false, name);
    assert.equal(plan.canWearWithStats([99, 20, 99, 99, 99, 99, 99], I[name]), true, name);
  }
});

test("body and legs come from one set", (t) => {
  for (const [stats, others] of [[MAXED, 1], [[99, 40, 99, 99, 99, 99, 99], 0]]) {
    const sets = [0, 0.99].map((draw) => ids(swapped(t, { stats, equipment: wear("RUNE_PLATEBODY", "RUNE_PLATELEGS"), inventory: [] }, draw, others).equipment)
      .map((id) => /statius|vesta/i.exec(core.CacheDefinitions.getItem(id).name)?.[0].toLowerCase()));
    assert.deepEqual(sets, [["statius", "statius"], ["vesta", "vesta"]]);
  }
});

test("a ballista comes with javelins, and a kit with a shield doesn't get one", (t) => {
  const kit = { stats: MAXED, equipment: wear("DRAGON_CROSSBOW"), inventory: [] };
  kit.equipment.push({ id: I.DRAGONSTONE_BOLTS_E_, amount: 95 });
  assert.deepEqual(swapped(t, kit, 0, 0).equipment, [{ id: I.HEAVY_BALLISTA_OR_, amount: 1 }, { id: I.DRAGON_JAVELIN, amount: 95 }]);
  const shielded = { stats: MAXED, equipment: wear("DRAGON_CROSSBOW", "RUNE_KITESHIELD"), inventory: [] };
  assert.deepEqual(ids(swapped(t, shielded, 0, 0).equipment), [I.MORRIGANS_JAVELIN_BH_, I.RUNE_KITESHIELD]);
});

test("the fighter draws every weapon in the table that has a special attack, with its ammunition", () => {
  const specials = Object.values(GEAR.always).concat(Object.values(GEAR.sometimes)).flat()
    .filter((name) => CombatSpecial.getForWeaponId(I[name]));
  assert.ok(specials.length >= 12, specials.join());
  for (const name of new Set(specials)) assert.ok(COMBAT.specWeapons.includes(name), name);
  for (const name of COMBAT.specWeapons) assert.ok(I[name] > 0, name);
  assert.deepEqual(COMBAT.specAmmo.HEAVY_BALLISTA_OR_[0], "DRAGON_JAVELIN");
});

function actor(t, tile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("gear" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...tile, 0));
  p.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.RANGED]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
function wields(p, id, amount = 1) {
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, amount));
  core.WeaponInterfaceManager.assign(p);
  require("../dist/game/model/equipment/BonusManager").BonusManager.update(p);
  require("../dist/game/content/combat/CombatFactory").CombatFactory.getMethod(p);
}
const weapon = (p) => p.getEquipment().get(core.Equipment.WEAPON_SLOT);

test("a throw doesn't use up Morrigan's javelin (bh) or throwing axe (bh); an ordinary thrown axe still goes", (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const target = actor(t, [ARENA[0] + 2, ARENA[1]]);
  for (const id of [I.MORRIGANS_JAVELIN_BH_, I.MORRIGANS_THROWING_AXE_BH_]) {
    const p = actor(t, ARENA);
    wields(p, id);
    for (let i = 0; i < 50; i++) CombatFactory.decrementAmmo(p, target.getLocation(), 1);
    assert.deepEqual([weapon(p).getId(), weapon(p).getAmount()], [id, 1]);
  }
  t.mock.method(Math, "random", () => 0); // breaks
  const p = actor(t, ARENA);
  wields(p, I.DRAGON_THROWNAXE, 5);
  CombatFactory.decrementAmmo(p, target.getLocation(), 1);
  assert.equal(weapon(p).getAmount(), 4);
});

test("Morrigan's (bh) weapons can't attack a monster in Lumbridge, but can attack in the crater (Wiki)", (t) => {
  const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  const LUMBRIDGE = [3225, 3235];
  const goblin = core.NPC.create(3029, new core.Location(...LUMBRIDGE));
  const fighter = (tile, id) => {
    const p = actor(t, tile);
    AreaManager.process(p); // enters the crater
    t.after(() => p.getArea()?.leave(p, true));
    if (id) wields(p, id);
    return p;
  };
  const opponent = fighter([ARENA[0] + 2, ARENA[1]]);
  for (const [id, anywhere] of [[I.MORRIGANS_JAVELIN_BH_, false], [I.MORRIGANS_THROWING_AXE_BH_, false], [I.DRAGON_THROWNAXE, true]]) {
    assert.equal(CombatFactory.canAttackByPolicy(fighter(LUMBRIDGE, id), goblin, CombatFactory.RANGED_COMBAT),
      anywhere ? CanAttackResponse.CAN_ATTACK : CanAttackResponse.CANT_ATTACK_IN_AREA, `${id} in Lumbridge`);
    assert.equal(PM.emitCanAttack(fighter(ARENA, id), opponent), null, `${id} in the crater`);
  }
});

test("Morrigan's javelin (bh) is still held after its special", (t) => {
  const p = actor(t, ARENA);
  const target = actor(t, [ARENA[0] + 2, ARENA[1]]);
  wields(p, I.MORRIGANS_JAVELIN_BH_);
  p.setSpecialPercentage(100);
  p.setSpecialActivated(true);
  const method = CombatSpecial.getForWeaponId(I.MORRIGANS_JAVELIN_BH_).getCombatMethod();
  method.start(p, target);
  method.finished(p, target);
  assert.equal(p.getSpecialPercentage(), 50, "it fired");
  assert.deepEqual([weapon(p).getId(), weapon(p).getAmount()], [I.MORRIGANS_JAVELIN_BH_, 1]);
});

/** Wiki, "Special attack" on each weapon's page: energy, accuracy, damage, and ticks off the next attack on a hit and on a miss. */
const IMBUED = {
  DRAGON_LONGSWORD_BH_: { drain: 15, accuracy: 1.25, damage: 1.25, hit: 1, miss: 1 },
  DRAGON_MACE_BH_: { drain: 15, accuracy: 1.25, damage: 1.5, hit: 0, miss: 0, defence: 0.6 },
  BARRELCHEST_ANCHOR_BH_: { drain: 50, accuracy: 2, damage: 1.25, hit: 2, miss: 0 },
};
test("the imbued longsword, mace and anchor have their own specials", (t) => {
  for (const [name, wiki] of Object.entries(IMBUED)) {
    const special = CombatSpecial.getForWeaponId(I[name]);
    assert.ok(special, `${name} has a special attack`);
    const traits = special.getTraits();
    assert.deepEqual([special.getDrainAmount(), traits.accuracyMultiplier, traits.damageMultiplier, traits.defenceRollMultiplier],
      [wiki.drain, wiki.accuracy, wiki.damage, wiki.defence], name);
    assert.notEqual(CombatSpecial.getForWeaponId(I[name.replace("BH_", "").replace(/_$/, "")]), special, "the ordinary one keeps its own");
    for (const accurate of [true, false]) {
      const p = actor(t, ARENA), target = actor(t, ARENA);
      p.getCombat().setAttackDelay(5);
      special.getCombatMethod().handleAfterHitEffects?.({ getAttacker: () => p, getTarget: () => target, isAccurate: () => accurate, getTotalDamage: () => (accurate ? 20 : 0) });
      assert.equal(p.getCombat().getAttackDelay(), 5 - (accurate ? wiki.hit : wiki.miss), `${name}, ${accurate ? "hit" : "miss"}`);
    }
  }
});
