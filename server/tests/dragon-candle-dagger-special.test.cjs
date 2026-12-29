// Run after `yarn build`: node --test tests/dragon-candle-dagger-special.test.cjs
//
// Wiki (Dragon candle dagger): Celebrate "consuming 25% of the user's special attack
// energy. This will always deal 0 damage." Real plugins and a real Player wielding the
// candle dagger: the special resolves, drains 25, and carries a zero damage multiplier.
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

function candlePlayer() {
  const p = new Player(new BotPlayerSession());
  p.setUsername("candledagger");
  p.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_CANDLE_DAGGER, 1));
  WeaponInterfaceManager.assign(p);
  p.setSpecialPercentage(100);
  p.setSpecialActivated(true);
  return p;
}

test("Celebrate drains 25, plays its animation and spotanim, and can never damage", (t) => {
  const p = candlePlayer();
  const spec = p.getCombatSpecial();
  assert.ok(spec, "a special is registered for the candle dagger");
  assert.equal(spec.getDrainAmount(), 25);
  const traits = spec.getTraitsFor(p);
  assert.equal(traits.damageMultiplier, 0, "Celebrate always deals 0 damage");
  const animations = [], graphics = [];
  t.mock.method(p, "performAnimation", (animation) => animations.push(animation.getId()));
  t.mock.method(p, "performGraphic", (graphic) => graphics.push(graphic.getId()));
  const target = new core.NPC(core.NpcIdentifiers.MAN, new core.Location(3222, 3218, 0));
  new PendingHit(p, target, spec.getCombatMethod());
  spec.getCombatMethod().start(p, target);
  assert.equal(p.getSpecialPercentage(), 75, "25 energy drained on use");
  assert.deepEqual(animations, [10036], "bday23_candle_special plays");
  assert.deepEqual(graphics, [2364], "fx_dagger01_candle01_special plays");
});

test("Celebrate does nothing on a free world: no drain, no animation", (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  const p = candlePlayer();
  const animations = [];
  t.mock.method(p, "performAnimation", (animation) => animations.push(animation.getId()));
  const target = new core.NPC(core.NpcIdentifiers.MAN, new core.Location(3222, 3218, 0));
  p.getCombatSpecial().getCombatMethod().start(p, target);
  assert.equal(p.getSpecialPercentage(), 100, "no energy drained on a free world");
  assert.deepEqual(animations, [], "no celebration on a free world");
});
