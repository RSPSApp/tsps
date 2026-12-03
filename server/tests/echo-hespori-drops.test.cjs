// Run after `yarn build`: node --test tests/echo-hespori-drops.test.cjs
// ECHO_HESPORI_DROP_SIM=<kills> prints a long simulation's per-item rates per relic tier.
//
// The Echo Hespori's loot through the real kill path: every plugin loaded, a real Demonic Pacts
// character answering the orb's Yes, the Echo's killing hit through the real hit queue, the engine's
// NPC death (NpcDrops and the league hooks answer it), the Echo service's completion, and the harvest
// the patch then holds. Seeded, so the counts are the same every run.
// Wiki: Hespori (Echo) - the regular Hespori's drops plus a roll for the nature's recurve (1/15,
// always by the 30th kill); Hespori - one anima seed (1-2) and one roll of the main seed table, the
// bottomless compost bucket a 1/35 pre-roll; Demonic Pacts League - Boosted drops (2x from relic
// tier 1, 5x from tier 4) for the bucket.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const ANIMA = ['Attas seed', 'Iasor seed', 'Kronos seed'];
const realRandom = Math.random;
let core, Hespori, Patches, Data, patch, next = 3100;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1246, 10085);
  PM.emitServerStartup({});
  Hespori = require('../plugins/skills/farming/Hespori.Farming');
  Patches = require('../plugins/skills/farming/Patches.Farming');
  Data = require('../plugins/skills/farming/Data.Farming');
  patch = Data.CACHE.patches.find(p => p.type === 'HESPORI');
});
after(() => { Math.random = realRandom; PM.emitServerShutdown({}); });

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
/** An item's unnoted name. */
function name(id) {
  const def = core.CacheDefinitions.getItem(id);
  const base = def?.noteTemplate >= 0 && def.note >= 0 ? def.note : id;
  return core.ItemDefinition.forId(base)?.getName?.() ?? core.ItemDefinition.forId(id)?.getName?.() ?? String(id);
}

/** A Demonic Pacts character with `tier` relic tiers chosen, outside the cave with the orb. */
function character(t, tier) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`echohesporidrops${next++}`);
  player.setAttribute('bot-skip-persistence', true);
  player.setProfile('league');
  player.setAttribute('league:type', 6);
  if (tier > 0) player.setAttribute('league:relics', Object.fromEntries(Array.from({ length: tier }, (_, index) => [index, 1])));
  const { areaAt } = require('../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks');
  player.setAttribute('league:areas', [...new Set([areaAt(6, 1230, 3730), areaAt(6, 1246, 10085)].filter(a => a !== null))]);
  player.setLocation(new core.Location(1230, 3730, 0));
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  player.setHitpoints(99);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.KOUREND_ECHO_ORB, 1));
  t.after(() => {
    Hespori.hesporiLogout({ player, logout: true });
    player.getArea()?.leave(player, true);
    core.TaskManager.cancelTasks(player);
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  return player;
}

/** One Echo: the Yes, the killing hit, the completion and the move back. Answers the harvest's item names. */
function kill(player) {
  player.setHitpoints(99);
  player.getCombat().getHitQueue().clear();
  PM.emitCustomEvent('echo-boss:start', { player, boss: 'hespori', handled: false, random: Math.random });
  tick();
  const fight = Hespori.ECHO_FIGHTS.get(player);
  assert.ok(fight?.boss, 'the Echo is up');
  const boss = fight.boss;
  fight.echo.phase = 3; // past the flowers
  boss.setHitpoints(1);
  const method = new (class extends core.CombatMethod { type() { return core.CombatType.MELEE; } })();
  core.CombatFactory.addPendingHit(new core.PendingHit(player, boss, method, { delay: 0, damage: 1, rollAccuracy: false, experience: false, handleAfterHitEffects: false }));
  for (let i = 0; i < 8 && Hespori.ECHO_FIGHTS.has(player); i++) tick();
  tick(2);
  const state = Patches.stateFor(player, patch);
  const loot = (state.hesporiLoot ?? []).map(drop => ({ name: name(drop.itemId), amount: drop.amount }));
  player.moveTo(new core.Location(1230, 3730, 0));
  player.getArea()?.leave(player, false);
  tick();
  return loot;
}

function simulate(t, tier, kills, seed) {
  Math.random = seeded(seed);
  const player = character(t, tier);
  const seen = new Map();
  let recurves = 0;
  let firstRecurve = null;
  const sizes = new Map();
  try {
    for (let n = 1; n <= kills; n++) {
      const loot = kill(player);
      const names = new Set(loot.map(drop => drop.name));
      for (const item of names) seen.set(item, (seen.get(item) ?? 0) + 1);
      sizes.set(names.size, (sizes.get(names.size) ?? 0) + 1);
      if (names.has("Nature's recurve")) { recurves += 1; firstRecurve ??= n; }
      for (const drop of loot) if (ANIMA.includes(drop.name)) assert.ok(drop.amount >= 1 && drop.amount <= 2, `${drop.name} x${drop.amount}`);
    }
  } finally {
    Math.random = realRandom;
  }
  return { kills, seen, sizes, recurves, firstRecurve, rate: item => (seen.get(item) ?? 0) / kills };
}

test('every Echo kill leaves one anima seed (1-2) and one roll of the main table in the patch', (t) => {
  const sim = simulate(t, 0, 300, 1);
  let anima = 0;
  for (const item of ANIMA) anima += sim.seen.get(item) ?? 0;
  assert.equal(anima, 300, 'an anima seed every kill');
  for (const item of ANIMA) {
    const expected = 300 / 3;
    assert.ok(Math.abs((sim.seen.get(item) ?? 0) - expected) <= 4 * Math.sqrt(expected * (2 / 3)), `${item}: ${sim.seen.get(item)}`);
  }
  // Two items, now and then three with the recurve (recorded: 7 of 9 two, 2 three).
  for (const [size] of sim.sizes) assert.ok(size >= 2 && size <= 3, `harvest of ${size}`);
});

test('the bottomless compost bucket follows the Wiki\'s 1/35, 2x at relic tier 1 and 5x at tier 4', (t) => {
  for (const [tier, multiplier] of [[0, 1], [1, 2], [4, 5]]) {
    const sim = simulate(t, tier, 700, 20 + tier);
    const got = sim.seen.get('Bottomless compost bucket') ?? 0;
    const expected = sim.kills * Math.min(1, multiplier / 35);
    assert.ok(Math.abs(got - expected) <= 4 * Math.sqrt(expected) + 2, `tier ${tier}: ${got} in ${sim.kills}, expected ${expected.toFixed(1)}`);
  }
});

test('the nature\'s recurve comes at 1/15 a kill, and by the 30th kill at the latest (Wiki)', (t) => {
  const sim = simulate(t, 0, 600, 99);
  const expected = 600 / 15;
  assert.ok(Math.abs(sim.recurves - expected) <= 4 * Math.sqrt(expected), `${sim.recurves} in 600`);
  const unlucky = (() => {
    Math.random = () => 0.999;
    try {
      const player = character(t, 0);
      for (let n = 1; n <= 30; n++) if (kill(player).some(drop => drop.name === "Nature's recurve")) return n;
      return null;
    } finally {
      Math.random = realRandom;
    }
  })();
  assert.equal(unlucky, 30);
});

if (process.env.ECHO_HESPORI_DROP_SIM) {
  test('long simulation (ECHO_HESPORI_DROP_SIM)', (t) => {
    const kills = Number(process.env.ECHO_HESPORI_DROP_SIM);
    for (const tier of [0, 1, 4]) {
      const sim = simulate(t, tier, kills, 1000 + tier);
      const rows = [...sim.seen.entries()].sort((a, b) => b[1] - a[1]).map(([item, n]) => `${item}=${(n / kills).toFixed(5)}`);
      console.log(`SIM tier ${tier} kills ${kills} recurves ${sim.recurves} sizes ${JSON.stringify([...sim.sizes.entries()].sort())}`);
      console.log(`SIM tier ${tier} ${rows.join(' | ')}`);
    }
  });
}
