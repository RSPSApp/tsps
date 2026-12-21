// EchoBosses' own modules: Actors dresses a real normal boss NPC from the real cache and the
// generated Wiki profile; Sessions accepts, marks and completes an encounter once; Loot rolls
// the Echo equipment with its first-copy guarantee.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const core = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
const Actors = require('../plugins/modes/echobosses/Actors.EchoBosses');
const Sessions = require('../plugins/modes/echobosses/Sessions.EchoBosses');
const Loot = require('../plugins/modes/echobosses/Loot.EchoBosses');
const variants = require('../data/definitions/npc-encounter-variants.json');
const { CacheDefinitions, NpcDefinition, NpcIdentifiers, ItemIdentifiers } = core;

let events, logs, config;
function pluginApi() {
  events = []; logs = []; config = new Map();
  return { core, log: message => logs.push(message), onServerStartup() {}, onCustomEvent() {}, onPlayerLogout() {},
    onPlayerDisconnect() {}, onPlayerDeath() {}, onServerShutdown() {}, persistAttribute() {},
    getPluginConfig: (key, fallback) => config.has(key) ? config.get(key) : fallback,
    emitCustomEvent: (name, event) => events.push({ name, event }) };
}
function leaguePlayer(name, { orb = true, league = 6 } = {}) {
  const attributes = new Map([['league:type', league]]);
  return { name, getProfile: () => 'league', getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    isRegistered: () => true, getHitpoints: () => 99, getInventory: () => ({ contains: () => orb }) };
}
function spawn(symbol) {
  return core.NPC.create(CacheDefinitions.getNpcId(symbol), new core.Location(3200, 3200, 0));
}
const sequence = values => { let index = 0; return () => values[index++ % values.length]; };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  require('../plugins/modes/league/Common.LeagueMode').init?.({ ...pluginApi(), getPluginConfig: () => null });
});

test('every Echo role dresses its normal boss with the Wiki profile, leaving the normal definition alone', () => {
  const api = pluginApi(); Actors.attach(api);
  for (const entry of Actors.ROLES) {
    const npc = entry.normalId ? core.NPC.create(entry.normalId, new core.Location(3200, 3200, 0)) : spawn(entry.normal);
    const profile = entry.profileFile ? require(`../plugins/modes/data/${entry.profileFile}`)[entry.boss] : variants.bosses[entry.boss].profiles[entry.profile];
    const definition = NpcDefinition.forId(npc.getId()), before = { hp: definition.getHitpoints(), speed: definition.getAttackSpeed(), stats: [...definition.getStats()] };
    assert.ok(Actors.dress(npc, entry.boss, entry.role, true), `${entry.boss} ${entry.role}`);
    assert.equal(npc.getMaxHitpoints(), profile.hitpoints); assert.equal(npc.getHitpoints(), profile.hitpoints);
    if (Number.isInteger(profile.attack_speed)) assert.equal(npc.getCurrentDefinition().getAttackSpeed(), profile.attack_speed);
    if (Number.isInteger(profile.max_hit)) assert.equal(npc.getCurrentDefinition().getMaxHit(), profile.max_hit);
    if (Number.isInteger(profile.defence_level)) assert.equal(npc.getCurrentDefinition().getStats()[2], profile.defence_level);
    assert.deepEqual({ hp: definition.getHitpoints(), speed: definition.getAttackSpeed(), stats: [...definition.getStats()] }, before,
      `${entry.normal}'s own definition is untouched`);
    // A death form (the Hunllef's `death`, or any `-death` role) has no actions to keep.
    if (entry.role !== 'death' && !entry.role.endsWith('-death')) assert.ok(CacheDefinitions.getNpc(npc.getId()).actions.includes('Attack'), `${entry.normal} keeps its Attack action`);
  }
  assert.deepEqual(logs, []);
});

test('each Echo wears its stub\'s whole model list without the normal recolours, with its Echo name and level', () => {
  Actors.attach(pluginApi());
  const dressed = (boss, role, symbol) => { const npc = spawn(symbol); Actors.dress(npc, boss, role, true); return npc.getTypeCustomisationForUpdate(); };
  const stub = symbol => CacheDefinitions.getNpc(CacheDefinitions.getNpcId(symbol));
  // As live sends Echo Hunllef and Thermy (rsprox.net 1158/1161).
  assert.deepEqual(dressed('corrupted-hunllef', 'boss', 'crystal_hunllef_melee_hm'),
    { name: 'Corrupted Hunllef (Echo)', combatLevel: 1117, models: [60373], recolours: [] });
  assert.deepEqual(dressed('thermonuclear-smoke-devil', 'boss', 'smoke_devil_boss'),
    { name: 'Thermonuclear Smoke Devil (Echo)', combatLevel: 602, models: [60399], recolours: [] });
  for (const [role, symbol, echo] of [['rex', 'dagcave_melee_boss', 'league_6_dagcave_melee_boss'], ['prime', 'dagcave_magic_boss', 'league_6_dagcave_magic_boss']]) {
    const custom = dressed('dagannoth-kings', role, symbol);
    assert.deepEqual(custom.models, stub(echo).modelIds, `${role}: the whole Echo model list, not the normal form's slots`);
    assert.deepEqual(custom.recolours, [], `${role}: the normal form's recolours are dropped`);
  }
  assert.deepEqual(dressed('kalphite-queen', 'air', 'kalphite_flyingqueen').models, stub('league_6_kalphite_flyingqueen').modelIds);
  assert.equal(dressed('kalphite-queen', 'ground', 'kalphite_queen').combatLevel, 499, 'each Queen form its own level');
  // As live sends the three Echo gargoyles (Leagues VI recordings, docs/echo-grotesque-guardians.md).
  assert.deepEqual(dressed('grotesque-guardians', 'dusk', 'gargboss_dusk_phase4'),
    { name: 'Dusk (Echo)', combatLevel: 656, models: [60406], recolours: [] });
  assert.deepEqual(dressed('grotesque-guardians', 'dawn', 'gargboss_dawn_spawn'),
    { name: 'Dawn', combatLevel: 228, models: [60403], recolours: [] });
  assert.deepEqual(dressed('grotesque-guardians', 'definitely-not-dusk', 'gargboss_dusk_spawn'),
    { name: 'Definitely Not Dusk', combatLevel: 248, models: [60405], recolours: [] });
  // And their death forms, as live sends them at the smash: the death stubs' models.
  assert.deepEqual(dressed('grotesque-guardians', 'dusk-death', 'gargboss_dusk_death').models, [60407]);
  assert.deepEqual(dressed('grotesque-guardians', 'dawn-death', 'gargboss_dawn_death').models, [60404]);
  // Definitely Not Dusk's at the normal death form's own cache level, as live sends it (328), not his profile's 248.
  assert.equal(stub('gargboss_dusk_death').combatLevel, 328);
  assert.deepEqual(dressed('grotesque-guardians', 'definitely-not-dusk-death', 'gargboss_dusk_death'),
    { name: 'Definitely Not Dusk', combatLevel: 328, models: [60407], recolours: [] });
  assert.equal(dressed('grotesque-guardians', 'dawn-death', 'gargboss_dawn_death').combatLevel, 228, "Dawn's as live sends it");
  // No NPC stub: the single Echo model the League Areas panel draws (leagues_echo_bosses struct).
  assert.deepEqual(dressed('king-black-dragon', 'boss', 'king_dragon'),
    { name: 'King Black Dragon (Echo)', combatLevel: 414, models: [60340], recolours: [] });
  // As live sends her (rsprox.net 1140, 7 of 7): the row's model in place of her body, her 54437, and 60339.
  assert.deepEqual(dressed('amoxliatl', 'boss', 'amoxliatl'),
    { name: 'Amoxliatl (Echo)', combatLevel: 328, models: [60338, 54437, 60339], recolours: [] });
});

test("Definitely Not Dusk fights with his own Echo profile, not Dawn's (Wiki infobox)", () => {
  Actors.attach(pluginApi());
  const npc = spawn('gargboss_dusk_phase2_attacking');
  Actors.dress(npc, 'grotesque-guardians', 'definitely-not-dusk', true);
  const stats = npc.getCurrentDefinition().getStats();
  assert.equal(npc.getMaxHitpoints(), 450);
  assert.deepEqual([stats[0], stats[1], stats[2], stats[3], stats[4]], [200, 140, 100, 140, 140], 'Attack, Strength, Defence, Ranged, Magic');
  assert.equal(stats[13], 0, 'magic defence +0, where Dawn has +80');
  assert.equal(variants.bosses['grotesque-guardians'].profiles.dawn.defence_magic, 80);
});

test('a form change keeps the damage dealt; an unknown role is refused', () => {
  Actors.attach(pluginApi());
  const npc = spawn('kalphite_queen');
  Actors.dress(npc, 'kalphite-queen', 'ground', true);
  npc.setHitpoints(100);
  Actors.dress(npc, 'kalphite-queen', 'air', false);
  assert.equal(npc.getHitpoints(), 100);
  assert.equal(Actors.dress(npc, 'kalphite-queen', 'nowhere', false), null);
  assert.deepEqual(Actors.dress(npc, 'kalphite-queen', 'air', false).maxHits, [{ label: 'melee', maxHit: 38 }, { label: 'ranged', maxHit: 35 }, { label: 'magic', maxHit: 49 }]);
});

test('Sessions dresses and marks only its own actors, and completes an encounter once', () => {
  const api = pluginApi(); Actors.attach(api); Loot.attach(api); Sessions.attach(api);
  const player = leaguePlayer('EchoSession'), claim = { player, boss: 'cerberus', token: null };
  Sessions.claim(claim); assert.ok(claim.token);
  const npc = spawn('cerberus_attacking');
  const stranger = { player, boss: 'cerberus', role: 'boss', npc, token: 'not-the-token', configured: false };
  Sessions.configure(stranger); assert.equal(stranger.configured, false); assert.equal(npc.getAttribute('echo-boss:encounter'), undefined);
  const configure = { player, boss: 'cerberus', role: 'boss', npc, token: claim.token, configured: false };
  Sessions.configure(configure);
  assert.equal(configure.configured, true); assert.equal(npc.getAttribute('echo-boss:encounter').token, claim.token); assert.equal(npc.getMaxHitpoints(), 1620);
  const completed = { player, boss: 'cerberus', token: claim.token, npcs: [npc], location: npc.getLocation() };
  const again = { ...completed };
  Sessions.completed(completed); Sessions.completed(again);
  assert.equal(completed.completed, true, 'answers that it accepted the completion');
  assert.equal(again.completed, undefined, 'and not a second time');
  assert.equal(events.filter(row => row.name === 'echo-boss:credited').length, 1);
  assert.equal(events.find(row => row.name === 'echo-boss:credited').event.killCount, 1);
  Sessions.release({ player, token: claim.token }); assert.equal(Sessions.sessions.has(player), false);
});

test("Sessions refuses a dead player's completion and answers so", () => {
  const api = pluginApi(); Actors.attach(api); Loot.attach(api); Sessions.attach(api);
  const player = leaguePlayer('EchoDead'), claim = { player, boss: 'cerberus', token: null };
  Sessions.claim(claim); assert.ok(claim.token);
  const npc = spawn('cerberus_attacking');
  Sessions.configure({ player, boss: 'cerberus', role: 'boss', npc, token: claim.token, configured: false });
  player.getHitpoints = () => 0;
  const completed = { player, boss: 'cerberus', token: claim.token, npcs: [npc], location: npc.getLocation() };
  Sessions.completed(completed);
  assert.notEqual(completed.completed, true);
  Sessions.release({ player, token: claim.token });
});

test('an Echo timed from its spawn: timeFromNow restarts the time as it is configured (rsprox.net 1140)', (t) => {
  const api = pluginApi(); Actors.attach(api); Loot.attach(api); Sessions.attach(api);
  const { World } = core, real = World.getProcessCycle;
  let cycle = 1000;
  World.getProcessCycle = () => cycle;
  t.after(() => { World.getProcessCycle = real; });
  const player = leaguePlayer('EchoTimed'), claim = { player, boss: 'amoxliatl', token: null };
  Sessions.claim(claim); assert.ok(claim.token);
  // Live's first Echo Amoxliatl rose 7 ticks after the Yes; 99 ticks later its time read 0:59.40.
  cycle += 7;
  const npc = spawn('amoxliatl');
  Sessions.configure({ player, boss: 'amoxliatl', role: 'boss', npc, token: claim.token, configured: false, timeFromNow: true });
  cycle += 99;
  Sessions.completed({ player, boss: 'amoxliatl', token: claim.token, npcs: [npc], location: npc.getLocation() });
  assert.equal(events.find(row => row.name === 'echo-boss:credited').event.ticks, 99);
  Sessions.release({ player, token: claim.token });
  // A completion that waits on the death (Echo Dusk's 7 ticks) is timed to the tick the fight ended.
  const second = { player, boss: 'amoxliatl', token: null };
  Sessions.claim(second);
  const echo = spawn('amoxliatl');
  Sessions.configure({ player, boss: 'amoxliatl', role: 'boss', npc: echo, token: second.token, configured: false, timeFromNow: true });
  cycle += 129;
  const endedAt = cycle;
  cycle += 7;
  events.length = 0;
  Sessions.completed({ player, boss: 'amoxliatl', token: second.token, npcs: [echo], location: echo.getLocation(), endedAt });
  assert.equal(events.find(row => row.name === 'echo-boss:credited').event.ticks, 129);
  Sessions.release({ player, token: second.token });
});

test('Echo equipment: listed rate, guarantee at twice it, boss rare multiplier once, received never re-guaranteed', () => {
  const api = pluginApi(); Loot.attach(api);
  const roll = (boss, kills, received = {}, random = () => 0.99) => Loot.rollUniques(boss, kills, received, random).map(drop => drop.itemId);
  const tecpatl = variants.bosses.amoxliatl.unique_table.entries[0].item_id;
  assert.deepEqual(roll('amoxliatl', 59), [], 'no drop before the guarantee on a high roll');
  assert.deepEqual(roll('amoxliatl', 60), [tecpatl], 'guaranteed on the 60th kill (1/30)');
  assert.deepEqual(roll('amoxliatl', 60, { [`amoxliatl:${tecpatl}`]: true }), [], 'not again once received');
  assert.deepEqual(roll('amoxliatl', 1, {}, () => 0.99 / 30), [tecpatl], 'a roll under 1/30 hits');
  assert.deepEqual(roll('amoxliatl', 1, {}, () => 1.5 / 30), [], 'a roll over 1/30 misses');
  config.set('NpcDrops:bossRareMultiplier', 2);
  assert.deepEqual(roll('amoxliatl', 1, {}, () => 1.5 / 30), [tecpatl], 'the world multiplier doubles the chance');
  config.delete('NpcDrops:bossRareMultiplier');
  const thermy = variants.bosses['thermonuclear-smoke-devil'].unique_table.entries.map(entry => entry.item_id);
  assert.equal(thermy.length, 2);
  assert.deepEqual(roll('thermonuclear-smoke-devil', 50), thermy, 'both Thermy items guaranteed on kill 50');
  assert.deepEqual(roll('thermonuclear-smoke-devil', 1, {}, sequence([0, 0.99])), [thermy[0]], 'each Thermy item rolls on its own');
});

test("Raging Echoes equipment: its own table, 1/20 Drygore and 1/25 monarchs, ring and Devil's element, guaranteed at twice that", () => {
  const api = pluginApi(); Loot.attach(api);
  const roll = (boss, kills, received = {}, random = () => 0.99) => Loot.rollUniques(boss, kills, received, random, 5).map(drop => drop.itemId);
  assert.deepEqual(roll('kalphite-queen', 39), [], 'not before 40');
  assert.deepEqual(roll('kalphite-queen', 40), [ItemIdentifiers.DRYGORE_BLOWPIPE_EMPTY_], 'the 40th guarantees the Drygore blowpipe');
  assert.deepEqual(roll('kalphite-queen', 1, {}, () => 0.99 / 20), [ItemIdentifiers.DRYGORE_BLOWPIPE_EMPTY_], '1/20');
  assert.deepEqual(roll('kalphite-queen', 1, {}, () => 1.5 / 20), []);
  assert.deepEqual(roll('dagannoth-kings', 50), [ItemIdentifiers.AMULET_OF_THE_MONARCHS, ItemIdentifiers.EMPEROR_RING], 'both on the 50th');
  assert.deepEqual(roll('thermonuclear-smoke-devil', 50), [ItemIdentifiers.DEVILS_ELEMENT], "the Devil's element, 1/25");
  assert.deepEqual(roll('corrupted-hunllef', 30), [ItemIdentifiers.CRYSTAL_BLESSING], 'the crystal blessing, 1/15');
  assert.deepEqual(roll('grotesque-guardians', 50), [ItemIdentifiers.GLOVES_OF_THE_DAMNED], 'the Gloves of the Damned, 1/25 (their effect is Barrows.ts\'s)');
  assert.deepEqual(roll('cerberus', 50), [ItemIdentifiers.THE_DOGSWORD], 'the dogsword, 1/25');
  assert.deepEqual(roll('king-black-dragon', 50), [ItemIdentifiers.THUNDER_KHOPESH, ItemIdentifiers.THOUSAND_DRAGON_WARD], 'the khopesh and the ward, 1/25 each');
  assert.deepEqual(roll('hespori', 29), [], "not before the 30th");
  assert.deepEqual(roll('hespori', 30), [ItemIdentifiers.NATURES_REPRISAL], "the 30th Hespori (Echo) kill guarantees Nature's reprisal (Wiki)");
  assert.deepEqual(roll('hespori', 1, {}, () => 0.99 / 15), [ItemIdentifiers.NATURES_REPRISAL], '1/15');
  assert.deepEqual(roll('hespori', 1, {}, () => 1.5 / 15), []);
  assert.deepEqual(Loot.rollUniques('kalphite-queen', 60, {}, () => 0.99, 6).map(drop => drop.itemId), [ItemIdentifiers.DRYGORE_BLOWPIPE_EMPTY_], "Demonic Pacts' existing empty-pipe guarantee stays unchanged");
  assert.deepEqual(roll("cerberus", 1, {}, () => 0), [ItemIdentifiers.THE_DOGSWORD], "deterministic dogsword hit");
  assert.deepEqual(roll("cerberus", 1, {}, () => 0.99), [], "deterministic dogsword miss");
});

test('kill-count and time messages as live sends them (rsprox.net 1158/1161)', () => {
  const Progress = require('../plugins/modes/echobosses/Progress.EchoBosses');
  const api = pluginApi(); Progress.attach(api);
  const player = leaguePlayer('EchoProgress'), said = [];
  Object.assign(player, { sendMessage: (text) => said.push(text), getPacketSender: () => ({ sendVarbit() {} }) });
  const credit = (killCount, ticks) => Progress.credited({ player, boss: 'thermonuclear-smoke-devil', token: 't', killCount, ticks });
  credit(1, 207);
  credit(2, 300);
  credit(3, 173);
  assert.deepEqual(said, [
    'Your <col=a53fff>Thermonuclear Smoke Devil (Echo)</col> kill count is:<col=ff3045>1</col>',
    'You have set a new personal best: <col=ff3045>2:04.20</col>',
    'Your <col=a53fff>Thermonuclear Smoke Devil (Echo)</col> kill count is: <col=ff3045>2</col>',
    'Duration: <col=ff3045>3:00.00</col>',
    'Your <col=a53fff>Thermonuclear Smoke Devil (Echo)</col> kill count is: <col=ff3045>3</col>',
    'You have set a new personal best: <col=ff3045>1:43.80</col>',
  ]);
});

test("Varlamore's counters belong to the league's own boss: Amoxliatl's count survives in Demonic Pacts, Sol Heredit's in Raging Echoes", () => {
  const Progress = require('../plugins/modes/echobosses/Progress.EchoBosses');
  Progress.attach(pluginApi());
  const varlamore = (league, kills, best) => {
    const player = leaguePlayer(`EchoVarlamore${league}`, { league });
    const written = [];
    Object.assign(player, { sendMessage() {}, getPacketSender: () => ({ sendVarbit: (id, value) => written.push([id, value]) }) });
    player.setAttribute(Progress.PROGRESS_ATTRIBUTE, { version: 1, kills, best });
    Progress.login({ player });
    const cache = core.CacheDefinitions;
    const last = (name) => written.filter(([id]) => id === cache.getVarbitId(name)).at(-1)?.[1];
    return [last('league_echo_killcount_varlamore'), last('league_echo_pb_varlamore')];
  };
  assert.deepEqual(varlamore(6, { amoxliatl: 5 }, { amoxliatl: 300 }), [5, 300], "Sol Heredit's empty row no longer overwrites Amoxliatl's");
  assert.deepEqual(varlamore(5, { 'sol-heredit': 3 }, { 'sol-heredit': 200 }), [3, 200]);
});

test('Loot counts completions, remembers what was received and delivers through the encounter', () => {
  const api = pluginApi(); Loot.attach(api);
  const player = leaguePlayer('EchoLoot');
  player.setAttribute(Loot.LOOT_ATTRIBUTE, { version: 1, kills: { cerberus: 49 }, received: {} });
  const result = Loot.complete({ player, boss: 'cerberus', npcs: [], location: new core.Location(1, 1, 0) }, () => 0.99);
  assert.deepEqual(result, { success: true, killCount: 50 });
  const fang = variants.bosses.cerberus.unique_table.entries[0].item_id;
  assert.equal(player.getAttribute(Loot.LOOT_ATTRIBUTE).received[`cerberus:${fang}`], true);
  assert.deepEqual(events.find(row => row.name === 'npc-drops:place').event.drops, [{ itemId: fang, amount: 1 }]);
  let queued = null;
  Loot.complete({ player, boss: 'cerberus', npcs: [], queueReward: drops => { queued = drops; } }, () => 0.99);
  assert.deepEqual(queued, [], 'a chest hook is always called, empty or not');
  player.setAttribute(Loot.LOOT_ATTRIBUTE, { version: 2 });
  assert.deepEqual(Loot.complete({ player, boss: 'cerberus', npcs: [] }), { success: false }, 'a malformed save is never overwritten');
  assert.equal(ItemIdentifiers.COINS > 0, true);
});

test("Raging Echoes: the shared Echoes run, credit and count toward its own tasks; Amoxliatl's is Demonic Pacts' only; no Pacts equipment drops", (t) => {
  const Progress = require('../plugins/modes/echobosses/Progress.EchoBosses');
  const api = pluginApi(); Actors.attach(api); Loot.attach(api); Sessions.attach(api); Progress.attach(api);
  const player = leaguePlayer('EchoRagingEchoes', { league: 5 });
  Object.assign(player, { sendMessage() {}, getPacketSender: () => ({ sendVarbit() {} }) });
  const claim = { player, boss: 'cerberus', token: null };
  Sessions.claim(claim);
  assert.ok(claim.token, 'a Raging Echoes character with the orb may fight the Echo');
  const amoxliatl = { player, boss: 'amoxliatl', token: null };
  Sessions.release({ player, token: claim.token });
  Sessions.claim(amoxliatl);
  assert.equal(amoxliatl.token, null, "Amoxliatl's Echo is Demonic Pacts'");
  const again = { player, boss: 'cerberus', token: null };
  Sessions.claim(again);
  const npc = spawn('cerberus_attacking');
  Sessions.configure({ player, boss: 'cerberus', role: 'boss', npc, token: again.token, configured: false });
  const done = { player, boss: 'cerberus', token: again.token, npcs: [npc], location: npc.getLocation() };
  t.mock.method(Math, "random", () => 0.99);
  Sessions.completed(done);
  assert.equal(done.completed, true);
  const credited = events.find(row => row.name === 'echo-boss:credited').event;
  Progress.credited(credited);
  const completes = events.filter(row => row.name === 'league:complete-task').map(row => row.event.id);
  assert.deepEqual(completes, ['kill-1-unique-echo-boss'], "Raging Echoes' own task names, not Demonic Pacts'");
  assert.equal(events.some(row => row.name === 'npc-drops:roll'), false, "the dogsword miss is deterministic");
});
