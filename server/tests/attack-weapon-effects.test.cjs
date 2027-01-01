// Run after `yarn build`: node --test tests/attack-weapon-effects.test.cjs
// An effect that belongs to a weapon follows the weapon the attack was made with (PendingHit.getAttackWeapon), and
// damage that is no weapon's attack has none of them.
// Real engine: every plugin loaded, a real Player, Equipment and PendingHit.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { RangedCombatMethod } = require("../dist/game/content/combat/method/impl/RangedCombatMethod");
const { RangedWeapon, Ammunition } = require("../dist/game/content/combat/ranged/RangedData");

const HITPOINTS = 500;
let core, I, player;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.CombatPoisonData.init(); // GameBuilder does this at startup
  PM.emitServerStartup({});
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  player = new Player(new PlayerSession(channel));
  player.setIndex(9480);
  player.setUsername("attackweapon");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3222, 3218, 0));
});
after(() => {
  core.TaskManager.cancelTasks(player.getIndex());
  player.setRegistered(false);
  PM.emitServerShutdown({});
});

function wear(slot, id, amount = 1) {
  player.getEquipment().setItem(slot, new core.Item(id, id > 0 ? amount : 0));
  core.WeaponInterfaceManager.assign(player);
  player.getCombat().setRangedWeapon(RangedWeapon.getFor(player));
  player.getCombat().setAmmunition(Ammunition.getFor(player));
}
const wield = (id) => wear(core.Equipment.WEAPON_SLOT, id);

function monster(id) {
  const npc = core.NPC.create(id, new core.Location(3224, 3218, 0));
  npc.setMaxHitpoints(HITPOINTS);
  npc.setHitpoints(HITPOINTS);
  return npc;
}

/** A 10 made with the weapon. */
function attack(npc, weapon, { ranged = false, ...config } = {}) {
  wield(weapon);
  const method = ranged ? new RangedCombatMethod() : core.CombatFactory.MELEE_COMBAT;
  return new core.PendingHit(player, npc, method, { delay: 1, rollAccuracy: false, damage: 10, ...config });
}

/** What the hit does as it lands, the weapon since put away. */
function lands(npc, hit) {
  wield(-1);
  PM.emitNpcHitModify(npc, hit);
  return hit.getTotalDamage();
}

function awakeAltar() {
  const npc = monster(core.NpcIdentifiers.MAN);
  npc.__skotizoLair = { fight: { altarOf: () => ({ awake: true }), boss: null, player, stopped: false, stats: {} } };
  return npc;
}

test("Arclight's hit puts an awake altar out; damage that is no weapon's attack does not", () => {
  let altar = awakeAltar();
  assert.equal(lands(altar, attack(altar, I.ARCLIGHT)), HITPOINTS);

  altar = awakeAltar();
  const cannonball = attack(altar, I.ARCLIGHT, { ranged: true, experience: false, noWeapon: true, handleAfterHitEffects: false });
  assert.equal(cannonball.getAttackWeapon(), null);
  PM.emitNpcHitModify(altar, cannonball);
  assert.equal(cannonball.getTotalDamage(), 10, "a cannonball fired with Arclight in hand");
});

test("an attack keeps the weapon it was made with when that weapon's last charge is spent", () => {
  const altar = awakeAltar();
  const hit = attack(altar, I.ARCLIGHT);
  player.getEquipment().get(core.Equipment.WEAPON_SLOT).setId(I.ARCLIGHT_INACTIVE_);
  PM.emitNpcHitModify(altar, hit);
  assert.equal(hit.getTotalDamage(), HITPOINTS);
});

test("a hit that follows from another one is made with the same weapon", () => {
  const npc = monster(core.NpcIdentifiers.MAN);
  const first = attack(npc, I.ARCLIGHT);
  wield(I.BRONZE_DAGGER);
  const second = new core.PendingHit(player, npc, core.CombatFactory.MELEE_COMBAT, { delay: 1, experience: false, damage: 1, rollAccuracy: false, derivedFrom: first });
  assert.equal(second.getAttackWeapon().getId(), I.ARCLIGHT);
  assert.equal(second.getAttackFightType(), first.getAttackFightType());
});

test("a demonbane attack destroys a stunned Abyssal Sire's respiratory system", () => {
  const npc = monster(require("../plugins/bosses/abyssalsire/Common.AbyssalSire").data.npcs.lung);
  npc.__sireLair = { lungs: [{ npc, dead: false }], fight: { player, tick: 5, lair: { tentacles: [] } } };
  // Of the melee weapons only a halberd reaches it, so a ranged one.
  assert.equal(lands(npc, attack(npc, I.SCORCHING_BOW, { ranged: true })), HITPOINTS);
});

test("a demonbane attack goes through a tormented demon's fire shield, another loses a fifth", () => {
  const Demons = require("../plugins/bosses/tormenteddemons/Shared.TormentedDemons");
  for (const [weapon, damage] of [[I.ARCLIGHT, 10], [I.BRONZE_DAGGER, 8]]) {
    const npc = monster([...Array(20).keys()].map((n) => 13595 + n).find((id) => Demons.isDemon(core.NPC.create(id, new core.Location(3224, 3218, 0)))));
    Demons.setPrayer(npc, "magic");
    assert.equal(lands(npc, attack(npc, weapon)), damage);
  }
});

test("a burn keeps its damage through a tormented demon's fire shield, whatever is worn", () => {
  const Demons = require("../plugins/bosses/tormenteddemons/Shared.TormentedDemons");
  for (const weapon of [I.ARCLIGHT, I.TWISTED_BOW]) for (const damage of [1, 3]) {
    const npc = monster([...Array(20).keys()].map((n) => 13595 + n).find((id) => Demons.isDemon(core.NPC.create(id, new core.Location(3224, 3218, 0)))));
    Demons.setPrayer(npc, "magic");
    const burn = attack(npc, weapon, { damage, experience: false, statusDamage: true, handleAfterHitEffects: false });
    PM.emitNpcHitModify(npc, burn);
    assert.equal(burn.getTotalDamage(), damage);
  }
});

test("Skotizo's last hit is the one that takes his last hitpoints, not damage landing after it", () => {
  const npc = monster(core.NpcIdentifiers.MAN);
  const stats = {};
  npc.__skotizoLair = { fight: { altarOf: () => null, boss: npc, player, stopped: false, stats } };
  core.CombatFactory.executeHit(attack(npc, I.CHINCHOMPA_3, { ranged: true, damage: HITPOINTS, handleAfterHitEffects: false }));
  assert.equal(stats.lastHitChinchompa, true);
  PM.emitNpcHitModify(npc, attack(npc, I.CHINCHOMPA_3, { damage: 1, statusDamage: true }));
  assert.equal(stats.lastHitChinchompa, true);
});

test("a spear's stab does full damage to the Corporeal Beast, another weapon's hit half", () => {
  for (const [weapon, damage] of [[I.ZAMORAKIAN_SPEAR, 10], [I.DRAGON_CLAWS, 5]]) {
    const npc = monster(core.NpcIdentifiers.CORPOREAL_BEAST);
    assert.equal(lands(npc, attack(npc, weapon)), damage);
  }
});

test("a leaf-bladed sword's hit, and the last broad arrow, hurt a kurask", () => {
  let npc = monster(core.NpcIdentifiers.KURASK);
  assert.equal(lands(npc, attack(npc, I.LEAF_BLADED_SWORD)), 10);

  npc = monster(core.NpcIdentifiers.KURASK);
  wear(core.Equipment.AMMUNITION_SLOT, I.BROAD_ARROWS_2);
  const shot = attack(npc, I.MAGIC_SHORTBOW, { ranged: true });
  wear(core.Equipment.AMMUNITION_SLOT, -1);
  PM.emitNpcHitModify(npc, shot);
  assert.equal(shot.getTotalDamage(), 10);
});

test("a poisoned dagger's hit poisons, by the dagger it was made with", (t) => {
  const npc = monster(core.NpcIdentifiers.MAN);
  const hit = attack(npc, I.DRAGON_DAGGER_P_);
  wield(-1);
  const poisoned = [];
  t.mock.method(core.CombatFactory, "poisonEntity", (_, severity) => { poisoned.push(severity); return true; });
  t.mock.method(Math, "random", () => 0);
  hit.setTotalDamage(3);
  core.CombatFactory.executeHit(hit);
  assert.equal(poisoned.length, 1);
});
