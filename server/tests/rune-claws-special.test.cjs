// Run after `yarn build`: node --test tests/rune-claws-special.test.cjs
//
// Wiki (Rune claws): Impale consumes 25% energy, "deals 10% increased damage" and
// "increases the time until the next attack by one tick" — no Attack/Strength level
// boost. Real plugins and a real Player wielding rune claws.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("Impale: 25 drain, 10% more damage, no level boost, next attack one tick later", () => {
  const p = new Player(new BotPlayerSession());
  p.setUsername("runeclawimpale");
  p.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_CLAWS, 1));
  WeaponInterfaceManager.assign(p);
  p.setSpecialPercentage(100);
  p.setSpecialActivated(true);
  const spec = p.getCombatSpecial();
  assert.ok(spec, "Impale is registered for rune claws");
  assert.equal(spec.getDrainAmount(), 25);
  const traits = spec.getTraitsFor(p);
  assert.equal(traits.damageMultiplier, 1.1, "10% increased damage");
  assert.equal(traits.attackLevelMultiplier, undefined, "no Attack level boost");
  assert.equal(traits.strengthLevelMultiplier, undefined, "no Strength level boost");
  assert.equal(traits.attackSpeedTicks, 5, "claws' usual 4 ticks plus one");
  assert.equal(spec.getCombatMethod().attackSpeed(p), 5, "the method's own speed is likewise one tick slower than usual");
  const target = new core.NPC(core.NpcIdentifiers.MAN, new core.Location(3222, 3218, 0));
  new PendingHit(p, target, spec.getCombatMethod());
});
