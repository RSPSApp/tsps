// Run after `yarn build`: node --test tests/bounty-hunter-bots.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { buildStyle, pickTierChoice, TIER_BANDS, archetypeCombatLevel } = require('../plugins/bots/behaviours/pvp/PvpTierLoadouts.PlayerBots');

const Entry = require('../plugins/minigames/bountyhunter/Entry.BountyHunter');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Player } = require('../dist/game/entity/impl/player/Player');
const core = PluginManager.getCoreApi();

before(async () => {
  await CachePipeline.initialize();
  require('../plugins/bots/behaviours/pvp/PvpTierLoadouts.PlayerBots').initPvpTierLoadouts({
    core: require('../dist/plugins/PluginManager').PluginManager.getCoreApi(),
  });
  core.RegionManager.init();
  require('../plugins/items/ItemDefinitionLoader.plugin').register({
    log() {}, onPlayerLogin() {}, registerContentEndpoint() {},
  });
  require('../plugins/items/Food.plugin').register(PluginManager.createApi('BountyHunterFoodRegression'));
});

test('every offered sigil spawn has an exact route out of the claw enclosure', (t) => {
  const bh = require('../plugins/minigames/bountyhunter/State.BountyHunter');
  Entry(PluginManager.createApi('BountyHunterSpawnsRegression'), bh);
  const routes = new core.RsmodRouteFinding();
  let sigil, offered;
  t.mock.method(core.Misc, 'randomElement', (values) => {
    if (values === bh.CRATER.sigils) return sigil;
    offered = values;
    return values[0];
  });
  for (sigil of bh.CRATER.sigils) {
    const exits = bh.CRATER.exits.map((exit) => ({
      x: exit.x + Math.sign(exit.x - exit.to.x) * 2,
      y: exit.y + Math.sign(exit.y - exit.to.y) * 2,
    }))
      .filter(({ x, y }) => core.RegionManager.getClipping(x, y, 0, null) === 0);
    assert.ok(exits.length, 'the cache has walkable ground in front of the fort gates');
    Entry.spawnTile();
    for (const { x, y } of offered) {
      const spawn = new core.Location(x, y);
      assert.equal(bh.isArenaTile(spawn), true);
      assert.equal(core.RegionManager.blocked(spawn, null), false);
      assert.ok(exits.some(({ x, y }) => routes.findRoute({ level: 0, srcX: spawn.getX(),
        srcY: spawn.getY(), srcSize: 1, destX: x, destY: y, moveNear: false }).success),
      `${spawn.getX()},${spawn.getY()} must reach the fort from sigil ${sigil.x},${sigil.y}`);
    }
  }
});

test('generated equipment selects wearable alternatives instead of dropping an invalid random choice', (t) => {
  const { buildGeneratedPreset } = require('../plugins/bots/behaviours/policies/PvpLoadoutPolicy.PlayerBots').__testing;
  const { canEquipPresetItem } = require('../plugins/modes/pvp/Presets.PvpMode');
  const state = { pvp: { profileId: 'standard', loadoutId: 'edge_main_melee', generatedArchetypeId: 'zerker_whip' } };
  for (const roll of [0, 0.5, 0.99]) {
    const random = t.mock.method(Math, 'random', () => roll);
    const { preset } = buildGeneratedPreset(null, state);
    assert.equal(preset.getStats()[1], 45);
    assert.ok(preset.getEquipment().every((item) => canEquipPresetItem(preset, item)));
    assert.ok(preset.getEquipment().some((item) => item.getDefinition().getEquipmentType().getSlot() === core.Equipment.BODY_SLOT));
    assert.ok(preset.getEquipment().every((item) => item.getId() !== core.ItemIdentifiers.OBSIDIAN_PLATEBODY));
    random.mock.restore();
  }
  // Inventory switches come from the same pools: a 1 Defence pure never carries a 40 Defence top.
  const pure = { pvp: { profileId: 'veteran', loadoutId: 'budget_pk', generatedArchetypeId: 'budget_pure_tribrid' } };
  for (const roll of [0, 0.5, 0.99]) {
    const random = t.mock.method(Math, 'random', () => roll);
    const { preset } = buildGeneratedPreset(null, pure);
    const switches = preset.getInventory().filter((item) => item.getDefinition().getEquipmentType().getSlot() >= 0);
    assert.ok(switches.length > 0);
    assert.ok(switches.every((item) => canEquipPresetItem(preset, item)), switches.map((item) => item.getDefinition().getName()).join(', '));
    random.mock.restore();
  }
});

test('the shared tier picker still answers each tier', () => {
  for (const tier of Object.keys(TIER_BANDS)) assert.ok(pickTierChoice(tier), tier);
  assert.equal(pickTierChoice('unknown'), null);
});

test('members-only picks never draw a free-to-play preset', () => {
  for (const tier of Object.keys(TIER_BANDS)) {
    for (let index = 0; index < 20; index++) {
      const choice = pickTierChoice(tier, { index, excludeF2p: true });
      assert.ok(!choice || !choice.tags.includes('f2p'), `${tier} ${choice?.loadoutId}`);
    }
  }
});

test('crater kits use eligible BH gear and the shared engine indexes their real specials and ammo', (t) => {
  const bh = require('../plugins/minigames/bountyhunter/State.BountyHunter');
  const api = PluginManager.createApi('BountyHunterLoadoutsRegression');
  require('../plugins/minigames/bountyhunter/Loadouts.BountyHunter')(api, bh);
  const { Presetable } = require('../dist/game/content/presets/Presetable');
  const { applyGeneratedPvpLoadout } = require('../plugins/bots/behaviours/policies/PvpLoadoutPolicy.PlayerBots');
  const { SUPPORTED_SPEC_WEAPONS } = require('../plugins/bots/behaviours/policies/PvpCombatRuntimeCache.PlayerBots');
  const I = core.ItemIdentifiers;
  const player = new Player(null, new core.Location(3477, 4118));
  player.setUsername('bh_gear');
  player.setPlayerBot(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(player, 'sendMessage', () => {});
  const gear = require('../plugins/minigames/bountyhunter/data/bot-gear.json');
  const preset = (stats) => new Presetable('BH gear regression',
    Object.keys(gear).map((key) => new core.Item(I[key])), [], stats, core.MagicSpellbook.NORMAL, true);
  const high = preset([99, 99, 99, 99, 99, 99, 99]);
  api.emitCustomEvent('player-bots:pvp-loadout', { player, preset: high });
  assert.deepEqual(high.getInventory().map((item) => item.getId()), Object.values(gear).map((key) => I[key]));
  for (const name of ['DARK_BOW_BH_', 'ABYSSAL_DAGGER_BH_P_PLUS_PLUS_', 'VESTAS_LONGSWORD_BH_', 'STATIUSS_WARHAMMER_BH_']) {
    assert.ok(SUPPORTED_SPEC_WEAPONS.includes(I[name]), `${name} is usable by the shared special-attack policy`);
    assert.match(core.ItemDefinition.forId(I[name]).getName(), /\(bh\)/i);
  }
  const pure = preset([60, 1, 99, 90, 99, 52, 94]);
  api.emitCustomEvent('player-bots:pvp-loadout', { player, preset: pure });
  assert.ok(pure.getInventory().some((item) => item.getId() === I.DRAGON_DAGGER_P_PLUS_PLUS_), 'a pure cannot upgrade to a 70 Attack dagger');
  assert.ok(pure.getInventory().some((item) => item.getId() === I.BLACK_DHIDE_BODY), 'a pure cannot wear high-Defence Morrigan armour');
  player.moveTo(new core.Location(3093, 3493));
  const elsewhere = preset([99, 99, 99, 99, 99, 99, 99]);
  api.emitCustomEvent('player-bots:pvp-loadout', { player, preset: elsewhere });
  assert.deepEqual(elsewhere.getInventory().map((item) => item.getId()), Object.keys(gear).map((key) => I[key]), 'other PvP areas keep their kits');
  player.moveTo(new core.Location(3477, 4118));
  // A ScriptBots bot's kit ({ id, amount } items and its stats) is upgraded the same way.
  const kit = { stats: [99, 99, 99, 99, 99, 99, 99], equipment: Object.keys(gear).map((key) => ({ id: I[key], amount: 1 })), inventory: [] };
  api.emitCustomEvent('player-bots:pvp-loadout', { player, kit });
  assert.deepEqual(kit.equipment.map((entry) => entry.id), Object.values(gear).map((key) => I[key]), 'kits get the crater gear');
  const pureKit = { stats: [60, 1, 99, 90, 99, 52, 94], equipment: [{ id: I.DRAGON_DAGGER_P_PLUS_PLUS_, amount: 1 }], inventory: [] };
  api.emitCustomEvent('player-bots:pvp-loadout', { player, kit: pureKit });
  assert.equal(pureKit.equipment[0].id, I.DRAGON_DAGGER_P_PLUS_PLUS_, 'a pure kit keeps what it can wear');
  const state = { pvp: { profileId: 'elite', loadoutId: 'deep_wild_hybrid', generatedArchetypeId: 'elite_ancients_dbow' } };
  assert.equal(applyGeneratedPvpLoadout(player, state, { api }), true);
  assert.equal(state.pvp.generatedSpecWeaponId, I.DARK_BOW_BH_);
  assert.equal(state.pvp.generatedSpecAmmoId, I.DRAGON_ARROW);
});

test('every PvP build can wear what it names, and the researched builds keep their level and style', () => {
  const { canEquipPresetItem } = require('../plugins/modes/pvp/Presets.PvpMode');
  const { PVP_LOADOUT_DEFINITIONS } = require('../plugins/bots/behaviours/pvp/PvpLoadoutRegistry.PlayerBots');
  const pools = PVP_LOADOUT_DEFINITIONS.pools;
  const names = (spec) => spec == null ? [] : Array.isArray(spec) ? spec.flatMap(names)
    : typeof spec === 'string' ? (spec.startsWith('@') ? pools[spec.slice(1)] : [spec])
    : spec.item ? names(spec.item) : spec.magicStaff ? [spec.magicStaff] : [];
  const item = (name) => new core.Item(core.ItemIdentifiers[name], 1);
  for (const entry of PVP_LOADOUT_DEFINITIONS.archetypes) {
    const preset = { getStats: () => entry.stats };
    // A slot of only nulls is deliberately empty (no shield beside a two-hander).
    for (const [slot, spec] of Object.entries(entry.equipment).filter(([, spec]) => names(spec).length > 0)) {
      assert.ok(names(spec).some((name) => canEquipPresetItem(preset, item(name))), `${entry.id} ${slot}`);
    }
    // Switches and spare ammunition are worn mid-fight; a pool offers only what the build can wear.
    entry.inventory.forEach((spec, index) => {
      const gear = names(spec).filter((name) => item(name).getDefinition().getEquipmentType().getSlot() >= 0);
      if (gear.length) assert.ok(gear.some((name) => canEquipPresetItem(preset, item(name))), `${entry.id} inventory ${index}: ${gear}`);
    });
  }
  const builds = {
    ags_pure: [88, 'melee'], range_pure: [73, 'range'], low_prayer_pure: [66, 'melee'], thirteen_def_pure: [83, 'melee'],
    proselyte_pure: [88, 'melee'], rigour_zerker: [101, 'range'], granite_fifty_def: [101, 'melee'], defence_pure: [48, 'melee'],
    f2p_magic_tank: [70, 'hybrid'], f2p_rune_tank: [81, 'melee'], max_melee_main: [126, 'melee'], max_range_tank: [126, 'range'],
  };
  for (const [id, [level, style]] of Object.entries(builds)) {
    const entry = PVP_LOADOUT_DEFINITIONS.archetypes.find((archetype) => archetype.id === id);
    assert.deepEqual([archetypeCombatLevel(entry.stats), buildStyle(entry)], [level, style], id);
    assert.ok(PVP_LOADOUT_DEFINITIONS.loadouts.some((loadout) => loadout.archetypes.includes(id)), `${id} is in a loadout`);
  }
});

test('bot loadout bands use the player calculation for every archetype and stat layout', () => {
  const { SkillManager } = require('../dist/game/content/skill/SkillManager');
  const { combatLevelOf } = require('../plugins/bots/brain/SiteSpawner.PlayerBots');
  const { matchesHotspotCombatBand } = require('../plugins/bots/behaviours/policies/PvpLoadoutPolicy.PlayerBots').__testing;
  const { PVP_LOADOUT_DEFINITIONS } = require('../plugins/bots/behaviours/pvp/PvpLoadoutRegistry.PlayerBots');
  const statLines = [
    [1, 1, 99, 65, 99, 1, 99],
    [50, 1, 99, 65, 99, 1, 99],
    [1, 1, 1, 10, 1, 1, 1],
    [99, 99, 99, 99, 99, 99, 99],
    ...PVP_LOADOUT_DEFINITIONS.archetypes.map(entry => entry.stats),
  ];
  for (const stats of statLines) {
    const [attack, defence, strength, hp, ranged, prayer, magic] = stats;
    const level = SkillManager.calculateCombatLevel(stats);
    assert.equal(archetypeCombatLevel(stats), level, stats.join(','));
    assert.equal(combatLevelOf([attack, strength, defence, hp, ranged, magic, prayer]), level, 'site stat order');
    assert.equal(matchesHotspotCombatBand(stats, { pvp: { combatLevelRange: { min: level, max: level } } }), true);
    assert.equal(matchesHotspotCombatBand(stats, { pvp: { combatLevelRange: { min: level + 1, max: level + 1 } } }), false);
  }
});

test('tier bands follow actual combat levels and retain profile restrictions at their boundaries', () => {
  const { tierCombatLevel } = require('../plugins/bots/behaviours/pvp/PvpTierLoadouts.PlayerBots');
  const { getPvpProfile } = require('../plugins/bots/behaviours/pvp/PvpProfileRegistry.PlayerBots');
  const { PVP_LOADOUT_DEFINITIONS } = require('../plugins/bots/behaviours/pvp/PvpLoadoutRegistry.PlayerBots');
  assert.deepEqual(TIER_BANDS, { novice: { min: 3, max: 80 }, intermediate: { min: 81, max: 100 }, veteran: { min: 101, max: 126 } });
  const counts = { novice: 0, intermediate: 0, veteran: 0 };
  for (const entry of PVP_LOADOUT_DEFINITIONS.archetypes) {
    const level = archetypeCombatLevel(entry.stats);
    const tier = Object.keys(TIER_BANDS).find(tier => level >= TIER_BANDS[tier].min && level <= TIER_BANDS[tier].max);
    assert.ok(tier, entry.id);
    counts[tier]++;
  }
  assert.deepEqual(counts, { novice: 34, intermediate: 37, veteran: 32 }, 'catalogue classified by unadjusted combat level');
  const choiceCount = PVP_LOADOUT_DEFINITIONS.loadouts.reduce((sum, loadout) => sum + loadout.archetypes.length, 0);
  const rosters = {};
  for (const tier of Object.keys(TIER_BANDS)) {
    rosters[tier] = new Set();
    for (let index = 0; index < choiceCount; index++) {
      const choice = pickTierChoice(tier, { index });
      assert.ok(choice, tier);
      rosters[tier].add(choice.archetypeId);
    }
  }
  assert.deepEqual(Object.fromEntries(Object.entries(rosters).map(([tier, roster]) => [tier, roster.size])),
    { novice: 32, intermediate: 17, veteran: 27 }, 'selectable rosters also apply profile requirements');
  const byId = id => PVP_LOADOUT_DEFINITIONS.archetypes.find(entry => entry.id === id);
  for (const id of ['zerker_venge_ags', 'ancient_gs_venge', 'zerker_dcb_ags', 'zerker_whip_claws', 'dark_bow_ags', 'ags_zerker']) {
    assert.equal(archetypeCombatLevel(byId(id).stats), 100, id);
    assert.equal(rosters.veteran.has(id), false, id + ' is below veteran combat level');
  }
  for (const id of ['zerker_venge_ags', 'zerker_dcb_ags']) assert.ok(rosters.intermediate.has(id), id);
  for (const id of ['ancient_gs_venge', 'zerker_whip_claws', 'dark_bow_ags', 'ags_zerker'])
    assert.equal(rosters.intermediate.has(id), false, id + ' still requires a higher profile');
  const novice = getPvpProfile('novice');
  for (const [id, level] of Object.entries({ initiate_msb_gmaul: 80, budget_venge_msb_gmaul: 80, f2p_rune_tank: 80, rigour_zerker: 100, granite_fifty_def: 100 }))
    assert.equal(tierCombatLevel(byId(id), novice), level, id + ' includes novice HP adjustment');
  for (const id of ['initiate_msb_gmaul', 'f2p_rune_tank']) assert.ok(rosters.novice.has(id), id);
  assert.equal(rosters.novice.has('budget_venge_msb_gmaul'), false, 'profile restrictions still exclude the Vengeance build');
});
