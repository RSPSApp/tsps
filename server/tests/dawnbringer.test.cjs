// Run after `yarn build`: node --test tests/dawnbringer.test.cjs
// The Dawnbringer (plugins/items/Dawnbringer.plugin.js): a powered staff with no charges, its built-in spell as live
// casts it, and Pulsate (plugins/combat/specials/Dawnbringer.SpecialAttack.js) with the special's own look.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.BROWSER_HOST = "1";
process.env.DISABLE_PLAYER_BOTS = "1";

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const Dawnbringer = require("../plugins/items/Dawnbringer.plugin");
const registerSpecial = require("../plugins/combat/specials/Dawnbringer.SpecialAttack");

const core = PluginManager.getCoreApi();
const registered = { resolvers: [], custom: {}, special: null };
/** What "combat-special:can-use" answers (Verzik's room in the game). */
let allowSpecial = true;
const projectiles = [];
const areaSounds = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const api = {
    core,
    registerCombatMethodResolver: (resolver) => registered.resolvers.push(resolver),
    onCustomEvent: (name, handler) => (registered.custom[name] = handler),
    emitCustomEvent: (name, payload) => {
      if (name === "combat-special:can-use") payload.allow = allowSpecial;
      registered.custom[name]?.(payload);
    },
    registerCombatSpecial: (config) => { registered.special = config; registered.pulsate = CombatSpecial.register(config); },
  };
  Dawnbringer.register(api);
  registerSpecial(api);
  const { Projectile } = require("../dist/game/model/Projectile");
  Projectile.prototype.sendProjectile = function () { projectiles.push(this); };
  core.Sounds.playAreaSound = (sound) => areaSounds.push(sound);
});

/** A real player wielding the Dawnbringer at `magic`, and a real NPC `distance` tiles east. */
function fight({ distance = 6, magic = 99 } = {}) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null, new core.Location(3200, 3200, 0));
  const seen = { animations: [], graphics: [], messages: [], sounds: [] };
  player.getPacketSender = () => new Proxy({}, {
    get: (_target, name) => (name === "sendSoundEffect" ? (id) => seen.sounds.push(id) : () => {}),
  });
  player.performAnimation = (animation) => seen.animations.push(animation.getId());
  player.performGraphic = (graphic) => seen.graphics.push({ id: graphic.getId(), height: graphic.getHeight?.() });
  player.sendMessage = (text) => seen.messages.push(text);
  player.getSkillManager().setCurrentLevel?.(core.Skill.MAGIC, magic, false);
  player.getEquipment().getItems()[Equipment.WEAPON_SLOT] = new Item(I.DAWNBRINGER, 1);
  const target = core.NPC.create(3106, new core.Location(3200 + distance, 3200, 0));
  target.setHitpoints(1000);
  const impacts = [];
  target.performGraphic = (graphic) => impacts.push({ id: graphic.getId(), delay: graphic.getDelay(), height: graphic.getHeight?.() });
  projectiles.length = 0;
  areaSounds.length = 0;
  return { player, target, seen, impacts };
}

/** id, start, end, heights as sent (PacketSender sends a Projectile's heights x4), angle, progress. */
const flightOf = (p) => [p.projectileId, p.delay, p.speed, p.startHeight * 4, p.endHeight * 4, p.angle, p.progress];
const shownOn = (hit) => hit.getDelay() + core.CombatFactory.hitProcessingDelay(hit);

test("Wiki: the max hit is floor((floor(Magic / 3) - 2) / 2), never under 2", () => {
  const at = (magic) => Dawnbringer._test.maxHit({ getSkillManager: () => ({ getCurrentLevel: () => magic }) });
  assert.deepEqual([at(99), at(75), at(112), at(12), at(0)], [15, 11, 17, 2, 2]);
});

test("the staff answers for the Dawnbringer only, and steps aside for Pulsate", () => {
  const [resolver] = registered.resolvers;
  const { player } = fight();
  const method = resolver.resolve(player);
  assert.ok(method, "the Dawnbringer casts its own spell");
  assert.ok(method.type() === CombatType.MAGIC);
  assert.equal(method.attackSpeed(player), 4, "Wiki: every 4 ticks");
  assert.equal(method.attackDistance(player), 7, "Wiki: 7 tiles");
  player.getEquipment().getItems()[Equipment.WEAPON_SLOT] = new Item(I.ABYSSAL_WHIP, 1);
  assert.equal(resolver.resolve(player), null, "other weapons keep theirs");
  const armed = fight().player;
  armed.isSpecialActivated = () => true;
  armed.getCombatSpecial = () => ({ getId: () => "dawnbringer" });
  assert.equal(resolver.resolve(armed), null, "the special's own method attacks");
});

test("the built-in spell needs no charges and casts with the captured look and flight", () => {
  for (const [distance, end, ticks] of [[6, 106, 4], [4, 86, 3], [8, 126, 5], [1, 56, 2]]) {
    const { player, target, seen, impacts } = fight({ distance });
    const method = registered.resolvers[0].resolve(player);
    assert.equal(method.canAttack(player, target), true, "no charges to check");
    assert.equal(seen.messages.length, 0);
    method.start(player, target);
    const [hit] = method.hits(player, target);
    assert.equal(shownOn(hit), ticks, `${distance} tiles: the hit shows ${ticks} ticks after the cast`);
    if (distance !== 6) continue;
    assert.deepEqual(seen.animations, [1167], "human_castwave_staff");
    assert.deepEqual(seen.graphics.map((g) => [g.id, g.height]), [[1543, 92]], "dawnbringer_casting at 92");
    assert.ok(seen.sounds.includes(178), "synth sound 178");
    assert.equal(projectiles.length, 1);
    assert.deepEqual(flightOf(projectiles[0]), [1544, 51, end, 92, 60, 16, 64], "dawnbringer_projectile as captured");
    const accurate = hit.isAccurate();
    assert.deepEqual(impacts, [accurate ? { id: 1545, delay: end, height: 60 } : { id: 85, delay: end, height: 124 }],
      "the impact goes with the cast, delayed to the projectile's end");
    // The shared powered-staff method also plays the cast sound round the caster; only the impact's is checked here.
    const impactSounds = areaSounds.filter((s) => s.soundId !== 178);
    assert.deepEqual(impactSounds.map((s) => [s.soundId, s.delay, s.radius]), [[accurate ? 1460 : 227, end, 10]]);
  }
});

test("Pulsate: 35% energy, the special's look on the staff's flight, its hit when the projectile lands", () => {
  const special = registered.special;
  assert.equal(special.id, "dawnbringer");
  assert.equal(special.drainAmount, 35, "Wiki and Leagues V: 35%");
  assert.equal(special.traits.maxHitOverride, 150);
  assert.equal(special.traits.minimumDamageMultiplier, 0.5, "Wiki: 75-150");
  assert.equal(special.traits.guaranteedHit, true);
  const method = special.combatMethod;
  const { player, target, seen, impacts } = fight({ distance: 6 });
  allowSpecial = false;
  assert.equal(method.canAttack(player, target), false, "only where Verzik's room allows it");
  allowSpecial = true;
  assert.equal(method.canAttack(player, target), true);
  const before = player.getSpecialPercentage();
  method.start(player, target);
  assert.equal(player.getSpecialPercentage(), before - 35);
  assert.deepEqual(seen.animations, [1167]);
  assert.deepEqual(seen.graphics.map((g) => [g.id, g.height]), [[1546, 92]], "dawnbringer_casting_spec");
  assert.ok(seen.sounds.includes(178));
  assert.equal(projectiles.length, 1);
  assert.deepEqual(flightOf(projectiles[0]), [1547, 51, 106, 92, 60, 16, 64], "dawnbringer_projectile_spec on the staff's flight");
  assert.deepEqual(impacts, [{ id: 1548, delay: 106, height: 60 }], "dawnbringer_impact_spec with the cast");
  assert.deepEqual(areaSounds.map((s) => [s.soundId, s.delay, s.radius]), [[1460, 106, 10]]);
  const [hit] = method.hits(player, target);
  assert.equal(shownOn(hit), 4, "6 tiles: 4 ticks, as the staff's spell");
  assert.equal(method.attackSpeed(player), 4, "the next cast 4 ticks later");
  assert.equal(method.attackDistance(player), 7);
  player.getFightType = () => ({ getStyle: () => core.FightStyle.DEFENSIVE });
  assert.equal(method.attackDistance(player), 9, "as far as the staff: 9 on Longrange");
});

// Wiki: "inflicting 75-150 hitpoints of damage". A magic special takes the selected spell's max hit unless it names its
// source: before, Pulsate rolled against no spell and always hit 1.
test("Pulsate rolls 75-150, armed through the registered special, whatever spell is selected", () => {
  const { player, target } = fight({ distance: 6, magic: 1 });
  player.setCombatSpecial(registered.pulsate);
  player.setSpecialActivated(true);
  const method = registered.special.combatMethod;
  const rolled = Array.from({ length: 60 }, () => method.hits(player, target)[0].getTotalDamage());
  assert.ok(rolled.every((damage) => damage >= 75 && damage <= 150), `75-150: ${rolled}`);
  assert.ok(Math.max(...rolled) > 120, `reaches the top of the range: ${Math.max(...rolled)}`);
});
