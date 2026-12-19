// Run after `yarn build`: node --test tests/guthix-rest-drink-lines.test.cjs
// Guthix rest's own drink lines (docs/potion-drink-lines.md#guthix-rest): rsprox local 1002634 (rev 243)
// ticks 8753-8759 and rsprox.net 1858 (rev 227).
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
const { Item } = require('../dist/game/model/Item');
const { Skill } = require('../dist/game/model/Skill');
const { TimerKey } = require('../dist/util/timers/TimerKey');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(process.cwd());
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PluginManager.emitServerStartup({});
});

after(() => PluginManager.emitServerShutdown({}));

const DRINK = 'spam: You drink the herbal tea.';
const ENERGY = 'spam: The potion restores some energy.';
const BOOST = 'spam: The tea boosts your hitpoints.';
const MAXED = 'spam: Your hitpoints are already boosted to maximum.';

/** A player who may drink Guthix rest (One Small Favour's deal made), base Hitpoints `base`. */
function drinker(t, { base = 69, hp = base, energy = 100 } = {}) {
  const p = new Player(null);
  const out = [];
  p.setRegistered(true);
  p.setAttribute('quest.one_small_favour.stage', 80);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true }));
  t.mock.method(p, 'sendMessage', (m) => out.push(`game: ${m}`));
  t.mock.method(p, 'performAnimation', () => {});
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendTypedMessage', (type, m) => { out.push(`spam: ${m}`); return sender; });
  const configs = [];
  t.mock.method(sender, 'sendConfig', (id, value) => { configs.push([id, value]); return sender; });
  p.getSkillManager().setMaxLevel(Skill.HITPOINTS, base);
  p.getSkillManager().setCurrentLevel(Skill.HITPOINTS, hp, false);
  p.setRunEnergyUnits(energy * 100);
  t.after(() => { p.setRegistered(false); TaskManager.cancelTasks(p); });
  return { p, out, configs };
}

/** Drinks the cup in slot 0 and returns the chat lines it sent; clears the drink delays for the next one. */
function drink(f, itemId) {
  f.out.length = 0;
  if (itemId !== undefined) f.p.getInventory().setItem(0, new Item(itemId, 1));
  const item = f.p.getInventory().getItems()[0];
  assert.equal(PluginManager.emitItemAction({ player: f.p, item, itemId: item.getId(), slot: 0, clickType: 1, handled: false }), true);
  f.p.getTimers().cancel(TimerKey.POTION);
  f.p.getTimers().cancel(TimerKey.FOOD);
  return [...f.out];
}

const hp = (f) => f.p.getSkillManager().getCurrentLevel(Skill.HITPOINTS);
const slot0 = (f) => f.p.getInventory().getItems()[0]?.getId();

test('local 1002634 t8753-8759: (3) restores energy and boosts, then (2) and (1) at the maximum, leaving the cup', (t) => {
  // Base 69 Hitpoints, 98.75% run energy; the (3) takes Hitpoints to 74 and energy to 100%.
  const f = drinker(t, { base: 69, hp: 69, energy: 98.75 });
  assert.deepEqual(drink(f, I.GUTHIX_REST_3_), [DRINK, ENERGY, BOOST]);
  assert.equal(hp(f), 74);
  assert.equal(f.p.getRunEnergyUnits(), 10000);
  assert.equal(slot0(f), I.GUTHIX_REST_2_);
  assert.deepEqual(drink(f), [DRINK, MAXED]);
  assert.equal(slot0(f), I.GUTHIX_REST_1_);
  // The last cup: the same two lines, no "You have finished your potion.", and the empty cup.
  assert.deepEqual(drink(f), [DRINK, MAXED]);
  assert.equal(hp(f), 74);
  assert.equal(slot0(f), I.EMPTY_CUP);
});

test('rsprox.net 1858: at full Hitpoints and full energy a (3) sends the drink and boost lines only', (t) => {
  const f = drinker(t, { base: 99, hp: 99, energy: 100 });
  assert.deepEqual(drink(f, I.GUTHIX_REST_3_), [DRINK, BOOST]);
  assert.equal(hp(f), 104);
});

test('below base Hitpoints the tea heals up to the base only, and says it boosts (ours)', (t) => {
  const f = drinker(t, { base: 69, hp: 66, energy: 100 });
  assert.deepEqual(drink(f, I.GUTHIX_REST_4_), [DRINK, BOOST]);
  assert.equal(hp(f), 69);
});

test('a Guthix rest dose is not a tracking_potions_sipped dose', (t) => {
  const f = drinker(t);
  drink(f, I.GUTHIX_REST_4_);
  assert.equal(Number(f.p.getAttribute('potions:sipped')) || 0, 0);
  assert.deepEqual(f.configs.filter(([id]) => id === 4519), []);
});
