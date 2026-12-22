// Run after `yarn build`: node --test tests/castlewars-supplies.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const core = PluginManager.getCoreApi();
const data = require('../plugins/minigames/castlewars/Data.CastleWars')(core);
const Potions = require('../plugins/items/Potions.plugin');
const playing = new WeakSet();
const listeners = new Map();
const events = new Map();
let choices;
const api = new Proxy({
  core,
  persistAttribute() {},
  emitCanDrink: () => true,
  emitCanEat: () => true,
  onCustomEvent(name, handler) {
    if (!events.has(name)) events.set(name, []);
    events.get(name).push(handler);
  },
  emitCustomEvent(name, event) { for (const handler of events.get(name) ?? []) handler(event); },
  sendMultiChatboxPrompt(_player, _title, ...pairs) { choices = pairs; },
}, {
  get(object, key) {
    return object[key] ?? ((handler) => {
      if (!listeners.has(key)) listeners.set(key, []);
      listeners.get(key).push(handler);
    });
  },
});
const game = {
  data,
  inGameBounds: (location) => data.GAME_BOUNDS.some((bounds) => bounds.inside(location)),
  isPlaying: (player) => playing.has(player),
  requirePlaying(player) {
    if (playing.has(player)) return true;
    player.sendMessage('You can only do that during a game of Castle Wars.');
    return false;
  },
};

before(async () => {
  // Dream Mentor gives these Lunar spells (Wiki); the quest plugins are not loaded here.
  PluginManager.createApi("DreamMentorDone").onCustomEvent("quest:is-complete", (q) => { if (q.key === "dream_mentor") q.complete = true; });
  await CachePipeline.initialize(process.cwd());
  core.CacheDefinitions.registerCustomItems(require('../data/definitions/custom-items.json'));
  Potions.register(api);
  require('../plugins/minigames/castlewars/Supplies.CastleWars')(api, game);
  for (const startup of listeners.get('onServerStartup')) startup();
});

function player(t, active = true) {
  const p = new Player(null, new core.Location(2426, 3076, 1));
  const messages = [];
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(p, 'getPacketSender', () => sender);
  t.mock.method(p, 'sendMessage', (message) => messages.push(message));
  const animations = t.mock.method(p, 'performAnimation', () => {});
  if (active) playing.add(p);
  return { p, messages, animations };
}

function table(p, id, clickType = 1) {
  const object = new core.GameObject(id, new core.Location(2423, 3078, 1), 10, 0, null);
  const event = { player: p, object, clickType, handled: false };
  for (const handler of listeners.get('onObjectInteraction')) handler(event);
  return event;
}

function drink(p, id, slot = 0) {
  return listeners.get('onItemFirstAction')[0]({ player: p, itemId: id, slot });
}

test('Take-from and Take-5 supplies are instant, repeatable and use the correct tables', (t) => {
  const { p, animations } = player(t);
  table(p, core.ObjectIdentifiers.TABLE_450, 2);
  table(p, core.ObjectIdentifiers.TABLE_450);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.BANDAGES), 6);
  for (const id of [core.ObjectIdentifiers.TABLE_452, core.ObjectIdentifiers.TABLE_453, core.ObjectIdentifiers.TABLE_349]) {
    assert.ok(core.CacheDefinitions.getObject(id).actions.includes('Take-from'));
    assert.equal(table(p, id).handled, true);
  }
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.CASTLEWARS_BREW_4_), 3);
  assert.equal(animations.mock.callCount(), 0);
  assert.equal(p.getTimers().has(core.TimerKey.CASTLEWARS_TAKE_ITEM), false);
});

test('supply withdrawal refuses inactive players and full inventories', (t) => {
  const outside = player(t, false);
  table(outside.p, core.ObjectIdentifiers.TABLE_450);
  assert.equal(outside.p.getInventory().getAmount(core.ItemIdentifiers.BANDAGES), 0);
  const full = player(t);
  for (let slot = 0; slot < 28; slot++) full.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.BANDAGES, 1));
  table(full.p, core.ObjectIdentifiers.TABLE_453);
  assert.match(full.messages.at(-1), /inventory space/);
  assert.equal(full.p.getInventory().getAmount(core.ItemIdentifiers.CASTLEWARS_BREW_4_), 0);
});

test('the starting and corner-table pouches are the unlimited Castle Wars variant', (t) => {
  const { p } = player(t);
  api.emitCustomEvent('castlewars:started-player', { player: p });
  table(p, core.ObjectIdentifiers.TABLE_455);
  table(p, core.ObjectIdentifiers.TABLE_456);
  assert.equal(p.getInventory().getAmount(data.RUNE_POUCH), 1);
  assert.equal(data.RUNE_POUCH, 30692);
  assert.match(core.CacheDefinitions.getItem(data.RUNE_POUCH).examine, /Unlimited charges/);
  assert.equal(data.CLEANUP_ITEM_IDS.has(data.RUNE_POUCH), true);
  assert.equal(data.DEATH_REMOVE_ITEM_IDS.has(data.RUNE_POUCH), false, 'the pouch lasts for the entire game');
});

test('the pouch supplies combat spells only during a match and prevents free Magic experience', (t) => {
  const { p } = player(t);
  p.getInventory().adds(data.RUNE_POUCH, 1);
  const spell = core.CombatSpells.ICE_BARRAGE;
  function bypass(book = spell.getSpellbook()) {
    const event = { player: p, spellbook: book, spellId: spell.spellId(), bypass: null };
    for (const handler of listeners.get('onSpellRuneBypass')) handler(event);
    return event.bypass;
  }
  assert.equal(bypass(), true);
  assert.equal(bypass(core.MagicSpellbook.LUNAR), null, 'the same button in another spellbook is not free');
  const xp = { player: p, skill: core.Skill.MAGIC, allow: null };
  for (const handler of listeners.get('onCanGainExperience')) handler(xp);
  assert.equal(xp.allow, false);
  playing.delete(p);
  assert.equal(bypass(), null);
  playing.add(p);
  p.getInventory().delete(data.RUNE_POUCH, 1);
  assert.equal(bypass(), null);
});

test('unlimited minigame pouches cannot consume or store the ordinary pouch\'s saved runes', (t) => {
  const Pouch = require('../plugins/items/runepouch/Common.RunePouch');
  Pouch.init(api);
  const { p } = player(t);
  p.getInventory().adds(data.RUNE_POUCH, 1);
  p.getInventory().adds(core.ItemIdentifiers.WATER_RUNE, 100);
  assert.equal(Pouch.isPouch(p.getInventory().getItems()[0]), false);
  assert.equal(Pouch.findPouch(p), null);
  const use = { player: p, usedItem: p.getInventory().getItems()[0], usedWithItem: p.getInventory().getItems()[1], handled: false };
  require('../plugins/items/runepouch/Inventory.RunePouch')._test.useRuneOnPouch(use);
  assert.equal(use.handled, false);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.WATER_RUNE), 100);
  p.getInventory().adds(core.ItemIdentifiers.RUNE_POUCH, 1);
  assert.equal(Pouch.findPouch(p).getId(), core.ItemIdentifiers.RUNE_POUCH);
});

test('Castlewars brew uses normal potion cooldowns and restores stats, prayer and stamina', (t) => {
  const { p } = player(t);
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 50, false);
  p.setRunEnergy(10);
  p.getInventory().setItem(0, new core.Item(data.BREW_DOSES[0], 1));
  assert.equal(drink(p, data.BREW_DOSES[0]), true);
  assert.equal(p.getInventory().getItems()[0].getId(), data.BREW_DOSES[1]);
  // From 50/99: the super restore part first (to 82), then each boost added to that (rsprox 226/01702: a boost adds
  // to the current level; base + boost is only its cap).
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE]) assert.equal(p.getSkillManager().getCurrentLevel(skill), 82 + 19);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.RANGED), 82 + 13);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 82 + 10);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 82);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS), 50);
  assert.equal(p.getRunEnergy(), 30);
  assert.ok(p.getAttribute('potions:stamina:end') > Date.now());
  drink(p, data.BREW_DOSES[1]);
  assert.equal(p.getInventory().getItems()[0].getId(), data.BREW_DOSES[1], 'shared potion cooldown prevents double drinking');
});

test('game-only potions refuse drinking outside Castle Wars and while stunned', (t) => {
  const { p } = player(t, false);
  p.getInventory().setItem(0, new core.Item(data.BREW_DOSES[0], 1));
  drink(p, data.BREW_DOSES[0]);
  assert.equal(p.getInventory().getItems()[0].getId(), data.BREW_DOSES[0]);
  playing.add(p);
  p.getTimers().extendOrRegister(core.TimerKey.STUN, 2);
  drink(p, data.BREW_DOSES[0]);
  assert.equal(p.getInventory().getItems()[0].getId(), data.BREW_DOSES[0]);
});

test('content drink registration validates dose chains and cannot replace another potion', () => {
  for (const request of [
    { name: 'Invalid', chains: 'invalid', effect() {} },
    { name: 'Invalid', chains: [[data.BREW_DOSES[0]]], effect() {} },
    { name: 'Invalid', chains: [[-1]], effect() {} },
    { name: 'Invalid', chains: [[51001, 51001]], effect() {} },
  ]) {
    api.emitCustomEvent('potions:register', request);
    assert.equal(request.registered, undefined);
  }
  assert.equal(Potions.getPotionName(data.BREW_DOSES[0]), 'Castlewars brew');
});

test('bucket routing stands directly next to a Castle Wars tap', (t) => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2426, 3076);
  const { p } = player(t);
  const taps = [...MapObjects.mapObjects.values()].flat().filter((object) =>
    core.CacheDefinitions.getObject(object.getId()).name === 'Tap' && game.inGameBounds(object.getLocation()));
  assert.equal(taps.length, 2);
  for (const object of taps) {
    const at = object.getLocation();
    const event = { player: p, object, objectId: object.getId(), definition: object.getDefinition(), sourceLocation: { x: at.getX() + 3, y: at.getY() - 2, z: 0 }, destination: null };
    for (const handler of listeners.get('onObjectRoute')) handler(event);
    assert.ok(event.destination);
    assert.equal(Math.abs(event.destination.x - at.getX()) + Math.abs(event.destination.y - at.getY()), 1);
    assert.equal(core.RegionManager.blocked(new core.Location(event.destination.x, event.destination.y, event.destination.z), null), false);
  }
});

test('cleanup includes buckets and every potion dose; Lanthus and ground supplies use corrected canonical spawns', () => {
  for (const id of [core.ItemIdentifiers.BUCKET, core.ItemIdentifiers.BUCKET_OF_WATER, ...data.BREW_DOSES]) {
    assert.equal(data.CLEANUP_ITEM_IDS.has(id), true);
    assert.equal(data.DEATH_REMOVE_ITEM_IDS.has(id), false, 'supplies last until the player leaves the game');
  }
  const lanthus = require('../data/definitions/npc-spawns.json').filter((spawn) => spawn.name === 'Lanthus');
  assert.equal(lanthus.length, 1);
  assert.equal(lanthus[0].wanderRadius, 0);
  const spawns = require('../data/definitions/ground-items.json').filter((spawn) => spawn.description === 'Castle Wars');
  assert.equal(spawns.some((spawn) => spawn.id === core.ItemIdentifiers.BUCKET), false);
  const tinderboxes = spawns.filter((spawn) => spawn.id === core.ItemIdentifiers.TINDERBOX);
  assert.equal(tinderboxes.length, 4);
  assert.ok(tinderboxes.every((spawn) => spawn.respawn === 2));
  assert.deepEqual(data.ALTAR_SPAWNS, []);
});

for (const mode of ['free', 'outside', 'no-pouch', 'paid', 'law-instead-of-fire', 'low-magic', 'low-defence', 'wrong-book', 'magic-imbue']) {
  test(`native Humidify and Castle Wars pouch requirements: ${mode}`, async t => {
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const { ClientConnection } = require('../dist/net/NetworkBuilder');
    const nativeApi = PluginManager.createApi('Castle Wars native pouch regression');
    for (const [field, hook] of [['spellRuneBypassHooks', 'onSpellRuneBypass'], ['canGainExperienceHooks', 'onCanGainExperience']]) {
      const previous = PluginManager[field];
      PluginManager[field] = [];
      t.after(() => { PluginManager[field] = previous; });
      for (const handler of listeners.get(hook)) nativeApi[hook](handler);
    }
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
      send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel), new core.Location(2426, 3081, 1));
    p.setRegistered(true);
    p.setSpellbook(mode === 'wrong-book' ? core.MagicSpellbook.NORMAL : core.MagicSpellbook.LUNAR);
    for (const skill of [core.Skill.MAGIC, core.Skill.DEFENCE]) {
      const level = mode === 'low-magic' && skill === core.Skill.MAGIC ? 67
        : mode === 'low-defence' && skill === core.Skill.DEFENCE ? 39 : 99;
      p.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevel(skill, level, false);
    }
    if (!['outside', 'paid', 'law-instead-of-fire'].includes(mode)) playing.add(p);
    const inventory = p.getInventory();
    if (!['no-pouch', 'paid'].includes(mode)) inventory.adds(data.RUNE_POUCH, 1);
    inventory.adds(core.ItemIdentifiers.BUCKET, 2);
    if (mode === 'paid' || mode === 'law-instead-of-fire') {
      inventory.adds(core.ItemIdentifiers.ASTRAL_RUNE, 1).adds(core.ItemIdentifiers.WATER_RUNE, 3)
        .adds(mode === 'paid' ? core.ItemIdentifiers.FIRE_RUNE : core.ItemIdentifiers.LAW_RUNE, 1);
    }
    const spell = core.CacheDefinitions.getSpellByName(mode === 'magic-imbue' ? 'Magic Imbue' : 'Humidify');
    const experience = p.getSkillManager().getExperience(core.Skill.MAGIC);
    const connection = new ClientConnection(channel);
    connection.player = p;
    await connection.dispatch([{ type: 'widget_action', widgetId: spell.widgetId,
      groupId: spell.widgetId >>> 16, childId: spell.widgetId & 65535, buttonNum: 1, itemId: spell.itemId }]);
    connection.processTurnPackets();
    const casts = mode === 'free' || mode === 'paid';
    assert.equal(inventory.getAmount(core.ItemIdentifiers.BUCKET_OF_WATER), casts ? 2 : 0);
    assert.equal(inventory.getAmount(core.ItemIdentifiers.BUCKET), casts ? 0 : 2);
    if (casts) {
      assert.equal(p.getAnimation().getId(), core.CacheDefinitions.getSeqId('dream_player_humidify_spell'));
      assert.equal(p.getGraphic().getId(), core.CacheDefinitions.getSpotanimId('dream_humidify_spell_spotanim'));
    } else {
      assert.equal(p.getAnimation()?.getId() ?? -1, -1, 'a rejected cast cannot animate');
    }
    if (mode === 'free') assert.equal(p.getSkillManager().getExperience(core.Skill.MAGIC), experience, 'free pouch casts still grant no Magic XP');
    if (mode === 'paid') {
      for (const id of [core.ItemIdentifiers.ASTRAL_RUNE, core.ItemIdentifiers.WATER_RUNE, core.ItemIdentifiers.FIRE_RUNE]) {
        assert.equal(inventory.getAmount(id), 0, 'normal Humidify consumes the cache rune cost');
      }
    }
    if (mode === 'law-instead-of-fire') assert.equal(inventory.getAmount(core.ItemIdentifiers.LAW_RUNE), 1);
    if (!['no-pouch', 'paid'].includes(mode)) assert.equal(inventory.getAmount(data.RUNE_POUCH), 1);
  });
}

for (const name of ['Energy Transfer', 'Vengeance Other', 'Vengeance', 'Spellbook Swap']) {
  for (const mode of ['pouch', 'paid', 'outside', 'no-pouch']) {
    test(`native eligible Lunar pouch spell: ${name}, ${mode}`, async t => {
      const { PlayerSession } = require('../dist/net/PlayerSession');
      const { ClientConnection } = require('../dist/net/NetworkBuilder');
      const nativeApi = PluginManager.createApi('Castle Wars Lunar pouch regression');
      for (const [field, hook] of [['spellRuneBypassHooks', 'onSpellRuneBypass'], ['canGainExperienceHooks', 'onCanGainExperience']]) {
        const previous = PluginManager[field];
        PluginManager[field] = [];
        t.after(() => { PluginManager[field] = previous; });
        for (const handler of listeners.get(hook)) nativeApi[hook](handler);
      }
      const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
        send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
      const p = new Player(new PlayerSession(channel), new core.Location(2426, 3081, 1));
      const target = new Player(new PlayerSession(channel), new core.Location(2427, 3081, 1));
      p.setRegistered(true);
      p.setSpellbook(core.MagicSpellbook.LUNAR);
      for (const skill of [core.Skill.MAGIC, core.Skill.DEFENCE]) {
        p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
      }
      if (mode === 'pouch' || mode === 'no-pouch') playing.add(p);
      if (mode === 'pouch' || mode === 'outside') p.getInventory().adds(data.RUNE_POUCH, 1);
      const spell = core.CacheDefinitions.getSpellByName(name);
      const params = core.CacheDefinitions.getItem(spell.itemId).params;
      assert.equal(params.get(2259), 1, 'the actual cache marks this spell as pouch eligible');
      const costs = [];
      for (let param = 365; param <= 371; param += 2) {
        if (params.get(param)) costs.push([params.get(param), params.get(param + 1)]);
      }
      if (mode === 'paid') for (const [id, amount] of costs) p.getInventory().adds(id, amount);
      p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
      p.setSpecialPercentage(100);
      p.setRunEnergy(100);
      target.setSpecialPercentage(0);
      target.setRunEnergy(0);
      t.mock.method(core.World, 'getPlayers', () => ({ get: index => index === 1 ? target : p,
        forEach: fn => [p, target].forEach(fn), *[Symbol.iterator]() { yield p; yield target; } }));
      const connection = new ClientConnection(channel);
      connection.player = p;
      const experience = p.getSkillManager().getExperience(core.Skill.MAGIC);
      const targeted = name === 'Energy Transfer' || name === 'Vengeance Other';
      await connection.dispatch([targeted
        ? { type: 'spell_on_player', targetIndex: 1, spellWidget: spell.widgetId,
          spellChild: spell.widgetId & 65535, spellItemId: spell.itemId }
        : { type: 'widget_action', widgetId: spell.widgetId, groupId: spell.widgetId >>> 16,
          childId: spell.widgetId & 65535, buttonNum: 1, itemId: spell.itemId }]);
      connection.processTurnPackets();
      const casts = mode === 'pouch' || mode === 'paid';
      if (name === 'Energy Transfer') {
        assert.equal(p.getSpecialPercentage(), casts ? 0 : 100);
        assert.equal(target.getSpecialPercentage(), casts ? 100 : 0);
        assert.equal(target.getRunEnergy(), casts ? 100 : 0);
      } else if (name === 'Vengeance Other') {
        assert.equal(target.hasVengeanceReturn(), casts);
      } else if (name === 'Vengeance') {
        assert.equal(p.hasVengeanceReturn(), casts);
      } else {
        assert.equal(p.getDialogueManager().isActive(), casts, 'Spellbook Swap opens its existing book chooser');
        // Wiki (Spellbook Swap): the runes are spent when a book is selected.
        if (casts) p.getDialogueManager().handleOption(1);
      }
      if (casts) {
        assert.notEqual(p.getAnimation()?.getId() ?? -1, -1);
        for (const [id] of costs) assert.equal(p.getInventory().getAmount(id), 0, 'paid casts consume the cache cost; pouch casts need no carried runes');
      }
      if (mode === 'pouch' || mode === 'outside') assert.equal(p.getInventory().getAmount(data.RUNE_POUCH), 1);
      if (mode === 'pouch') assert.equal(p.getSkillManager().getExperience(core.Skill.MAGIC), experience);
      if (mode === 'paid') assert.ok(p.getSkillManager().getExperience(core.Skill.MAGIC) > experience, 'paid casts award Magic XP');
    });
  }
}

test('shops stay shut during a game, and open outside it', (t) => {
  const { p } = player(t, false);
  const ask = (name) => {
    const event = { player: p, shopId: 1001, allow: null, message: null };
    for (const handler of name === 'shop' ? listeners.get('onCanShop') : events.get('custom-shops:can-open')) handler(event);
    return event;
  };
  for (const name of ['shop', 'custom']) assert.notEqual(ask(name).allow, false, `${name}: outside a game`);
  playing.add(p);
  assert.equal(ask('shop').allow, false);
  const command = ask('custom');
  assert.equal(command.allow, false);
  assert.equal(command.message, "You can't open shops here.");
  playing.delete(p);
  assert.notEqual(ask('shop').allow, false, 'after the game');
});

test('a shop left open in the waiting room closes as the game starts', (t) => {
  const { p } = player(t, false);
  let closed = 0;
  t.mock.method(p, 'getPacketSender', () => ({ sendInterfaceRemoval: () => { closed++; } }));
  const start = () => { for (const handler of events.get('castlewars:started-player')) handler({ player: p }); };
  t.mock.method(p, 'getInventory', () => ({ getFreeSlots: () => 0, getAmount: () => 0 }));
  p.setStatus(core.PlayerStatus.NONE);
  start();
  assert.equal(closed, 0, 'nothing open');
  p.setStatus(core.PlayerStatus.SHOPPING);
  start();
  assert.equal(closed, 1);
});
