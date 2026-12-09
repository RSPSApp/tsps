// Run after `yarn build`: node --test tests/bounty-hunter-script-bots.test.cjs
// Bounty Hunter's bots are ScriptBots bots on the bounty_hunter script: the crater logs them in
// and out through ScriptBots' control and decides; their script acts with clicks.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();
require('./helpers/sdk-core.cjs');

before(async () => {
  await CachePipeline.initialize();
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  require('../plugins/items/Food.plugin').register(PluginManager.createApi('BountyHunterScriptBotsFood'));
});

/** A fresh Bots unit (its roster is module state) with a fake ScriptBots control and world. */
function crater() {
  const modulePath = require.resolve('../plugins/minigames/bountyhunter/Bots.BountyHunter');
  delete require.cache[modulePath];
  const Bots = require(modulePath);
  const Coffer = require('../plugins/minigames/bountyhunter/Coffer.BountyHunter');
  const Entry = require('../plugins/minigames/bountyhunter/Entry.BountyHunter');
  Entry.spawnTile = () => new core.Location(3363, 4037, 0);
  const hooks = new Map();
  const tasks = [];
  const deploys = [];
  const removed = [];
  const online = new Map();
  const human = { isPlayerBot: () => false };
  const bh = {
    lobby: new Set([human]), arena: new Set(), isArenaTile: () => true, isLobbyTile: () => false,
    inArena: () => true, targetOf: () => null, CRATER: { exits: [{ x: 3360, y: 4030 }, { x: 3390, y: 4060 }] },
  };
  function fakeBot(name, params) {
    const attributes = new Map();
    const bot = {
      skulled: false, dying: false, coins: 0, params, hp: 99,
      getUsername: () => name, isPlayerBot: () => true, isRegistered: () => true,
      getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
      isSkulled: () => bot.skulled, getHitpoints: () => bot.hp, isDyingReturn: () => bot.dying,
      getCombat: () => ({ getTarget: () => bot.opponent ?? null, getAttacker: () => bot.attacker ?? null }),
      getLocation: () => bot.at ?? new core.Location(3363, 4037, 0),
      getMovementQueue: () => ({ size: () => 0 }),
      getEquipment: () => ({ getItems: () => bot.naked ? [] : [{ getId: () => 4151 }] }),
      getInventory: () => ({ forceAdd: (_, item) => { bot.coins += item.amount; }, getItems: () => bot.food ?? [] }),
      getSkillManager: () => ({ getCombatLevel: () => 100 }),
    };
    return bot;
  }
  const api = {
    core: {
      ...core,
      World: { getPlayerByName: (name) => online.get(name) ?? null },
      Task: class {},
      Item: class { constructor(id, amount) { this.amount = amount; } },
      ItemIdentifiers: { ...core.ItemIdentifiers, COINS: 995 },
      SkullType: { WHITE_SKULL: 'white' },
      CombatFactory: { PVP_SKULL_SECONDS: 1800, skull: (bot) => { bot.skulled = true; } },
      Misc: { random: () => 0 },
    },
    emitCustomEvent(name, event) {
      if (name !== 'script-bots:control') return;
      if (event.action === 'deploy') {
        const username = event.names[0];
        if (online.has(username)) { event.result = { ok: false, spawned: [] }; return; }
        deploys.push(event);
        online.set(username, fakeBot(username, event.params));
        event.result = { ok: true, spawned: [username] };
      } else if (event.action === 'remove') {
        removed.push(event.username);
        const bot = online.get(event.username);
        online.delete(event.username);
        hooks.get('logout')({ player: bot });
        event.result = { removed: event.username };
      }
    },
    onCustomEvent: (name, fn) => hooks.set(name, fn),
    onPlayerLogout: (fn) => hooks.set('logout', fn),
    onPlayerBeforeDeath: (fn) => hooks.set('before-death', fn),
    onServerStartup: (fn) => hooks.set('startup', fn),
    getTaskManager: () => ({ submit: (task) => tasks.push(task) }),
    log() {},
  };
  Coffer(new Proxy(api, { get: (object, name) => object[name] ?? (() => {}) }));
  Bots(api, bh);
  hooks.get('startup')();
  const ask = (player, extra = {}) => {
    const payload = { bot: player, nowMs: extra.nowMs ?? 10_000, params: extra.params ?? {}, order: null, orders: null };
    hooks.get('bounty-hunter:bot-turn')(payload);
    return payload.orders ?? [payload.order ?? { do: 'wait' }];
  };
  return { Bots, Coffer, hooks, tick: () => tasks[0].execute(), deploys, removed, online, human, bh, ask, api };
}

test('a real player in the lobby fills the crater one bot a tick, balanced across bands and styles', () => {
  const c = crater();
  c.hooks.get('bounty-hunter:entered-lobby')({ player: { isPlayerBot: () => true } });
  c.tick();
  assert.equal(c.deploys.length, 0, 'bots cannot populate the crater');
  c.hooks.get('bounty-hunter:entered-lobby')({ player: c.human });
  for (let index = 0; index < 60; index++) {
    c.tick();
    assert.equal(c.deploys.length, index + 1, 'at most one bot a tick');
  }
  c.tick();
  assert.equal(c.deploys.length, 60, 'a full roster stops');
  assert.ok(c.deploys.every((event) => event.script === 'bounty_hunter' && event.source === 'bounty-hunter'));
  assert.deepEqual(c.deploys.map((event) => event.names[0]), Array.from({ length: 60 }, (_, i) => `BhBot${i + 1}`));
  for (const band of c.Bots.BOT_BANDS) {
    const key = `${band.min}-${band.max}`;
    const inBand = c.deploys.filter((event) => event.params.band === key);
    assert.equal(inBand.length, 12, key);
    for (const [style, weight] of Object.entries(c.Bots.STYLE_WEIGHTS)) {
      const count = inBand.filter((event) => event.params.style === style).length;
      assert.ok(Math.abs(count - (weight / 100) * 12) <= 1, `${key} ${style}: ${count}`);
    }
  }
  assert.ok(c.deploys.some((event) => event.params.profile === 'elite'), 'the high end has the elite profile');
  for (const bot of c.online.values()) {
    assert.equal(bot.isSkulled(), true);
    assert.equal(c.Coffer.balance(bot), c.Coffer.playerMinimumDeposit(bot));
  }
  // The last real player leaves: every bot is logged out through the control.
  c.bh.lobby.clear();
  c.tick();
  assert.equal(c.removed.length, 60);
  c.tick();
  assert.equal(c.deploys.length, 60, 'an empty crater does no more bot work');
});

test('a bot fights the one it is fighting, else hunts its target: a walk when far, the PvP engine when near', () => {
  const c = crater();
  c.hooks.get('bounty-hunter:entered-lobby')({ player: c.human });
  c.tick();
  const bot = [...c.online.values()][0];
  const foe = { getHitpoints: () => 50, isRegistered: () => true, getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    getLocation: () => new core.Location(3363, 4070, 0) };
  bot.attacker = foe;
  assert.deepEqual(c.ask(bot).map((order) => [order.do, order.target]), [['fight', foe]], 'a fight goes on');
  bot.attacker = null;
  c.bh.targetOf = (player) => (player === bot ? foe : null);
  const [walk] = c.ask(bot);
  assert.equal(walk.do, 'walk', 'a far target is a walk towards it');
  assert.equal(walk.y, 4037 + 20, 'one chase step at a time');
  foe.getLocation = () => new core.Location(3363, 4040, 0);
  c.hooks.get('bounty-hunter:target-assigned')({ player: bot, target: foe });
  const [fight] = c.ask(bot, { nowMs: 10_100 });
  assert.equal(fight.do, 'fight');
  assert.equal(fight.target, foe);
  assert.equal(fight.holdMs, 30 * 60 * 1000, 'an assigned target is held for the crater');
  bot.naked = true;
  assert.deepEqual(c.ask(bot).map((order) => order.do), ['gear', 'retaliate'], 'a bare new life gears up first');
});

test('low on food a bot may commit to the nearest gate once, and leaves through it', (t) => {
  const c = crater();
  c.hooks.get('bounty-hunter:entered-lobby')({ player: c.human });
  c.tick();
  const bot = [...c.online.values()][0];
  const shark = { getId: () => core.ItemIdentifiers.SHARK };
  const defend = () => {
    const request = { player: bot, state: { pvp: { riskTolerance: 0.3 } }, nowMs: 1000 };
    c.hooks.get('player-bots:pvp-defensive-action')(request);
    return request.result;
  };
  bot.food = Array(8).fill(shark);
  assert.equal(defend().handled, false, 'plenty of food: it fights');
  let rolls = 0;
  t.mock.method(Math, 'random', () => { rolls++; return 0; });
  for (const count of [5, 3, 1]) {
    bot.food = Array(count).fill(shark);
    assert.equal(defend().handled, false, 'it chose to fight with what it has');
  }
  assert.equal(rolls, 1, 'one decision for the whole low-food episode');
  bot.food = [];
  assert.equal(defend().handled, true, 'no food overrides that decision');
  const orders = c.ask(bot);
  assert.deepEqual(orders[0], { do: 'retaliate', on: false });
  assert.equal(orders[1].do, 'object');
  assert.equal(orders[1].option, 'Exit');
  assert.equal(orders[1].id, core.ObjectIdentifiers.ARENA_13);
  assert.deepEqual([orders[1].x, orders[1].y], [3360, 4030], 'the nearest gate');
  assert.equal(defend().handled, true, 'the engine takes no turn of its own while it leaves');
  c.bh.isLobbyTile = () => true;
  c.ask(bot);
  assert.deepEqual(c.removed, [bot.getUsername()], 'through the gate, it logs out');
});

test('death clears the escape: the next life decides again', (t) => {
  const c = crater();
  c.hooks.get('bounty-hunter:entered-lobby')({ player: c.human });
  c.tick();
  const bot = [...c.online.values()][0];
  t.mock.method(Math, 'random', () => 0.99);
  bot.food = [];
  const request = { player: bot, state: { pvp: { riskTolerance: 0.3 } } };
  c.hooks.get('player-bots:pvp-defensive-action')(request);
  assert.equal(c.ask(bot)[1].do, 'object');
  c.hooks.get('before-death')({ player: bot });
  bot.food = Array(8).fill({ getId: () => core.ItemIdentifiers.SHARK });
  assert.notEqual(c.ask(bot)[0]?.do, 'retaliate', 'no escape carried into the next life');
});

test('the bounty_hunter script is SDK-only, kits its bot for its band and style, and is a minigame script', () => {
  const { scripts } = require('../plugins/scriptbots/scripts/MinigameScripts.plugin');
  const script = scripts.find((entry) => entry.id === 'bounty_hunter');
  assert.equal(script.minigame, 'bounty-hunter');
  assert.equal(script.style, 'tick');
  assert.deepEqual(script.params.band.choices, ['any', '32-80', '81-100', '101-110', '111-120', '121-126']);
});

test('the bounty_hunter script kits its bot inside its combat band, in its style where the band has one', () => {
  const { assignTierKit } = require('../plugins/scriptbots/scripts/minigames/Minigame.ScriptBots');
  const { tierCombatLevel } = require('../plugins/scriptbots/scripts/pvp/PvpTierLoadouts.ScriptBots');
  const { getPvpProfile } = require('../plugins/scriptbots/scripts/pvp/PvpAssignment.ScriptBots');
  const { scripts } = require('../plugins/scriptbots/scripts/MinigameScripts.plugin');
  const script = scripts.find((entry) => entry.id === 'bounty_hunter');
  for (const band of ['32-80', '81-100', '101-110', '111-120', '121-126']) {
    const [min, max] = band.split('-').map(Number);
    const styles = new Set();
    for (const style of ['melee', 'range', 'hybrid']) {
      for (const profile of ['tier', 'elite']) {
        const state = { pvp: {} };
        script.prepare({ state, params: { band, style, profile, index: 0 } });
        assert.ok(state.pvp.generatedArchetypeId, `${band} ${style} ${profile}: a kit`);
        assert.equal(state.pvp.loadoutPending, true, 'put on at the first turn');
        assert.deepEqual(state.pvp.combatLevelRange, { min, max });
        const { PVP_LOADOUT_DEFINITIONS } = require('../plugins/scriptbots/scripts/pvp/PvpLoadoutRegistry.ScriptBots');
        const entry = PVP_LOADOUT_DEFINITIONS.archetypes.find((archetype) => archetype.id === state.pvp.generatedArchetypeId);
        const level = tierCombatLevel(entry, getPvpProfile(state.pvp.profileId));
        assert.ok(level >= min && level <= max, `${band} ${style} ${profile}: level ${level}`);
        const chosen = assignTierKit({ pvp: {} }, { tier: 'veteran', band: { min, max }, build: style, excludeF2p: true });
        if (chosen) styles.add(chosen.style);
      }
    }
    assert.ok(styles.size >= 1, band);
  }
});

test("a minigame bot's kit leaves the cape slot empty (the game's team shows)", () => {
  const { assignTierKit } = require('../plugins/scriptbots/scripts/minigames/Minigame.ScriptBots');
  const { __testing } = require('../plugins/scriptbots/scripts/pvp/PvpLoadoutPolicy.ScriptBots');
  const { data } = require('../plugins/scriptbots/scripts/pvp/Game.ScriptBots');
  const { scripts } = require('../plugins/scriptbots/scripts/MinigameScripts.plugin');
  for (const id of ['bounty_hunter', 'soul_wars']) {
    const state = { pvp: {} };
    scripts.find((entry) => entry.id === id).prepare({ state, params: { band: 'any', style: 'any', profile: 'tier', index: 0, tier: 'any' } });
    assert.deepEqual(state.pvp.emptySlots, ['cape'], id);
  }
  const state = { pvp: {} };
  assignTierKit(state, { tier: 'veteran', emptySlots: ['cape', 'head'] });
  const { cape, head, weapon } = data().slots;
  const kit = { equipment: Array.from({ length: 14 }, (_, slot) => ({ id: 1000 + slot, amount: 1 })) };
  __testing.emptySlots(kit, state.pvp.emptySlots);
  assert.equal(kit.equipment[cape].id, -1);
  assert.equal(kit.equipment[head].id, -1);
  assert.equal(kit.equipment[weapon].id, 1000 + weapon, 'the rest is kept');
});
