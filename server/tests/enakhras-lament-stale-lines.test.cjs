// Run after `yarn build`: node --test tests/enakhras-lament-stale-lines.test.cjs
//
// Every talk, box, menu and question of Enakhra's Lament, left at every line of it: moved far away (and back), teleporting
// by spell or tablet, or dying, and then the line continued or the option picked. Nothing may follow: no stage, no item
// given or taken, no scene, no further line. The clicks that close a chat are tried the same way. Real packets, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const { h, LUMBRIDGE, VARROCK, CLICKS, TELEPORTS, where, near, send, equip, moveTo, die, logout, each } = require('./helpers/enakhras-lament-exits.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const Q = 'quest.enakhras_lament.', MADE = { [`${Q}head-choice`]: 1, [`${Q}head-made`]: 1 };
const FREED = 1 << 29, PLACED = 1 << 17, AT_WALL = [3105, 9292, 1], HEARD = { [`${Q}wall-taken`]: 3, [`${Q}boneguard-heard`]: 1 };
const Z_DOOR = [3104, 9305];
const SURFACE = [3190, 2926, 0], IN_TEMPLE = [3127, 9324, 0], AT_PEDESTAL = [3103, 9312, 1], BY_WALL = [3103, 9296, 1], TOP = [3108, 9318, 2];
const WHERE = "Do you know where the statue's head is?", MORE = 'Yes, I have more stone.';
/** What the quest's own actions and scenes play on the player: carving, pushing, prising a limb off, falling. */
const QUEST_ANIMATIONS = new Set([713, 810, 827, 898, 1248, 1252, 3094, 3102, 3103]);
let I;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3190, 2925], [3128, 9326], [3079, 9335], [3079, 9297], [3128, 9287], [3104, 9312], [3104, 9292], [3090, 9307], LUMBRIDGE, VARROCK], { definitions: true });
  temple.spawnTemple();
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const world = (id) => temple.spawned.find((npc) => npc.getId() === id);
const lazim = (id) => (f) => h.talk(f, world(id));
const seen = (form) => (f) => h.talk(f, temple.shownAs(f, form));
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
const chisel = (item) => (f) => h.dispatch(f, { type: 'inventory_use_on', slot: slotOf(f, I.CHISEL), itemId: I.CHISEL, target: { kind: 'inventory', slot: slotOf(f, I[item]), itemId: I[item] } });
const useOn = (objectId, [x, y], item) => (f) => h.dispatch(f, { type: 'item_on_object', objectId, x, y, itemId: I[item], slot: slotOf(f, I[item]), widgetId: 149 << 16 });
const feed = (f) => h.dispatch(f, { type: 'item_on_npc', targetIndex: world(3568).getIndex(), itemId: I.BREAD, slot: slotOf(f, I.BREAD), widgetId: 149 << 16 });
const click = (id, tile) => (f) => h.clickObject(f, id, tile);
const protect = (f) => { f.player.getPrayerActive()[h.core.PrayerHandler.PROTECT_FROM_MELEE] = true; };

/** Talk -> [how it opens, what is picked in its menus, in order]. */
const TALKS = {
  'the offer, taken': [{ stage: 0, at: SURFACE, open: lazim(6150) }, ['Yes.', "Okay, I'll get on with it."]],
  'the offer, refused': [{ stage: 0, at: SURFACE, open: lazim(6150) }, ['No.']],
  'stone for the base': [{ stage: 1, at: SURFACE, items: ['SANDSTONE_10KG_', 'SANDSTONE_10KG_'], attributes: { [`${Q}base-kg`]: 12 }, open: lazim(6150) },
    [MORE, "Here's a large 10 kg block.", MORE, "Here's a large 10 kg block."]],
  'the lost base': [{ stage: 2, at: SURFACE, attributes: { [`${Q}base-kg`]: 32 }, open: lazim(6150) }, []],
  'the word about the body': [{ stage: 4, at: SURFACE, open: lazim(6150) }, ["I'll do it right away!"]],
  'stone for the body': [{ stage: 4, at: SURFACE, items: ['SANDSTONE_10KG_', 'SANDSTONE_2KG_'], attributes: { [`${Q}body-kg`]: 8 }, open: lazim(6150) },
    [MORE, "Here's a large 10 kg block.", MORE, "Here's a small 2 kg block."]],
  'the lost body': [{ stage: 5, at: SURFACE, attributes: { [`${Q}body-kg`]: 20 }, open: lazim(6150) }, []],
  "whose head: Lazim's": [{ stage: 8, at: SURFACE, open: lazim(6150) }, ['I think it should have your head.']],
  "whose head: Zamorak's": [{ stage: 8, at: SURFACE, open: lazim(6150) }, ["I think it should have a god's head.", "I'll use Zamorak's head for the statue."]],
  'the granite carved': [{ stage: 8, at: SURFACE, items: ['CHISEL', 'GRANITE_5KG_'], attributes: { [`${Q}head-choice`]: 1 }, open: chisel('GRANITE_5KG_') }, ['The head of Lazim, the sculptor']],
  'the head approved, and the fall': [{ stage: 9, at: SURFACE, items: ['STONE_HEAD'], attributes: MADE, open: lazim(6150) }, []],
  'the wrong head': [{ stage: 9, at: SURFACE, items: ['STONE_HEAD_2'], attributes: { ...MADE, [`${Q}head-made`]: 2 }, open: lazim(6150) }, ["Yes, I'd like to change my choice.", "I think it should have a camel's head."]],
  'the head tried on the statue first': [{ stage: 9, at: [3190, 2924, 0], items: ['STONE_HEAD'], attributes: MADE, open: useOn(10952, [3189, 2925], 'STONE_HEAD') }, []],
  'a block split in two': [{ stage: 1, at: SURFACE, items: ['CHISEL', 'SANDSTONE_10KG_'], open: chisel('SANDSTONE_10KG_') }, ['Yes.']],
  'inside the temple': [{ stage: 10, at: IN_TEMPLE, attributes: MADE, open: lazim(6151) }, []],
  'the way on': [{ stage: 11, at: IN_TEMPLE, attributes: MADE, open: lazim(6151) }, ['How do I get further into the temple?']],
  ...Object.fromEntries(['left arm', 'right arm', 'left leg', 'right leg'].map((limb) => [`the statue's ${limb}`,
    [{ stage: 11, at: [3128, 9326, 0], items: ['CHISEL'], open: useOn(10970, [3129, 9325], 'CHISEL') }, [`Remove the statue's ${limb}`]]])),
  "the statue's head": [{ stage: 11, at: IN_TEMPLE, attributes: MADE, open: lazim(6151) }, [WHERE]],
  "the statue's head, lost": [{ stage: 11, at: IN_TEMPLE, attributes: { ...MADE, [`${Q}head-handed`]: 1 }, open: lazim(6151) }, [WHERE]],
  'the head by way of the pedestal': [{ stage: 14, at: IN_TEMPLE, attributes: MADE, open: lazim(6151) }, ["Can you help me with this pedestal I've found?"]],
  'the head by way of the pedestal, lost': [{ stage: 14, at: IN_TEMPLE, attributes: { ...MADE, [`${Q}head-handed`]: 1 }, open: lazim(6151) }, ["Can you help me with this pedestal I've found?"]],
  ...Object.fromEntries([['left arm', 1], ['right arm', 2], ['left leg', 4], ['right leg', 8]].map(([limb, bit]) => [`the lost ${limb}`,
    [{ stage: 11, at: IN_TEMPLE, items: ['STONE_HEAD'], attributes: { ...MADE, [`${Q}bits`]: bit }, open: lazim(6151) }, []]])),
  'the north door': [{ stage: 12, at: [3127, 9337, 0], items: ['STONE_RIGHT_ARM'], open: click(11066, [3126, 9337]) }, []],
  'the north-west door': [{ stage: 12, at: [3079, 9335, 0], items: ['STONE_LEFT_LEG'], open: click(11068, [3079, 9334]) }, []],
  'the south-west door': [{ stage: 12, at: [3081, 9287, 0], items: ['STONE_LEFT_ARM'], open: click(11064, [3082, 9287]) }, []],
  'the south-east door': [{ stage: 12, at: [3129, 9289, 0], items: ['STONE_RIGHT_LEG'], open: click(11070, [3129, 9290]) }, []],
  'a sigil in its door': [{ stage: 13, at: [3104, 9305, 0], items: ['Z_SIGIL'], open: (f) => h.clickObject(f, 11051, Z_DOOR) }, []],
  'the mould': [{ stage: 14, at: AT_PEDESTAL, items: ['SOFT_CLAY'], open: useOn(10987, [3104, 9312], 'SOFT_CLAY') }, []],
  'the pedestal': [{ stage: 14, at: AT_PEDESTAL, items: ['STONE_HEAD_5'], open: useOn(10987, [3104, 9312], 'STONE_HEAD_5') }, []],
  'food for Pentyn': [{ stage: 14, at: [3091, 9324, 1], items: ['BREAD'], open: feed }, ["It's okay, I don't need any help."]],
  'the first boneguard': [{ stage: 16, at: [3104, 9309, 2], open: (f) => h.talk(f, temple.shownAs(f, 3570), 2) }, []],
  'the last stone trimmed, and her cry': [{ stage: 18, at: AT_WALL, items: ['CHISEL'], attributes: { [`${Q}bits`]: PLACED, [`${Q}wall-taken`]: 2 },
    async open(f) { await useOn(11027, [3105, 9291], 'CHISEL')(f); h.ticks(f, 2); } }, []],
  'the second boneguard': [{ stage: 17, at: BY_WALL, before: protect, open: seen(3577) },
    ['Why did you attack me?', 'About this wall...', 'How long will it take?', 'Where do I get the stone?', 'How do I build the wall?']],
  'the second boneguard, asked who': [{ stage: 17, at: BY_WALL, before: protect, open: seen(3577) }, ["Who's trapped you in this form?", "Okay, I'll start building."]],
  'the second boneguard, helped at once': [{ stage: 17, at: BY_WALL, before: protect, open: seen(3577) }, ["Of course, I'll help you out.", "Okay, I'll start building."]],
  'the second boneguard, heard out with the wall built': [{ stage: 19, at: BY_WALL, attributes: { [`${Q}wall-taken`]: 3 }, open: seen(3577) }, ["Who's trapped you in this form?", "Okay, I'll start building."]],
  'the wall finished, and the change to Akthanakos': [{ stage: 19, at: BY_WALL, attributes: HEARD, open: seen(3577) }, []],
  'Akthanakos, the Camulet and the last scene': [{ stage: 19, at: [3105, 9296, 1], attributes: { ...HEARD, [`${Q}bits`]: FREED }, open: seen(3578) }, []],
  'after the quest, refused': [{ stage: 20, at: TOP, open: lazim(6153) }, ["I couldn't do that!"]],
  'after the quest, signed up': [{ stage: 20, at: TOP, open: lazim(6153) }, ['Sure, sign me up!']],
  'after the quest, a lost Camulet': [{ stage: 20, at: TOP, attributes: { [`${Q}post-quest`]: 1 }, open: lazim(6153) }, []],
  'after the quest, a million coins': [{ stage: 20, at: TOP, items: ['CAMULET'], coins: 1_000_000, attributes: { [`${Q}post-quest`]: 1 }, open: lazim(6153) },
    ['Why do you need so much money for it?', "Okay, here's one million coins."]],
  'Pentyn after the quest': [{ stage: 20, at: [3091, 9324, 1], open: seen(3568) }, []],
};

/** Exit -> how it goes. `away`: where it takes the player; `gone`: whether they are off at once. The clicks only close the chat. */
const EXITS = {
  'moved away': { run: (f) => moveTo(f, LUMBRIDGE), away: () => LUMBRIDGE },
  'moved away and back': { run: (f) => { const at = where(f); moveTo(f, LUMBRIDGE); h.tick(f); moveTo(f, at); }, away: (at) => at },
  'a teleport tablet': { run: (f) => send(f, TELEPORTS['a teleport tablet'](f)), away: () => VARROCK },
  'a teleport spell': { run: (f) => send(f, TELEPORTS['a teleport spell'](f)), away: () => VARROCK },
  death: { run: die, away: () => null },
  ...Object.fromEntries(Object.entries(CLICKS).map(([name, packet]) => [name, { run: (f) => send(f, packet(f)) }])),
};
const ALWAYS = Object.entries(EXITS).filter(([name, { away }]) => away || name === 'a walk' || name === 'Escape');
const IN_TURN = Object.entries(EXITS).filter((exit) => !ALWAYS.includes(exit));
/** Every line by every exit takes minutes: run it with ALL_EXITS=1. Else the clicks that only close a chat take turns, a line each. */
const exitsAt = (depth) => (process.env.ALL_EXITS ? Object.entries(EXITS) : [...ALWAYS, IN_TURN[depth % IN_TURN.length]]);

async function open(t, { stage, at, items = [], attributes = {}, coins = 0, before: prepare, open: start }) {
  for (const name of items) assert.ok(I[name], name);
  const f = h.actor(t, { stage, at, items: items.map((name) => I[name]), attributes: { 'account:onboarded': true, ...attributes } });
  for (const skill of ['CRAFTING', 'FIREMAKING', 'PRAYER']) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60);
  if (coins) f.player.getInventory().add(new h.core.Item(I.COINS, coins), false);
  equip(f);
  h.ticks(f, 2);
  prepare?.(f);
  await start(f);
  return f;
}

/** Continues the line on screen, or picks the menu's next option; false when the talk is over, or has started a scene. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line || (line.who === 'menu' && !picks.length)) return false;
  if (line.who === 'menu') await h.choose(f, picks.shift());
  else await h.continueLine(f);
  return h.shown(f) !== null && !f.player.getMovementQueue().isMovementBlocked();
}

/** What the client sends for the line or option it still has on screen. */
function answer(f, line, picks) {
  if (line.who === 'menu') return { type: 'dialogue_continue', widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split('|').indexOf(picks[0]) + 1 };
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: 'dialogue_continue', widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
}

const SAVED = ['bits', 'base-kg', 'body-kg', 'head-choice', 'head-made', 'wall-taken', 'rubble-taken', 'head-handed', 'body-told', 'boneguard-heard', 'post-quest', 'camulet-unlimited']
  .map((key) => Q + key).concat('camulet:charges');
const saved = (f) => [h.stage(f), f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE), ...SAVED.map((key) => f.player.getAttribute(key))].map((value) => Number(value) || 0);
const carried = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => `${item.getAmount()} of ${item.getId()}`).sort();

/** Opens the talk and goes `depth` lines into it: null when it is over by then. */
async function openTo(t, setup, picks, depth) {
  const f = await open(t, setup), left = [...picks];
  if (depth === 0) assert.ok(h.shown(f), 'the talk opens');
  for (let i = 0; i < depth; i++) if (!await goOn(f, left)) return null;
  const line = h.shown(f);
  if (line.who === 'menu' && !left.length) return null;
  if (line.who === 'menu') assert.ok(line.text.split('|').includes(left[0]), `"${left[0]}" is offered: ${line.text}`);
  return { f, line, left };
}

for (const [talk, [setup, picks]] of Object.entries(TALKS)) {
  test(`${talk}: left at any line, it moves on, gives, takes and opens nothing`, async () => {
    let depth = 0;
    for (let over = false; !over; depth++) {
      for (const [name, { run, away }] of exitsAt(depth)) await each(async (t) => {
        const reached = await openTo(t, setup, picks, depth);
        if (!reached) { over = true; return; }
        const { f, line, left } = reached, at = where(f), what = `${name} at "${line.text}"`;
        const was = saved(f), stale = answer(f, line, left);
        await run(f);
        const pack = carried(f), said = f.said.length, done = f.animations.length;
        await send(f, stale);
        assert.deepEqual([carried(f), saved(f)], [pack, was], what);
        for (let i = 0; i < (away ? 9 : 3); i++) h.tick(f);
        await send(f, stale); // and once more where they are now
        h.tick(f);
        assert.deepEqual(saved(f), was, what);
        if (name === 'death') assert.deepEqual(carried(f).filter((item) => !pack.includes(item) && item !== `1 of ${I.BLACK_CAPE}`), [], what); // the cape they wore
        else if (name !== 'a teleport spell' && name !== 'a teleport tablet') assert.deepEqual(carried(f), pack, what);
        assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
        assert.ok(f.player.getPrivateArea() === null, `${what}: a scene`);
        if (away) assert.equal(f.animations.slice(done).some(({ id }) => QUEST_ANIMATIONS.has(id)), false, `${what}: an animation`);
        if (name !== 'death') assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
        const to = away?.(at);
        if (to) assert.ok(near(f, to), `${what}: at ${where(f)}`);
      });
    }
    assert.ok(depth > 1, `no line of it was left`);
  });

  test(`${talk}: a logout at any line leaves everything as it was`, async () => {
    for (let depth = 0, over = false; !over; depth++) await each(async (t) => {
      const reached = await openTo(t, setup, picks, depth);
      if (!reached) { over = true; return; }
      const { f, line } = reached, was = [carried(f), saved(f)];
      logout(f);
      f.player.isRegistered = () => false;
      h.ticks(f, 8);
      assert.deepEqual([carried(f), saved(f)], was, `at "${line.text}"`);
      delete f.player.isRegistered;
    });
  });
}

/** What a talk, a menu or a scene uses up or works with, gone at any box of it: [talk, item, what of the save it must not change]. */
const USED = [
  ['the granite carved', 'CHISEL'], ['the granite carved', 'GRANITE_5KG_'], ['a block split in two', 'CHISEL'], ['a block split in two', 'SANDSTONE_10KG_'],
  ...['left arm', 'right arm', 'left leg', 'right leg'].map((limb) => [`the statue's ${limb}`, 'CHISEL']),
  ['stone for the base', 'SANDSTONE_10KG_'], ['stone for the body', 'SANDSTONE_10KG_'], ['the head approved, and the fall', 'STONE_HEAD'],
  ['the head tried on the statue first', 'STONE_HEAD'], ['the north door', 'STONE_RIGHT_ARM'], ['the north-west door', 'STONE_LEFT_LEG'],
  ['the south-west door', 'STONE_LEFT_ARM'], ['the south-east door', 'STONE_RIGHT_LEG'], ['a sigil in its door', 'Z_SIGIL'],
  ['the pedestal', 'STONE_HEAD_5'], ['after the quest, a million coins', 'COINS'], ['after the quest, a million coins', 'CAMULET'],
];
for (const [talk, name] of USED) {
  test(`${talk}: without the ${name.toLowerCase().replaceAll('_', ' ').trim()} at any box of it, nothing is made, given or moved on`, async (t) => {
    const [setup, picks] = TALKS[talk];
    let depth = 0;
    for (let over = false; !over; depth++) await each(async (own) => {
      const reached = await openTo(own, setup, picks, depth);
      if (!reached) { over = true; return; }
      const { f, line, left } = reached, id = I[name], pack = f.player.getInventory();
      if (!pack.getAmount(id)) { over = true; return; } // used up by this box
      pack.deleteNumber(id, pack.getAmount(id));
      // Being told about the head (bit 4) is no use of it, and a player without the Camulet is given one again.
      const done = () => [h.stage(f), ...['bits', 'base-kg', 'body-kg', 'camulet-unlimited'].map((key) => Number(f.player.getAttribute(Q + key)) || 0)].map((value, i) => (i === 1 ? value & ~(1 << 4) : value));
      const pay = () => carried(f).filter((item) => name !== 'CAMULET' || item !== `1 of ${id}`);
      const was = pay(), before = done();
      f.animations.length = 0;
      for (let i = 0; i < 20; i++) {
        const menu = h.shown(f);
        if (menu?.who === 'menu' && !menu.text.split('|').includes(left[0])) break; // it is not offered any more
        if (!await goOn(f, left)) break;
      }
      h.ticks(f, 45); // a scene that has begun plays to its end
      const label = `at "${line.text}"`;
      assert.deepEqual([pay(), done()], [was, before], label);
      if (name === 'CHISEL') assert.deepEqual(f.animations, [], label);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${label}: held`);
    });
    assert.ok(depth > 1, 'no box of it was tried');
  });
}

test("a pickaxe takes a limb too, and one who chisels while walking may answer where they stop", async (t) => {
  const f = h.actor(t, { stage: 11, at: [3128, 9326, 0], items: [I.BRONZE_PICKAXE] });
  await useOn(10970, [3129, 9325], 'BRONZE_PICKAXE')(f);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  await h.choose(f, "Remove the statue's left leg");
  assert.equal(f.player.getInventory().getAmount(I.STONE_LEFT_LEG), 1);
  const walker = h.actor(t, { stage: 1, at: SURFACE, items: [I.CHISEL, I.SANDSTONE_10KG_] });
  for (const [dx, dy] of [[-5, 0], [5, 0], [0, 5], [0, -5]]) {
    await send(walker, { type: 'move', worldX: SURFACE[0] + dx, worldY: SURFACE[1] + dy, modifierFlags: 0, run: false });
    h.tick(walker);
    if (!near(walker, SURFACE, 0)) break;
  }
  const asked = where(walker);
  await chisel('SANDSTONE_10KG_')(walker);
  h.ticks(walker, 5);
  assert.notDeepEqual(where(walker), asked, 'they walked on');
  await h.choose(walker, 'Yes.');
  assert.equal(walker.player.getInventory().getAmount(I.SANDSTONE_5KG_), 2);
});
