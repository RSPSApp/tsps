// Run after `yarn build`: node --test tests/blowpipe-ammo-saving.test.cjs
// The league effects that keep or give back ammunition and charges, on real blowpipe attacks with every
// plugin loaded: a dart and a scale a shot, each on its own roll. And on shots out of Dizana's quiver.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { GameConstants } = require("../dist/game/GameConstants");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { Location } = require("../dist/game/model/Location");
const { Misc } = require("../dist/util/Misc");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");

const HILL_GIANT = 2098;
const TOXIC = 12926;
const RUNE_DART = 811;
const HELD = 100;
const DART = "ranged:ammo-saving";
const SCALE = "combat:consume-charge";
const ARCHERS_EMBRACE = { league: 4, relics: { 3: 1 } };
const QUICK_SHOT = { league: 2, relics: { 2: 1 } };
const MASTERY = { league: 5, masteries: { melee: 0, ranged: 1, magic: 0 } };
const REGENERATE = { league: 6, pacts: ["talent_regen_ammo_chance"] };

let core;
let BlowpipeState;
let Pacts;
let Quiver;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  await new NpcDefinitionLoader().load();
  GameConstants.setWorldProfile("league");
  PluginManager.pluginConfigCache = { "league:type": 6 };
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PluginManager.emitServerStartup({});
  core = PluginManager.getCoreApi();
  BlowpipeState = require("../plugins/items/ToxicBlowpipe.plugin")._test.BlowpipeState;
  Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
  Quiver = require("../plugins/items/DizanasQuiver.plugin");
});
after(() => PluginManager.emitServerShutdown({}));

/**
 * One attack on a Hill Giant with a blowpipe of 100 darts and scales, no Ava's device and a shot that
 * spends a scale. Only the rolls made while an event of `lucky` is asked succeed.
 */
function attack(t, { league, relics, masteries, pacts, pipe = TOXIC, special = false }, lucky) {
  const player = new Player(null);
  player.setUsername("blowpiper");
  player.setProfile(league ? "league" : "main");
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  if (league) player.setAttribute("league:type", league);
  if (relics) player.setAttribute("league:relics", relics);
  if (masteries) player.setAttribute("league:masteries", masteries);
  if (pacts) Pacts.save(player, pacts.map((varbit) => Pacts.nodes.find((node) => node.varbit === varbit).index));
  const skills = player.getSkillManager();
  for (const skill of [core.Skill.RANGED, core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 99, false);
    skills.setCurrentLevels(skill, 99, false);
  }
  const item = new core.Item(pipe, 1);
  BlowpipeState.write(item, { scales: HELD, dartId: RUNE_DART, dartAmount: HELD });
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, item);
  player.setWeapon(core.WeaponInterfaces.BLOWPIPE);
  player.setFightType(core.FightType.BLOWPIPE_RAPID);
  core.BonusManager.update(player);
  player.getCombat().setRangedWeapon(core.RangedWeapon.getFor(player));
  if (special) {
    core.CombatSpecial.assign(player);
    player.setSpecialPercentage(100);
    player.setSpecialActivated(true);
  }

  const target = new NPC(HILL_GIANT, new Location(3200, 3203, 0));
  const hits = [];
  target.getCombat().getHitQueue().addPendingHit = (hit) => hits.push(hit);
  player.getCombat().target = target;
  const regenerated = [];
  const emit = PluginManager.emitCustomEvent;
  const mocks = [
    t.mock.method(CombatFactory, "validTarget", () => true),
    t.mock.method(CombatFactory, "canAttackPermission", () => CanAttackResponse.CAN_ATTACK),
    t.mock.method(Misc, "getRandom", (range) => range),
    t.mock.method(Math, "random", () => 0.999),
    t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
      if (name === "league:pact-regenerated") regenerated.push(event.kind);
      if (!lucky.includes(name)) return emit.call(PluginManager, name, event);
      const roll = Math.random;
      Math.random = () => 0;
      try {
        return emit.call(PluginManager, name, event);
      } finally {
        Math.random = roll;
      }
    }),
  ];
  try {
    assert.equal(player.getCombat().performNewAttack(true), true, "the attack went off");
  } finally {
    for (const mock of mocks) mock.mock.restore();
    player.setRegistered(false);
    TaskManager.cancelTasks(player);
  }
  const { scales, dartAmount } = BlowpipeState.read(item);
  return { spent: [HELD - dartAmount, HELD - scales], regenerated, hits: hits.length, energy: player.getSpecialPercentage() };
}

for (const [name, who] of [
  ["Archer's Embrace", ARCHERS_EMBRACE], ["Quick Shot", QUICK_SHOT], ["the first mastery passive", MASTERY], ["Regenerate", REGENERATE],
]) {
  test(`${name}: a toxic blowpipe's dart and scale are each kept on their own roll`, (t) => {
    assert.deepEqual(attack(t, who, []).spent, [1, 1], "neither roll succeeds");
    assert.deepEqual(attack(t, who, [DART]).spent, [0, 1], "the dart's");
    assert.deepEqual(attack(t, who, [SCALE]).spent, [1, 0], "the scale's");
    assert.deepEqual(attack(t, who, [DART, SCALE]).spent, [0, 0], "both");
  });
}

test("without the effect, and outside its league, a shot spends its dart and scale", (t) => {
  for (const who of [
    {}, { league: 2 }, { league: 4 }, { league: 5 }, { league: 6 },
    { ...ARCHERS_EMBRACE, league: 5 }, { ...QUICK_SHOT, league: 4 }, { ...MASTERY, league: 4 },
  ]) {
    assert.deepEqual(attack(t, who, [DART, SCALE]).spent, [1, 1], JSON.stringify(who));
  }
});

test("Regenerate above 100% gives more than the shot spent", (t) => {
  const nodes = Pacts.nodes.filter((node) => node.varbit === "talent_regen_ammo_chance").length;
  assert.ok(nodes > 1);
  t.mock.method(Pacts, "effect", ((effect) => (player, varbit) => (varbit === "talent_regen_ammo_chance" ? 145 : effect(player, varbit)))(Pacts.effect));
  assert.deepEqual(attack(t, REGENERATE, [DART, SCALE]).spent, [-1, -1], "two of each back for one spent");
});

test("only the regenerated dart may fire a ranged echo, and never on the special", (t) => {
  const pacts = [...REGENERATE.pacts, "talent_ranged_regen_echo_chance"];
  const who = { league: 6, pacts };
  const both = attack(t, who, [DART, SCALE]);
  assert.deepEqual(both.regenerated, ["ammo", "charge"]);
  assert.equal(both.hits, 2, "the shot and one echo");
  assert.equal(attack(t, who, [SCALE]).hits, 1, "a scale fires none");
  const special = attack(t, { ...who, special: true }, [DART, SCALE]);
  assert.equal(special.energy, 50, "the special was used");
  assert.deepEqual([special.spent, special.hits], [[0, 0], 1]);
});

test("the first mastery passive keeps a Drygore blowpipe's dart too", (t) => {
  const pipe = core.ItemIdentifiers.DRYGORE_BLOWPIPE;
  assert.equal(attack(t, { ...MASTERY, pipe }, [DART]).spent[0], 0);
  assert.equal(attack(t, { ...MASTERY, pipe }, []).spent[0], 1);
});

/** One arrow of 100 shot out of Dizana's quiver, that would break: how many it cost, and the rolls made to keep it. */
function quiverShot(t, { league, relics, masteries, pacts }, roll) {
  const { Equipment, Item, ItemIdentifiers: I } = core;
  const player = new Player(null);
  player.setProfile(league ? "league" : "main");
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  if (league) player.setAttribute("league:type", league);
  if (relics) player.setAttribute("league:relics", relics);
  if (masteries) player.setAttribute("league:masteries", masteries);
  if (pacts) Pacts.save(player, pacts.map((varbit) => Pacts.nodes.find((node) => node.varbit === varbit).index));
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(I.TWISTED_BOW, 1));
  player.getEquipment().setItem(Equipment.CAPE_SLOT, new Item(I.DIZANAS_QUIVER, 1));
  player.setAttribute("dizanas-quiver", { id: I.DRAGON_ARROW, amount: HELD });
  player.getCombat().setRangedWeapon(core.RangedWeapon.getFor(player));
  const random = t.mock.method(Math, "random", () => roll);
  const breaks = t.mock.method(Misc, "getRandom", () => 0);
  try {
    CombatFactory.decrementAmmo(player, new Location(3200, 3203, 0), 1);
    return { spent: HELD - Quiver.stored(player).amount, rolls: random.mock.callCount() };
  } finally {
    random.mock.restore();
    breaks.mock.restore();
  }
}

test("each effect rolls once for a shot out of Dizana's quiver", (t) => {
  for (const who of [ARCHERS_EMBRACE, QUICK_SHOT, MASTERY, REGENERATE]) {
    assert.deepEqual(quiverShot(t, who, 0), { spent: 0, rolls: 1 }, `kept: ${JSON.stringify(who)}`);
    assert.deepEqual(quiverShot(t, who, 0.999), { spent: 1, rolls: 1 }, `spent: ${JSON.stringify(who)}`);
  }
  assert.deepEqual(quiverShot(t, { ...MASTERY, league: 4 }, 0), { spent: 1, rolls: 0 }, "outside its league");
});
