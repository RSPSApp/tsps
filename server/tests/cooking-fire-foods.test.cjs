// Run after `yarn build`: node --test tests/cooking-fire-foods.test.cjs
// Foods with their own cooking rules (OSRS Wiki, each item's page): bird, rabbit, beast and chompy meat
// are skewered on an iron spit and roasted on a fire, swamp paste cooks on a fire only and never
// burns, and a raw oomlie cooked unwrapped always burns. Lines from rev 243 recordings and in-game
// checks (docs/cooking.md).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Cookers = require('../plugins/skills/cooking/Cookers.Cooking');
let core, next = 3820;
const bots = process.env.DISABLE_PLAYER_BOTS;
const AT = [3211, 3215, 0];

const SPIT_ROASTS = [
  { raw: 'spit_raw_bird_meat', skewered: 'spit_skewered_bird_meat', roast: 'spit_roasted_bird_meat', burnt: 'spit_burned_bird_meat', level: 11, xp: 62.5, name: 'bird', skewerName: 'bird meat', refusal: 'spit-roast a bird..' },
  { raw: 'raw_rabbit', skewered: 'spit_skewered_rabbit_meat', roast: 'spit_roasted_rabbit_meat', burnt: 'spit_burned_rabbit_meat', level: 16, xp: 72.5, name: 'rabbit', skewerName: 'rabbit meat', refusal: 'spit-roast a rabbit..' },
  { raw: 'spit_raw_beast_meat', skewered: 'spit_skewered_beast_meat', roast: 'spit_roasted_beast_meat', burnt: 'spit_burned_beast_meat', level: 21, xp: 82.5, name: 'beast meat', skewerName: 'beast meat', refusal: 'spit-roast a beast..' },
  { raw: 'raw_chompy', skewered: 'spit_skewered_chompy', roast: 'cooked_chompy', burnt: 'chompy_burned', level: 30, xp: 100, name: 'chompy bird', skewerName: 'chompy bird meat', refusal: 'spit-roast a chompy bird.' },
];

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(AT[0], AT[1]);
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});

const obj = (name) => core.CacheDefinitions.getObjId(name);

/** A cook beside a Fire (or a Range) carrying `items` (gameval names, one slot each). */
function setup(t, items, { cooking = 99, firemaking = 99, cooker = 'fire', at = AT } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('cook' + next); p.setRegistered(true); p.setLocation(new core.Location(...at)); p.needsPlacement = false;
  for (const [skill, level] of [[core.Skill.COOKING, cooking], [core.Skill.FIREMAKING, firemaking]]) {
    p.getSkillManager().setMaxLevel(skill, level, true).setCurrentLevel(skill, level, true);
  }
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  for (const name of items) p.getInventory().add(new core.Item(obj(name), 1), true);
  const objectId = cooker === 'fire' ? core.ObjectIdentifiers.FIRE : core.CacheDefinitions.getLocId('range');
  const object = new core.GameObject(objectId, new core.Location(at[0] + 1, at[1], 0), 10, 0, null);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  const sent = { menu: null, spam: [], boxes: [], chat: [] };
  t.mock.method(p, 'sendMessage', (text) => sent.chat.push(text));
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendCreationMenu', (value) => { sent.menu = value; return sender; });
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, 'sendTypedMessage', (type, text) => { sent.spam.push(text); return typed(type, text); });
  t.mock.method(p.getDialogueManager(), 'startDialogues', (chain) => sent.boxes.push(chain));
  const held = (name) => p.getInventory().getAmount(obj(name));
  const xp = () => p.getSkillManager().getExperience(core.Skill.COOKING);
  return { p, object, sent, held, xp };
}

/** `roll` is every Math.random() while `run` and the ticks after it play out: 0 burns what can burn, 0.999 cooks. */
function withRoll(roll, run) {
  const previous = Math.random;
  Math.random = () => roll;
  try { run(); for (let i = 0; i < 8; i++) core.TaskManager.process(); } finally { Math.random = previous; }
}

function useOnCooker(p, object, name) {
  const slot = p.getInventory().getSlotForItemId(obj(name));
  const event = { player: p, object, objectId: object.getId(), itemId: obj(name), item: p.getInventory().get(slot), itemSlot: slot, handled: false };
  Cookers._test.handleCook(event);
  return event;
}

function useOnItem(p, used, usedWith) {
  const inventory = p.getInventory();
  const usedItemSlot = inventory.getSlotForItemId(obj(used)), usedWithItemSlot = inventory.getSlotForItemId(obj(usedWith));
  PM.emitItemOnItem({ player: p, usedItem: inventory.get(usedItemSlot), usedItemId: obj(used), usedItemSlot,
    usedWithItem: inventory.get(usedWithItemSlot), usedWithItemId: obj(usedWith), usedWithItemSlot, handled: false });
}

const FIREMAKING_LINE = 'You need a Firemaking level of 20 to use an iron spit.';
const textOf = (chain) => JSON.stringify(chain, (key, value) => value instanceof Map ? [...value.values()] : value);

test('an iron spit skewers bird, rabbit, beast and chompy meat, used either way round', (t) => {
  for (const food of SPIT_ROASTS) {
    for (const [used, usedWith] of [['spit_iron', food.raw], [food.raw, 'spit_iron']]) {
      const { p, sent, held } = setup(t, [food.raw, 'spit_iron']);
      const spitSlot = p.getInventory().getSlotForItemId(obj('spit_iron'));
      // No tick passes: skewering is done on the use.
      useOnItem(p, used, usedWith);
      assert.equal(p.getInventory().getSlotForItemId(obj(food.skewered)), spitSlot, 'the skewer takes the spit\'s slot');
      assert.deepEqual(sent.spam, [`You skewer the ${food.skewerName}.`]);
      assert.equal(held('spit_iron'), 0);
      assert.equal(held(food.raw), 0);
    }
  }
});

test('with several of each, one use skewers one, with no menu, into the first spit\'s slot', (t) => {
  const { p, sent, held } = setup(t, ['spit_raw_bird_meat', 'spit_raw_bird_meat', 'spit_iron', 'spit_iron']);
  const inventory = p.getInventory();
  // The second spit (slot 3) is the one used; the first (slot 2) is skewered, as recorded.
  PM.emitItemOnItem({ player: p, usedItem: inventory.get(3), usedItemId: obj('spit_iron'), usedItemSlot: 3,
    usedWithItem: inventory.get(0), usedWithItemId: obj('spit_raw_bird_meat'), usedWithItemSlot: 0, handled: false });
  assert.equal(sent.menu, null);
  assert.equal(inventory.getSlotForItemId(obj('spit_skewered_bird_meat')), 2);
  assert.equal(held('spit_skewered_bird_meat'), 1);
  assert.equal(held('spit_raw_bird_meat'), 1);
  assert.equal(held('spit_iron'), 1);
});

test('skewering and roasting need Firemaking 20: one chat line for both, no box', (t) => {
  const levels = { firemaking: 19 };
  const skewer = setup(t, ['spit_raw_bird_meat', 'spit_iron'], levels);
  withRoll(0.999, () => useOnItem(skewer.p, 'spit_iron', 'spit_raw_bird_meat'));
  assert.equal(skewer.held('spit_skewered_bird_meat'), 0);
  const roast = setup(t, ['spit_skewered_bird_meat'], levels);
  withRoll(0.999, () => useOnCooker(roast.p, roast.object, 'spit_skewered_bird_meat'));
  assert.equal(roast.held('spit_skewered_bird_meat'), 1);
  for (const { sent } of [skewer, roast]) {
    assert.deepEqual(sent.chat, [FIREMAKING_LINE]);
    assert.equal(sent.boxes.length, 0);
  }
});

test('under both levels a roast says the Firemaking line, not the Cooking box', (t) => {
  const { p, object, sent, held } = setup(t, ['spit_skewered_chompy'], { cooking: 11, firemaking: 19 });
  withRoll(0.999, () => useOnCooker(p, object, 'spit_skewered_chompy'));
  assert.deepEqual(sent.chat, [FIREMAKING_LINE]);
  assert.equal(sent.boxes.length, 0);
  assert.equal(held('spit_skewered_chompy'), 1);
});

test('skewering needs no Cooking level; roasting does, with a box', (t) => {
  for (const food of SPIT_ROASTS) {
    const skewer = setup(t, [food.raw, 'spit_iron'], { cooking: 1 });
    useOnItem(skewer.p, 'spit_iron', food.raw);
    assert.equal(skewer.held(food.skewered), 1, food.skewered);
    const roast = setup(t, [food.skewered], { cooking: food.level - 1 });
    withRoll(0.999, () => useOnCooker(roast.p, roast.object, food.skewered));
    assert.equal(roast.held(food.skewered), 1);
    assert.equal(roast.sent.boxes.length, 1);
    // The closing quote pins the number of periods.
    assert.ok(textOf(roast.sent.boxes[0]).includes(`level of ${food.level} to ${food.refusal}"`), food.skewered);
  }
});

test('a spit roast on a fire gives the roast, the spit back and the XP', (t) => {
  for (const food of SPIT_ROASTS) {
    const { p, object, sent, held, xp } = setup(t, [food.skewered]);
    const start = xp();
    withRoll(0.999, () => useOnCooker(p, object, food.skewered));
    assert.equal(held(food.roast), 1, food.roast);
    assert.ok(sent.spam.includes(`You spit-roast the ${food.name}.`), sent.spam.join(' | '));
    assert.equal(held('spit_iron'), 1);
    // getExperience reads whole points.
    assert.equal(xp() - start, Math.floor(food.xp * core.GameConstants.EXPERIENCE_MULTIPLIER));
  }
});

test('a burnt spit roast gives the burnt meat and the spit back', (t) => {
  for (const food of SPIT_ROASTS) {
    const { p, object, sent, held } = setup(t, [food.skewered], { cooking: food.level });
    withRoll(0, () => useOnCooker(p, object, food.skewered));
    assert.ok(sent.spam.includes(`You accidentally burn the ${food.name}.`), sent.spam.join(' | '));
    assert.equal(held(food.burnt), 1, food.burnt);
    assert.equal(held('spit_iron'), 1);
  }
});

test('with a full inventory each roast takes its skewer\'s slot and the spit drops to the ground', (t) => {
  for (const [roll, result, cooking] of [[0.999, 'roast', 99], [0, 'burnt', 11]]) {
    const food = SPIT_ROASTS[0];
    const { p, object, sent, held } = setup(t, Array(28).fill(food.skewered), { cooking });
    const onGround = () => core.ItemOnGroundManager.ownedBy(p.getUsername())
      .filter((ground) => ground.getItem().getId() === obj('spit_iron'));
    t.after(() => { for (const ground of onGround()) core.ItemOnGroundManager.deregister(ground); core.ItemOnGroundManager.process(); });
    assert.equal(p.getInventory().getFreeSlots(), 0);
    useOnCooker(p, object, food.skewered);
    withRoll(roll, () => sent.menu.execute(obj(food.skewered), 1));
    assert.equal(held(food[result]), 1, result);
    assert.equal(held(food.skewered), 27, result);
    assert.equal(held('spit_iron'), 0, result);
    assert.equal(onGround().length, 1, result);
  }
});

test('spit roasts and swamp paste are not cooked on a range: a box each', (t) => {
  for (const name of [...SPIT_ROASTS.map((food) => food.skewered), 'rawswamppaste']) {
    const { p, object, sent, held } = setup(t, [name], { cooker: 'range' });
    assert.equal(useOnCooker(p, object, name).handled, true, name);
    assert.match(textOf(sent.boxes[0]), name === 'rawswamppaste' ? /You need to warm that over a fire\./
      : /You need to cook that on a fire, rather than a range\./);
    assert.deepEqual(sent.chat, [], name);
    Cookers._test.handleCookClick({ player: p, object });
    assert.equal(sent.menu, null, name);
    assert.equal(held(name), 1);
  }
});

test('raw bird, beast and chompy meat need the spit, on a fire or a range; a raw rabbit still cooks as it is', (t) => {
  for (const cooker of ['fire', 'range']) {
    for (const [name, line] of [['spit_raw_bird_meat', /You need to cook that as a spit roast\./],
      ['spit_raw_beast_meat', /You need to cook that as a spit roast\./],
      ['raw_chompy', /This is too big; you need a spit roast for this big bird\./]]) {
      const { p, object, sent, held } = setup(t, [name], { cooker });
      assert.equal(useOnCooker(p, object, name).handled, true, name);
      assert.match(textOf(sent.boxes[0]), line);
      assert.deepEqual(sent.chat, []);
      assert.equal(held(name), 1);
    }
  }
  const { p, object, held } = setup(t, ['raw_rabbit']);
  withRoll(0.999, () => useOnCooker(p, object, 'raw_rabbit'));
  assert.equal(held('cooked_rabbit'), 1);
});

test('swamp paste never burns: 2 XP and the recorded line at level 1', (t) => {
  const { p, object, sent, held, xp } = setup(t, ['rawswamppaste'], { cooking: 1 });
  const start = xp();
  // A roll of 0 burns anything that can burn.
  withRoll(0, () => useOnCooker(p, object, 'rawswamppaste'));
  assert.equal(held('swamppaste'), 1);
  assert.equal(held('rawswamppaste'), 0);
  assert.equal(xp() - start, 2 * core.GameConstants.EXPERIENCE_MULTIPLIER);
  assert.ok(sent.spam.includes('You warm the paste over the fire. It thickens into a sticky goo.'), sent.spam.join(' | '));
});

test('swamp paste with no room drops to the ground until the last raw one frees its slot', (t) => {
  const { p, object, sent, held } = setup(t, Array(27).fill('spit_iron'));
  p.getInventory().add(new core.Item(obj('rawswamppaste'), 2), true);
  const onGround = () => core.ItemOnGroundManager.ownedBy(p.getUsername())
    .filter((ground) => ground.getItem().getId() === obj('swamppaste'));
  t.after(() => { for (const ground of onGround()) core.ItemOnGroundManager.deregister(ground); core.ItemOnGroundManager.process(); });
  assert.equal(p.getInventory().getFreeSlots(), 0);
  useOnCooker(p, object, 'rawswamppaste');
  withRoll(0.999, () => sent.menu.execute(obj('rawswamppaste'), 2));
  assert.equal(held('rawswamppaste'), 0);
  assert.equal(held('swamppaste'), 1);
  assert.equal(onGround().length, 1);
});

test('a spit roast ends with its animation, sound and the meat\'s effect on the fire', (t) => {
  for (const [skewered, graphic] of [['spit_skewered_bird_meat', 'spitroast_bird'], ['spit_skewered_rabbit_meat', 'spitroast_rabbit'],
    ['spit_skewered_beast_meat', 'spitroast_beast'], ['spit_skewered_chompy', 'spitroast_chompy']]) {
    const { p, object } = setup(t, [skewered]);
    const effects = { animations: [], sounds: [], graphics: [] };
    const sender = p.getPacketSender();
    t.mock.method(p, 'performAnimation', (animation) => effects.animations.push(animation.getId()));
    t.mock.method(sender, 'sendSound', (id) => { effects.sounds.push(id); return sender; });
    t.mock.method(sender, 'sendGlobalGraphic', (value, at) => { effects.graphics.push([value.getId(), at.getX()]); return sender; });
    withRoll(0.999, () => useOnCooker(p, object, skewered));
    assert.deepEqual(effects.animations, [core.CacheDefinitions.getSeqId('spit_end_anim_player')], skewered);
    assert.deepEqual(effects.sounds, [2578], skewered);
    assert.deepEqual(effects.graphics, [[core.CacheDefinitions.getSpotanimId(graphic), object.getLocation().getX()]], skewered);
  }
});

test('walking right after a roast sends no reset, which would cut its end animation short (rev 243 recording)', (t) => {
  for (const carried of [1, 2]) {
    const { p, object, sent, held } = setup(t, Array(carried).fill('spit_skewered_bird_meat'));
    const animations = [];
    t.mock.method(p, 'performAnimation', (animation) => animations.push(animation.getId()));
    t.mock.method(Math, 'random', () => 0.999);
    useOnCooker(p, object, 'spit_skewered_bird_meat');
    if (carried > 1) sent.menu.execute(obj('spit_skewered_bird_meat'), carried);
    for (let i = 0; i < 8 && !animations.length; i++) core.TaskManager.process();
    t.mock.method(p.getMovementQueue(), 'size', () => 1);
    for (let i = 0; i < 6; i++) core.TaskManager.process();
    assert.deepEqual(animations, [core.CacheDefinitions.getSeqId('spit_end_anim_player')], `${carried} carried`);
    assert.equal(held('spit_roasted_bird_meat'), 1, 'walking stops the rest');
    assert.equal(held('spit_skewered_bird_meat'), carried - 1);
    t.mock.reset();
  }
});

test('a raw oomlie: the line at once, burnt 3 ticks later with a box, one at a time, even at 99', (t) => {
  for (const cooker of ['fire', 'range']) {
    const { p, object, sent, held, xp } = setup(t, ['raw_oomlie', 'raw_oomlie'], { cooker });
    const start = xp();
    const previous = Math.random;
    Math.random = () => 0.999;
    try {
      useOnCooker(p, object, 'raw_oomlie');
      assert.equal(sent.menu, null, cooker);
      assert.deepEqual(sent.spam, ['You cook the Oomlie Meat on the fire...']);
      core.TaskManager.process();
      core.TaskManager.process();
      assert.equal(held('burnt_uw_oomlie'), 0, `${cooker}: not before the third tick`);
      core.TaskManager.process();
      assert.equal(held('burnt_uw_oomlie'), 1, cooker);
      for (let i = 0; i < 8; i++) core.TaskManager.process();
    } finally { Math.random = previous; }
    assert.equal(held('raw_oomlie'), 1, 'one at a time');
    assert.deepEqual(sent.spam, ['You cook the Oomlie Meat on the fire...']);
    assert.equal(xp(), start);
    assert.match(textOf(sent.boxes[0]), /far too delicate to cook like this/);
  }
});

test('a wrapped oomlie has its own cooking line', (t) => {
  const { p, object, sent } = setup(t, ['wrapped_oomlie']);
  withRoll(0.999, () => useOnCooker(p, object, 'wrapped_oomlie'));
  assert.ok(sent.spam.includes('You cook the wrapped oomlie meat.'), sent.spam.join(' | '));
});

test('a raw oomlie needs Cooking 50, to cook as it is (a box) or to wrap (a chat line)', (t) => {
  const cook = setup(t, ['raw_oomlie'], { cooking: 49 });
  withRoll(0.999, () => useOnCooker(cook.p, cook.object, 'raw_oomlie'));
  assert.ok(textOf(cook.sent.boxes[0]).includes('You need a Cooking level of 50 to cook Oomlie Meat."'));
  assert.equal(cook.held('raw_oomlie'), 1);
  const wrap = setup(t, ['palm_leaf', 'raw_oomlie'], { cooking: 49 });
  useOnItem(wrap.p, 'palm_leaf', 'raw_oomlie');
  assert.deepEqual(wrap.sent.chat, ['You need a cooking level of 50 to prepare this food.']);
  assert.equal(wrap.sent.boxes.length, 0);
  assert.equal(wrap.held('wrapped_oomlie'), 0);
});

test('a palm leaf wraps one raw oomlie on the use: its slot, 10 XP and the recorded lines', (t) => {
  for (const [used, usedWith] of [['palm_leaf', 'raw_oomlie'], ['raw_oomlie', 'palm_leaf']]) {
    const { p, sent, held, xp } = setup(t, ['raw_oomlie', 'palm_leaf', 'raw_oomlie', 'palm_leaf'], { cooking: 50 });
    const start = xp();
    useOnItem(p, used, usedWith);
    assert.equal(sent.menu, null);
    assert.equal(p.getInventory().getSlotForItemId(obj('wrapped_oomlie')), 0);
    assert.equal(held('raw_oomlie'), 1);
    assert.equal(held('palm_leaf'), 1);
    assert.equal(xp() - start, Math.floor(10 * core.GameConstants.EXPERIENCE_MULTIPLIER));
    assert.deepEqual(sent.spam, ['You cut the delicate meat from the Oomlie Bird carcass.',
      'You carefully construct a small parcel out of the palm leaf.', 'You place the delicate oomlie meat inside. ']);
    assert.deepEqual(sent.chat, ['The palm leaf should protect the meat from being burnt.']);
  }
});

test('mixing swamp paste: one on the use with no menu, its lines by which item is used on which', (t) => {
  for (const [used, usedWith, lines] of [
    ['pot_flour', 'swamp_tar', ['You mix the flour with the swamp tar', 'It mixes into a paste']],
    ['swamp_tar', 'pot_flour', ['You mix the flour with the swamp tar.<br>It mixes into a paste.']],
  ]) {
    const { p, sent, held } = setup(t, ['pot_flour', 'pot_flour', 'swamp_tar']);
    useOnItem(p, used, usedWith);
    assert.equal(sent.menu, null);
    assert.equal(held('rawswamppaste'), 1);
    assert.equal(held('pot_flour'), 1);
    assert.equal(held('pot_empty'), 1);
    assert.deepEqual(sent.spam, lines);
  }
});

test('mixing swamp paste with no room drops the paste; the empty pot takes the flour\'s slot', (t) => {
  const { p, held } = setup(t, ['pot_flour', ...Array(26).fill('spit_iron')]);
  p.getInventory().add(new core.Item(obj('swamp_tar'), 5), true);
  const onGround = () => core.ItemOnGroundManager.ownedBy(p.getUsername())
    .filter((ground) => ground.getItem().getId() === obj('rawswamppaste'));
  t.after(() => { for (const ground of onGround()) core.ItemOnGroundManager.deregister(ground); core.ItemOnGroundManager.process(); });
  assert.equal(p.getInventory().getFreeSlots(), 0);
  useOnItem(p, 'pot_flour', 'swamp_tar');
  assert.equal(p.getInventory().getSlotForItemId(obj('pot_empty')), 0);
  assert.equal(held('swamp_tar'), 4);
  assert.equal(held('rawswamppaste'), 0);
  assert.equal(onGround().length, 1);
});

test('Skrach\'s beach scene opens once for a batch of chompies cooked from the menu, and ends the batch', (t) => {
  // The beach east of x 2700 and south of y 3300, where the quest hears of the cooked chompy.
  const beach = [2790, 3077, 0];
  core.RegionManager.loadMapFiles(beach[0], beach[1]);
  const { p, object, sent, held } = setup(t, Array(3).fill('spit_skewered_chompy'), { at: beach });
  p.setAttribute('quest.recipe_for_disaster.stage', 4);
  p.setAttribute('recipe-for-disaster:skrach-state', 7);
  const runtime = require('../plugins/quests/QuestRuntime');
  const scenes = [];
  t.mock.method(runtime, 'startTranscript', (api, player, npcId, page, variant) => { scenes.push(variant); return true; });
  t.mock.method(Math, 'random', () => 0.999);
  useOnCooker(p, object, 'spit_skewered_chompy');
  assert.ok(sent.menu, 'three skewered chompies open the cook menu');
  sent.menu.execute(obj('spit_skewered_chompy'), 3);
  for (let i = 0; i < 20; i++) core.TaskManager.process();
  assert.deepEqual(scenes, ['ranting-with-rantz-after-cooking-the-chompy-on-the-beach']);
  assert.equal(held('cooked_chompy'), 1, 'the scene ends the batch');
  assert.equal(held('spit_skewered_chompy'), 2);
});

test('Skrach\'s beach scene opens once when a league relic cooks the whole batch in one cycle', (t) => {
  // The beach east of x 2700 and south of y 3300, where the quest hears of the cooked chompy.
  const beach = [2790, 3077, 0];
  core.RegionManager.loadMapFiles(beach[0], beach[1]);
  const { p, object, sent, held } = setup(t, Array(3).fill('spit_skewered_chompy'), { at: beach });
  p.setAttribute('quest.recipe_for_disaster.stage', 4);
  p.setAttribute('recipe-for-disaster:skrach-state', 7);
  const runtime = require('../plugins/quests/QuestRuntime');
  const scenes = [];
  t.mock.method(runtime, 'startTranscript', (api, player, npcId, page, variant) => { scenes.push(variant); return true; });
  t.mock.method(Math, 'random', () => 0.999);
  t.mock.method(require('../plugins/skills/cooking/Common.Cooking'), 'actionsPerCycle', () => 28);
  useOnCooker(p, object, 'spit_skewered_chompy');
  assert.ok(sent.menu, 'three skewered chompies open the cook menu');
  sent.menu.execute(obj('spit_skewered_chompy'), 3);
  for (let i = 0; i < 20; i++) core.TaskManager.process();
  assert.deepEqual(scenes, ['ranting-with-rantz-after-cooking-the-chompy-on-the-beach']);
  assert.equal(held('cooked_chompy'), 1, 'the scene ends the batch');
  assert.equal(held('spit_skewered_chompy'), 2);
});
