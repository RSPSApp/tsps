// Run after `yarn build`: node --test tests/sigils-effects.test.cjs
//
// The passive damage sigils (docs/deadman-sigils.md): Consistency, Aggression, Resistance, Titanium through the real combat damage hook.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const DATA = require("../plugins/items/sigils/data/sigils.json");

let core;
let next = 9200;
before(async () => {
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "armageddon" };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function actor(t, ...sigils) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(next++);
  player.setUsername("sigfx" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => player.setRegistered(false));
  for (const name of sigils) player.getInventory().add(new core.Item(DATA.sigils.find((entry) => entry.name === `Sigil of ${name}`).attuned, 1), false);
  return player;
}
const monster = { isPlayer: () => false, isNpc: () => true };
/** The damage a hit of `base` ends as. */
function hit(attacker, target, base) {
  const damage = new HitDamage(base, core.HitMask.RED);
  PluginManager.emitCombatHitDamage({ attacker, target, combatType: null, hit: null, damage, accurate: base > 0 });
  return damage.getDamage();
}

test("Consistency adds 1 to a landed hit, not to a splash", (t) => {
  const p = actor(t, "Consistency");
  assert.equal(hit(p, monster, 10), 11);
  assert.equal(hit(p, monster, 0), 0);
  assert.equal(hit(actor(t), monster, 10), 10, "no sigil, no change");
});

test("Aggression: +10% dealt and +5% taken", (t) => {
  const p = actor(t, "Aggression");
  assert.equal(hit(p, monster, 20), 22);
  assert.equal(hit(monster, p, 20), 21);
});

test("Resistance and Titanium cut a monster's hit, and not a player's", (t) => {
  assert.equal(hit(monster, actor(t, "Resistance"), 20), 15);
  assert.equal(hit(monster, actor(t, "Titanium"), 20), 8);
  const other = actor(t);
  assert.equal(hit(other, actor(t, "Titanium"), 20), 20, "only monsters");
});

test("Resistance and Titanium together do not stack: the 60% cut alone", (t) => {
  assert.equal(hit(monster, actor(t, "Resistance", "Titanium"), 20), 8);
});

test("an unattuned sigil does nothing", (t) => {
  const p = actor(t);
  p.getInventory().add(new core.Item(DATA.sigils.find((entry) => entry.name === "Sigil of Consistency").unattuned, 1), false);
  assert.equal(hit(p, monster, 10), 10);
});
