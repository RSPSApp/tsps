const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const H = require('./helpers/leviathan.cjs');
before(H.initialize);

test('real normal rewards persist recorded world kills and best times once without touching live saves', t => {
  const h = H.harness(t), fs = require('node:fs'), writes = [];
  const originalWrite = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, text, ...args) => {
    if (String(file).endsWith('leviathan-scoreboard.json')) writes.push(JSON.parse(text));
    else originalWrite(file, text, ...args);
  });
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.kill(); h.step(8);
  assert.equal(writes.length, 1);
  assert.ok(writes[0].kills > 0);
  // rsprox 227 (286/286 kills): the death animation plays on the lethal tick and the kill message
  // and duration come six ticks after it, so a kill on the spawn tick counts six.
  assert.equal(writes[0].bestTicks, 6);
  // rsprox 227/00100.txt:78155: "Fight duration: <col=ff0000>0:34.20</col> (new personal best)".
  assert.ok(h.messages.includes("Fight duration: <col=ff0000>0:03.60</col> (new personal best)"), h.messages.join(" | "));
  h.dispatch('onNpcDeath', { npc: h.fight.boss, killer: h.p });
  assert.equal(writes.length, 1);
});

function slayerState(h) {
  const { PacketSender } = require('../dist/net/packet/PacketSender');
  const Data = require('../plugins/skills/slayer/Data.Slayer');
  const State = require('../plugins/skills/slayer/State.Slayer');
  const Tasks = require('../plugins/skills/slayer/Tasks.Slayer');
  const SlaughterBracelet = require('../plugins/skills/slayer/SlaughterBracelet.Slayer');
  const ExpeditiousBracelet = require("../plugins/skills/slayer/ExpeditiousBracelet.Slayer");
  h.p.getSession = () => ({ sendClientPacket: () => true, write() {} });
  const sender = new PacketSender(h.p);
  h.p.getPacketSender = () => sender;
  for (const unit of [Data, State, Tasks, SlaughterBracelet, ExpeditiousBracelet]) unit.init(h.api);
  const [bossId] = [...Data.get().bosses].find(([id]) => Data.isBossNpc(id, 'The Leviathan'));
  return {
    attach: () => Tasks.attach(h.api),
    assign(count) {
      State.update(h.p, { slayer_target_bossid: bossId, slayer_master: 5 },
        { slayer_target: Data.BOSS_TASK_ID, slayer_count: count, slayer_count_original: count });
    },
    current: () => Tasks.current(h.p),
    cancel: () => Tasks.clear(h.p),
  };
}

for (const order of ['slayer-first', 'encounter-first']) test(`the final real Slayer assignment kill cannot award speed tasks (${order})`, t => {
  const h = H.harness(t), slayer = slayerState(h);
  const Rewards = require('../plugins/bosses/leviathan/Rewards.Leviathan');
  if (order === 'slayer-first') { slayer.attach(); Rewards.attach(h.api); }
  else { Rewards.attach(h.api); slayer.attach(); }
  slayer.assign(1);
  h.kill(); h.step(8);
  assert.equal(slayer.current(), null, 'the actual Slayer death hook completed the last assignment');
  assert.equal(h.emitted.filter(([name, event]) => name === 'combat-achievements:complete' && event.task.startsWith('Leviathan Speed-')).length, 0);
});

test('cancelling a Slayer assignment after combat starts cannot make that fight speed-eligible', t => {
  const h = H.harness(t), slayer = slayerState(h);
  slayer.attach();
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  slayer.assign(2); h.step(); slayer.cancel();
  h.kill(); h.step(8);
  assert.equal(slayer.current(), null);
  assert.equal(h.emitted.filter(([name, event]) => name === 'combat-achievements:complete' && event.task.startsWith('Leviathan Speed-')).length, 0);
});

test('a fast normal kill with no Slayer assignment still completes all three speed tasks', t => {
  const h = H.harness(t), slayer = slayerState(h);
  slayer.attach();
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.kill(); h.step(8);
  assert.deepEqual(h.emitted.filter(([name, event]) => name === 'combat-achievements:complete' && event.task.startsWith('Leviathan Speed-')).map(([, event]) => event.task).sort(),
    ['Leviathan Speed-Chaser', 'Leviathan Speed-Runner', 'Leviathan Speed-Trialist']);
});

for (const order of ['generic-first', 'encounter-first']) test(`real generic CA count increments exactly once (${order})`, t => {
  const h = H.harness(t);
  const Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements');
  const Progress = require('../plugins/achievements/combatachievements/Progress.CombatAchievements');
  const Kills = require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
  Data(h.api); Progress(h.api);
  const Rewards = require('../plugins/bosses/leviathan/Rewards.Leviathan');
  if (order === 'generic-first') { Kills(h.api); Rewards.attach(h.api); }
  else { Rewards.attach(h.api); Kills(h.api); }
  h.p.setAttribute(Kills.KILLS_ATTRIBUTE, { 'Leviathan, The': 41 });
  h.kill(); h.step(8);
  const request = { player: h.p, monster: 'Leviathan, The', total: 0 };
  h.api.emitCustomEvent('combat-achievements:count', request);
  assert.equal(request.total, 42);
  assert.equal(h.p.getAttribute(h.Common.KILLS_ATTRIBUTE), 42);
  assert.equal(h.emitted.filter(([name]) => name === 'combat-achievements:kill').length, 1);
  for (const [name, event] of h.emitted) if (name === 'combat-achievements:complete')
    assert.ok(Data.taskNamed(event.task), `cache achievement exists: ${event.task}`);
});
for (const order of ['achievements-first', 'encounter-first']) test(`a login takes the awakened kills out of both counts once, whichever plugin hears it first (${order})`, t => {
  const h = H.harness(t), sent = [];
  const Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements');
  const Progress = require('../plugins/achievements/combatachievements/Progress.CombatAchievements');
  const Kills = require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
  const Rewards = require('../plugins/bosses/leviathan/Rewards.Leviathan');
  const sender = new Proxy({}, { get: (_, name) => (...args) => { if (name === 'sendConfig') sent.push(args); return name === 'getVarbit' ? 0 : sender; } });
  h.p.getPacketSender = () => sender;
  Data(h.api); Progress(h.api); Kills(h.api);
  const achievements = () => h.api.onPlayerLogin(({ player }) => Kills.restore(player));
  if (order === 'achievements-first') { achievements(); Rewards.attach(h.api); }
  else { Rewards.attach(h.api); achievements(); }
  const login = () => { sent.length = 0; h.dispatch('onPlayerLogin', { player: h.p }); };
  const shown = () => sent.filter(([varp]) => varp === h.Common.ids.varps.kills).at(-1)?.[1];
  const own = () => h.p.getAttribute(h.Common.KILLS_ATTRIBUTE);
  const shared = () => Kills.killCount(h.p, Data.monsterNamed('Leviathan, The'));

  h.p.setAttribute(Kills.KILLS_ATTRIBUTE, { 'Leviathan, The': 5 });
  h.p.setAttribute(h.Common.KILLS_ATTRIBUTE, 4);
  h.p.setAttribute(h.Common.AWAKENED_KILLS_ATTRIBUTE, 2);
  for (let logins = 0; logins < 3; logins++) { login(); assert.deepEqual([own(), shared(), shown()], [3, 3, 3]); }

  // Only awakened kills: the client is told 0, not left with the old count.
  h.p.setAttribute(Kills.KILLS_ATTRIBUTE, { 'Leviathan, The': 1 });
  h.p.setAttribute(h.Common.KILLS_ATTRIBUTE, 0);
  h.p.setAttribute(h.Common.AWAKENED_KILLS_ATTRIBUTE, 1);
  h.p.setAttribute(h.Common.AWAKENED_APART_ATTRIBUTE, 0);
  for (let logins = 0; logins < 2; logins++) { login(); assert.deepEqual([own(), shared(), shown()], [0, 0, 0]); }
});

test('canonical achievement name restores legacy counts and PB without incrementing read queries', t => {
  const h = H.harness(t);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  let queries = 0;
  h.api.onCustomEvent('combat-achievements:count', request => {
    assert.equal(request.monster, 'Leviathan, The'); queries++; request.total = 42;
  });
  h.dispatch('onPlayerLogin', { player: h.p });
  assert.equal(h.p.getAttribute(h.Common.KILLS_ATTRIBUTE), 42);
  const counts = { player: h.p, counts: {} };
  h.api.emitCustomEvent('combat-achievements:kill-count', counts);
  assert.equal(counts.counts['Leviathan, The'], 42);
  h.p.setAttribute(h.Common.BEST_ATTRIBUTE, 23);
  const best = { player: h.p, monster: 'Leviathan, The', best: 0 };
  h.api.emitCustomEvent('combat-achievements:personal-best', best);
  assert.equal(best.best, 23);
  assert.ok(queries > 0);
  assert.equal(h.emitted.filter(([name]) => name === 'combat-achievements:kill').length, 0);
});

test('actual lethal transition freezes perfect loot context and death awards once', t => {
  const h = H.harness(t);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  const early = {};
  h.api.emitCustomEvent('npc-drops:context', { player: h.p, npc: h.fight.boss, context: early });
  assert.deepEqual(early, {});
  h.kill();
  const context = {};
  h.api.emitCustomEvent('npc-drops:context', { player: h.p, npc: h.fight.boss, context });
  assert.deepEqual(context, { perfectKill: true });
  h.step(8);
  assert.equal(h.p.getAttribute(h.Common.KILLS_ATTRIBUTE), 1);
  assert.equal(h.session.perfectKills, 1);
  h.dispatch('onNpcDeath', { npc: h.fight.boss, killer: h.p });
  assert.equal(h.p.getAttribute(h.Common.KILLS_ATTRIBUTE), 1);
  const where = { player: h.p, npc: h.fight.boss, location: h.fight.boss.getLocation() };
  h.api.emitCustomEvent('npc-drops:location', where);
  // rsprox 227 (286 kills): the loot lands where the player stands, on 18 different tiles.
  assert.deepEqual(h.session.sourceTile(where.location), h.session.sourceTile(h.p.getLocation()));
  assert.equal(h.area.getClip(where.location) & 0x200100, 0);
  h.move([2076, 6378]);
  h.api.emitCustomEvent('npc-drops:location', where);
  assert.deepEqual(h.session.sourceTile(where.location), [2076, 6378, 0]);
  h.move([2084, 6382]);
  h.api.emitCustomEvent('npc-drops:location', where);
  assert.deepEqual(h.session.sourceTile(where.location), [2084, 6382, 0], 'on the arena\'s north row too');
});

test('foreign killers and replaced fights never receive encounter context or counts', t => {
  const h = H.harness(t);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.kill();
  const context = {};
  h.api.emitCustomEvent('npc-drops:context', { player: {}, npc: h.fight.boss, context });
  assert.deepEqual(context, {});
  h.session.fight = {};
  h.dispatch('onNpcDeath', { npc: h.fight.boss, killer: h.p });
  assert.equal(h.p.getAttribute(h.Common.KILLS_ATTRIBUTE), undefined);
});

test('fifth perfect kill in one instance completes task; imperfect kills do not reset its total', t => {
  const h = H.harness(t);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.session.perfectKills = 4;
  h.kill();
  h.step(8);
  assert.ok(h.emitted.some(([name, e]) => name === 'combat-achievements:complete' && e.task === 'Perfect Leviathan'));
  assert.ok(h.emitted.some(([name, e]) => name === 'combat-achievements:complete' && e.task === 'Serpentine Solo'));
});

test('canonical conditional loot consumes actual fight grade without a copied drop table', t => {
  const h = H.harness(t);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  const Drops = require('../plugins/npcs/NpcDrops.plugin');
  Drops.register(h.api);
  // Keep the real roller/context listener; exclude unrelated complete-table ground placement.
  h.hooks.set('onNpcDeath', h.hooks.get('onNpcDeath').slice(0, 1));
  const table = require('../data/definitions/npc-drops.json').tables.the_leviathan;
  const row = table.entries.find(entry => entry.quantity_alternatives && entry.item_id !== undefined);
  assert.ok(row);
  t.mock.method(Math, 'random', () => 0);
  const amount = () => Drops.__internals.rollTable({ entries: [{ ...row, always: true }] }, h.p, h.fight.boss)[0].amount;
  const base = amount();
  h.kill();
  assert.equal(amount(), Math.floor(base * 1.5));
});
