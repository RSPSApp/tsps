// Run after `yarn build`: node --test tests/wooden-blowpipes.test.cjs
// The camphor, ironwood and rosewood blowpipes (Wiki): loading, firing, unloading and Rapid Burst, with every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Location } = require("../dist/game/model/Location");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { Projectile } = require("../dist/game/model/Projectile");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const HILL_GIANT = 2098;
let core, plugin, State;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  await new NpcDefinitionLoader().load();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PluginManager.emitServerStartup({});
  core = PluginManager.getCoreApi();
  plugin = require("../plugins/items/ToxicBlowpipe.plugin")._test;
  State = plugin.BlowpipeState;
});
after(() => PluginManager.emitServerShutdown({}));

// wood, Ranged level, attack, strength, best dart, its strength, attack sequence (cache; rosewood also rsprox 235/3858)
const PIPES = [
  ["CAMPHOR", 45, 12, 2, "ADAMANT_DART", 17, 13142],
  ["IRONWOOD", 55, 16, 4, "ADAMANT_DART", 17, 13143],
  ["ROSEWOOD", 65, 22, 6, "RUNE_DART", 26, 13144],
];

function archer() {
  const player = new Player(null);
  player.setUsername("piper");
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.messages = [];
  player.sendMessage = (text) => player.messages.push(text);
  player.animations = [];
  player.performAnimation = (animation) => player.animations.push(animation.getId());
  player.graphics = [];
  player.performGraphic = (graphic) => player.graphics.push(graphic.getId());
  for (const skill of [core.Skill.RANGED, core.Skill.HITPOINTS]) {
    player.getSkillManager().setMaxLevels(skill, 99, false);
    player.getSkillManager().setCurrentLevels(skill, 99, false);
  }
  return player;
}

/** Uses an empty pipe in the inventory on darts, or the darts on the pipe, through every plugin's handler. */
function load(player, wood, dart, amount, dartsUsed = false) {
  const inventory = player.getInventory();
  const pipe = new core.Item(I[`${wood}_BLOWPIPE_EMPTY_`]);
  const darts = new core.Item(I[dart], amount);
  inventory.setItem(0, pipe);
  inventory.setItem(1, darts);
  const [used, usedWith] = dartsUsed ? [darts, pipe] : [pipe, darts];
  PluginManager.emitItemOnItem({
    player, usedItemId: used.getId(), usedWithItemId: usedWith.getId(), usedItemSlot: dartsUsed ? 1 : 0, usedWithItemSlot: dartsUsed ? 0 : 1,
    usedItem: used, usedWithItem: usedWith, handled: false,
  });
  return pipe;
}

function wield(player, pipe) {
  player.getInventory().setItem(0, new core.Item(-1, 0));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, pipe);
  player.setWeapon(core.WeaponInterfaces.BLOWPIPE);
  player.setFightType(core.FightType.BLOWPIPE_RAPID);
  core.BonusManager.update(player);
}

/** One attack on a Hill Giant three tiles away. */
function attack(t, player, special = false) {
  if (special) {
    core.CombatSpecial.assign(player);
    player.setSpecialPercentage(100);
    player.setSpecialActivated(true);
  }
  const target = new NPC(HILL_GIANT, new Location(3200, 3203, 0));
  const hits = [];
  const shots = [];
  const flights = [];
  const sounds = [];
  target.getCombat().getHitQueue().addPendingHit = (hit) => hits.push(hit);
  player.getCombat().target = target;
  const mocks = [
    t.mock.method(CombatFactory, "validTarget", () => true),
    t.mock.method(CombatFactory, "canAttackPermission", () => CanAttackResponse.CAN_ATTACK),
    t.mock.method(core.Sounds, "sendSound", (_, sound) => sounds.push([sound.getId(), sound.getDelay()])),
    t.mock.method(Projectile, "createProjectile", (...args) => {
      shots.push(args[2]);
      const flight = { start: args[3], end: args[4], angle: 16, progress: 64 };
      flights.push(flight);
      const shot = {
        withAngle: (angle) => { flight.angle = angle; return shot; },
        withProgress: (progress) => { flight.progress = progress; return shot; },
        sendProjectile: () => shot,
      };
      return shot;
    }),
  ];
  try {
    const went = player.getCombat().performNewAttack(true);
    return { went, hits, shots, flights, sounds };
  } finally {
    for (const mock of mocks) mock.mock.restore();
    player.setRegistered(false);
    TaskManager.cancelTasks(player);
  }
}

for (const [wood, level, accuracy, strength, best, dartStrength, sequence] of PIPES) {
  test(`${wood}: loads its best dart, shows its bonuses and spends one dart an attack`, (t) => {
    const player = archer();
    const pipe = load(player, wood, best, 100);
    assert.equal(pipe.getId(), I[`${wood}_BLOWPIPE`], "charged");
    assert.deepEqual(State.read(pipe), { scales: 0, dartId: I[best], dartAmount: 100 });
    assert.match(player.messages.at(-1), /^Darts: <col=007f00>.* dart x 100<\/col>\.$/);
    assert.equal(pipe.getDefinition().getRequirements()[core.Skill.RANGED.getIndex?.() ?? 4], level);
    assert.equal(pipe.getDefinition().isDoubleHanded(), true);
    wield(player, pipe);
    const bonuses = player.getBonusManager().getAttackBonus();
    assert.equal(bonuses[core.BonusManager.ATTACK_RANGE], accuracy);
    assert.equal(player.getBonusManager().getOtherBonus()[core.BonusManager.RANGED_STRENGTH], strength + dartStrength);
    const { went, hits, shots, flights } = attack(t, player);
    assert.equal(went, true);
    assert.equal(hits.length, 1);
    assert.deepEqual(shots, [core.Ammunition.getForItem(I[best]).getProjectileId()]);
    assert.deepEqual(player.animations, [sequence]);
    assert.deepEqual([flights[0].angle, flights[0].progress], wood === "ROSEWOOD" ? [15, 105] : [16, 64], "the dart's arc");
    assert.equal(State.read(pipe).dartAmount, 99);
  });

  test(`${wood}: refuses better and poisoned darts, and scales`, () => {
    const refused = ["DRAGON_DART", "AMETHYST_DART", "BRONZE_DART_P_", ...(best === "ADAMANT_DART" ? ["RUNE_DART"] : [])];
    for (const [dart, dartsUsed] of refused.flatMap((name) => [[name, false], [name, true]])) {
      const player = archer();
      const pipe = load(player, wood, dart, 10, dartsUsed);
      assert.equal(pipe.getId(), I[`${wood}_BLOWPIPE_EMPTY_`], dart);
      assert.equal(player.messages.at(-1), "You can't use that kind of dart.");
      assert.equal(player.getInventory().getAmount(I[dart]), 10, "kept");
    }
    const player = archer();
    assert.equal(load(player, wood, "ZULRAHS_SCALES", 10).getId(), I[`${wood}_BLOWPIPE_EMPTY_`]);
    assert.equal(player.getInventory().getAmount(I.ZULRAHS_SCALES), 10);
  });

  test(`${wood}: holds 16,383 darts, and the last one leaves it empty`, (t) => {
    const full = archer();
    assert.equal(State.read(load(full, wood, "IRON_DART", 20000)).dartAmount, 16383);
    assert.equal(full.getInventory().getAmount(I.IRON_DART), 20000 - 16383);
    const player = archer();
    const pipe = load(player, wood, "IRON_DART", 1);
    wield(player, pipe);
    assert.equal(attack(t, player).went, true);
    assert.equal(pipe.getId(), I[`${wood}_BLOWPIPE_EMPTY_`]);
    assert.match(player.messages.at(-1), /has run out of darts!$/);
  });

  test(`${wood}: Unload gives the darts back`, () => {
    const player = archer();
    const pipe = load(player, wood, "MITHRIL_DART", 50);
    assert.equal(pipe.getId(), I[`${wood}_BLOWPIPE`], "loaded first");
    assert.equal(player.getInventory().getAmount(I.MITHRIL_DART), 0);
    plugin.removeDarts(player, pipe, 0);
    assert.equal(player.getInventory().getAmount(I.MITHRIL_DART), 50);
    assert.equal(pipe.getId(), I[`${wood}_BLOWPIPE_EMPTY_`]);
  });
}

test("darts load used on the pipe too, but a camphor blowpipe takes adamant ones only by using it on them", () => {
  for (const [wood, dart, loads] of [
    ["CAMPHOR", "ADAMANT_DART", false], ["CAMPHOR", "MITHRIL_DART", true],
    ["IRONWOOD", "ADAMANT_DART", true], ["ROSEWOOD", "RUNE_DART", true],
  ]) {
    const player = archer();
    const pipe = load(player, wood, dart, 10, true);
    assert.equal(pipe.getId(), I[`${wood}_BLOWPIPE${loads ? "" : "_EMPTY_"}`], `${dart} on ${wood}`);
    assert.equal(player.getInventory().getAmount(I[dart]), loads ? 0 : 10);
    if (!loads) assert.equal(player.messages.at(-1), "You can't use that kind of dart.");
  }
});

test("Rapid Burst: two hits and two darts for 25% energy, at ordinary accuracy and damage", (t) => {
  const player = archer();
  const pipe = load(player, "ROSEWOOD", "RUNE_DART", 100);
  wield(player, pipe);
  const { went, hits, shots, flights, sounds } = attack(t, player, true);
  assert.equal(went, true);
  assert.equal(hits.reduce((sum, hit) => sum + hit.getHits().length, 0), 2);
  // rsprox 235/3858: two projectiles 3486 from 32 and 47, the dart's sound at 0 and 15, nothing on the player.
  assert.deepEqual(shots, [3486, 3486]);
  assert.deepEqual(flights.map((flight) => [flight.start, flight.angle, flight.progress]), [[32, 15, 105], [47, 15, 105]]);
  assert.equal(flights[1].end - flights[0].end, 15);
  assert.deepEqual(sounds, [[2696, 0], [2696, 15]]);
  assert.deepEqual(player.animations, [13145]);
  assert.deepEqual(player.graphics, []);
  assert.equal(State.read(pipe).dartAmount, 98);
  assert.equal(player.getSpecialPercentage(), 75);
  const special = core.CombatSpecial.getById("rosewood_blowpipe");
  assert.equal(special.getAccuracyMultiplier(), 1);
  assert.equal(special.getStrengthMultiplier(), 1);
});

test("Rapid Burst's last two darts empty the pipe; with one dart it doesn't fire nor cost energy", (t) => {
  const player = archer();
  const pipe = load(player, "ROSEWOOD", "RUNE_DART", 2);
  wield(player, pipe);
  assert.equal(attack(t, player, true).went, true);
  assert.equal(pipe.getId(), I.ROSEWOOD_BLOWPIPE_EMPTY_);
  const one = archer();
  const last = load(one, "ROSEWOOD", "RUNE_DART", 1);
  wield(one, last);
  assert.notEqual(attack(t, one, true).went, true);
  assert.equal(State.read(last).dartAmount, 1);
  assert.equal(one.getSpecialPercentage(), 100);
});
