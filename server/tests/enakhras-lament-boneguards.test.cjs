// Run after `yarn build`: node --test tests/enakhras-lament-boneguards.test.cjs
//
// Enakhra's Lament's spell puzzles and boneguards as rsprox.com 545344dee44043a1aa9cb3153306871d (3971-4278) and
// 7471478c65284343bc2a59e9b52ddf2f (4949-5372) show them. Real packets, the world's own NPC rows, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const BITS = 'quest.enakhras_lament.bits', WALL = 'quest.enakhras_lament.wall-taken';
const BONEGUARD = 3570, BONES = 3571, ICE = 3573, FURNACE = 3574, BIG_BONEGUARD = 3577, AKTHANAKOS = 3578;
const BUSY = 12393, QUEST = 1560, DODGED = 1616, SMOKE = 1578, ICE_ROOM = 1577;
const NORTH_OF_GUARD = [3104, 9314, 2], BY_BIG_ONE = [3103, 9296, 1];

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3104, 9312], [3115, 9320], [3091, 9307], [3104, 9292]], { definitions: true });
  temple.spawnTemple();
});
after(() => h.teardown());

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const sent = (f, id) => f.player.getPacketSender().getVarbit(id);
const held = (f) => f.player.getMovementQueue().blockMovement;
const said = (f) => f.messages.map(({ text }) => String(text)).filter((text) => !text.includes('|') && !/music track/.test(text));
const relog = (f) => {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 10);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
};

/** Everything the scene shows of the NPC and plays for the player, by tick. */
function listen(t, f, npc) {
  const log = { sounds: [], areas: [], npc: [], glows: [] };
  const sender = f.player.getPacketSender();
  const sound = sender.sendSoundEffect.bind(sender), area = sender.sendAreaSound.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { log.sounds.push([f.tick, id]); return sound(id, ...rest); };
  sender.sendAreaSound = (id, x, y, z, loops, delay, ...rest) => { log.areas.push([f.tick, id, delay]); return area(id, x, y, z, loops, delay, ...rest); };
  t.mock.method(npc, 'performAnimation', (animation) => { log.npc.push([f.tick, animation.getId()]); });
  t.mock.method(npc, 'performGraphic', (graphic) => { log.glows.push([f.tick, graphic.getId(), graphic.getDelay()]); });
  return log;
}

/** Casts a spell on one of the temple's NPCs by packet, hitting or splashing. */
async function cast(t, { spell: name, form, stage, at, hits = true, bits = 0 }) {
  const { AccuracyFormulasDpsCalc, CombatSpells, CacheDefinitions, Skill, NPC } = h.core;
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => hits); // the dice only
  const f = h.actor(t, { stage, at, attributes: { [BITS]: bits } });
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevels(Skill.MAGIC, 99, false);
  const spell = CombatSpells.getCombatSpellByName(name), widget = CacheDefinitions.getSpellByName(name);
  for (let i = 0; i < 3; i++) for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  const npc = temple.shownAs(f, form);
  const log = listen(t, f, npc);
  h.ticks(f, 2);
  const throwIt = () => f.connection.dispatch([{ type: 'spell_on_npc', targetIndex: npc.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  f.messages.length = 0;
  await throwIt();
  f.connection.processTurnPackets();
  for (let i = 0; i < 25 && !log.areas.length; i++) h.tick(f); // walks into sight first where it has to
  return { f, npc, log, throwIt, start: f.tick };
}

test('the furnace and the ice give way with the cast, not the impact (545344de 3971-4057, 7471478c 4949 and 5035)', async (t) => {
  const furnace = await cast(t, { spell: 'Wind Bolt', form: FURNACE, stage: 15, at: [3114, 9320, 1] });
  assert.deepEqual(said(furnace.f), ["Wind rushes through the furnace, clearing away what's blocking it.", 'The smoke clears from the room.']);
  assert.equal(sent(furnace.f, SMOKE), 1);
  assert.deepEqual(furnace.log.areas, [[furnace.start, 219, 76]], 'the hit is heard as the bolt lands');
  assert.equal(temple.shownAs(furnace.f, FURNACE), undefined);
  const ice = await cast(t, { spell: 'Fire Bolt', form: ICE, stage: 15, at: [3100, 9308, 1] });
  assert.deepEqual(said(ice.f), ['With a hiss of steam, the ice melts away from the fountain.']);
  assert.equal(sent(ice.f, ICE_ROOM), 1);
  assert.equal(temple.shownAs(ice.f, ICE), undefined);
  const splash = await cast(t, { spell: 'Fire Bolt', form: ICE, stage: 15, at: [3100, 9308, 1], hits: false });
  assert.deepEqual([said(splash.f), sent(splash.f, ICE_ROOM), splash.log.areas.map(([, id]) => id)], [[], 0, [227]]);
});

test('Crumble Undead frees the first boneguard without a talk (545344de 4101-4117, 7471478c 5087-5099)', async (t) => {
  const { f, log, start } = await cast(t, { spell: 'Crumble Undead', form: BONEGUARD, stage: 16, at: NORTH_OF_GUARD });
  assert.equal(log.glows[0][1], 147, 'the spell\'s impact goes out with the cast');
  assert.deepEqual([h.stage(f), sent(f, BUSY)], [16, 0]);
  h.tick(f);
  assert.deepEqual([sent(f, BUSY), log.npc.at(-1), log.glows.at(-1)], [1, [start + 1, 3076], [start + 1, 529, 0]]);
  assert.ok(log.sounds.some(([tick, id]) => tick === start + 1 && id === 319));
  h.ticks(f, 4);
  assert.deepEqual([h.stage(f), h.shown(f)], [16, null]);
  h.tick(f);
  assert.deepEqual([h.stage(f), sent(f, QUEST)], [17, 50]);
  assert.deepEqual(h.shown(f), { who: 'Freed Spirit', npcId: BONEGUARD, text: 'Thank you, kind adventurer... Now I am free from my imprisonment, I no longer need these bones - take them, please, and bury what you can.' });
  assert.deepEqual(said(f), ['The spirit disappears with a soft sigh.']);
  assert.ok(temple.shownAs(f, BONES), 'its bones are left');
  assert.ok(held(f), 'held until the thanks are continued');
  await h.continueLine(f);
  assert.deepEqual([held(f), sent(f, BUSY), h.shown(f)], [false, 0, null]);
});

test('a splash leaves the boneguard, and the spell can be cast again', async (t) => {
  const { f, log, throwIt } = await cast(t, { spell: 'Crumble Undead', form: BONEGUARD, stage: 16, at: NORTH_OF_GUARD, hits: false });
  assert.deepEqual([log.glows[0][1], log.areas.map(([, id]) => id)], [85, [227]]); // 545344de 4096
  h.ticks(f, 8);
  assert.deepEqual([h.stage(f), held(f), log.npc], [16, false, []]);
  h.core.AccuracyFormulasDpsCalc.rollAccuracy.mock.mockImplementation(() => true);
  await throwIt();
  f.connection.processTurnPackets();
  h.ticks(f, 6);
  assert.equal(h.stage(f), 17);
});

test('a player who leaves while it falls can cast again', async (t) => {
  for (const leave of [relog, (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)), (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }]) {
    const { f, throwIt } = await cast(t, { spell: 'Crumble Undead', form: BONEGUARD, stage: 16, at: NORTH_OF_GUARD });
    h.ticks(f, 3);
    leave(f);
    h.ticks(f, 14);
    assert.deepEqual([h.stage(f), held(f), sent(f, BUSY), h.shown(f)], [16, false, 0, null]);
    f.player.moveTo(new h.core.Location(...NORTH_OF_GUARD));
    h.ticks(f, 2);
    await throwIt();
    f.connection.processTurnPackets();
    h.ticks(f, 6);
    assert.equal(h.stage(f), 17);
  }
});

test('the pile of bones is climbed over from the click on, held for six ticks, from beside it too (545344de 4124-4130, 7471478c 5104-5110)', async (t) => {
  // From beside the tile next to them too: that tile first, as any click on an NPC, then across.
  for (const [at, from, to] of [[[3104, 9308, 2], [3104, 9308, 2], [3104, 9306, 2]], [[3104, 9306, 2], [3104, 9306, 2], [3104, 9308, 2]], [[3103, 9308, 2], [3104, 9308, 2], [3104, 9306, 2]]]) {
    const f = h.actor(t, { stage: 17, at });
    const log = listen(t, f, temple.shownAs(f, BONES));
    h.ticks(f, 2);
    await f.connection.dispatch([{ type: 'npc_option', index: temple.shownAs(f, BONES).getIndex(), clickType: 1 }]);
    for (let i = 0; i < 6 && !held(f); i++) h.tick(f);
    const start = f.tick, movement = f.player.getForceMovement();
    assert.ok(movement, 'the forced walk');
    // The client is told the player is over there, and glides them from where they stood.
    const [start0, by] = [movement.getStart(), movement.getEnd()];
    assert.deepEqual([where(f), [start0.getX(), start0.getY()], [start0.getX() + by.getX(), start0.getY() + by.getY()]], [to, from.slice(0, 2), to.slice(0, 2)]);
    assert.deepEqual([movement.getSpeed(), movement.getReverseSpeed()], [20, 174]);
    assert.deepEqual(log.sounds.map(([, id]) => id), [1953]);
    h.ticks(f, 5);
    assert.deepEqual([where(f), sent(f, BUSY), held(f)], [to, 1, true]);
    h.tick(f);
    assert.deepEqual([where(f), sent(f, BUSY), held(f)], [to, 0, false]);
    assert.deepEqual(f.animations.filter(({ tick }) => tick >= start - 1).map(({ id }) => id), [1252]);
  }
});

async function talkToBigOne(t, { stage = 17, praying = true, attributes = {} } = {}) {
  const f = h.actor(t, { stage, at: BY_BIG_ONE, attributes });
  if (praying) f.player.getPrayerActive()[h.core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  const npc = temple.shownAs(f, BIG_BONEGUARD);
  const log = listen(t, f, npc);
  await h.talk(f, npc);
  return { f, log, npc };
}

test('the second boneguard strikes three times at a prayer that holds (545344de 4138-4147, 7471478c 5169-5181)', async (t) => {
  const { f, log } = await talkToBigOne(t);
  const splats = [];
  const show = f.player.showHitsplat.bind(f.player);
  f.player.showHitsplat = (damage, splat, ...rest) => { splats.push([damage, splat.mine]); return show(damage, splat, ...rest); };
  assert.equal(sent(f, 1571), 1);
  assert.equal(log.npc.length, 0);
  for (const [words, blow, quest] of [['If you value your life', 1, 50], ['You should not be here!', 2, 50], ['I am impressed', 3, 60]]) {
    await h.continueLine(f);
    assert.ok(h.shown(f).text.startsWith(words), h.shown(f).text);
    assert.deepEqual([sent(f, DODGED), sent(f, QUEST), splats.length], [blow, quest, blow]);
  }
  assert.deepEqual(splats, Array(3).fill([0, 12]));
  assert.deepEqual(log.npc.map(([, id]) => id), [3075, 3075, 3075]);
  assert.deepEqual(log.sounds.map(([, id]) => id), [315, 315, 315]);
  assert.equal(sent(f, 1604), 3, 'Lazim goes up (4147)');
});

test('without the prayer there is no blow to block and nothing is won', async (t) => {
  const { f } = await talkToBigOne(t, { praying: false });
  await h.continueLine(f);
  assert.ok(f.messages.some(({ text }) => text === "Boneguard: Someone so easy to hit isn't worth my time!"));
  assert.deepEqual([h.stage(f), h.shown(f)], [17, null]);
});

test('agreeing to help, or asking who trapped it, carries on to the wall (545344de 4162-4197, 7471478c 5200-5252)', async (t) => {
  for (const [pick, expected] of [
    ["Of course, I'll help you out.", "Of course, I'll help you out. But first of all, do you have any treasure?"],
    ["Who's trapped you in this form?", "Who's trapped you in this form?"],
  ]) {
    const { f } = await talkToBigOne(t);
    for (let i = 0; i < 10 && h.shown(f)?.who !== 'menu'; i++) await h.continueLine(f);
    await h.choose(f, pick);
    assert.equal(h.shown(f)?.text, expected);
    for (let i = 0; i < 20 && h.shown(f)?.who !== 'menu'; i++) await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "About this wall...|Could you tell me more about Enakhra?|Could you tell me more about yourself?|Okay, I'll start building.");
    assert.equal(sent(f, 1572), 1);
  }
});

const BUILT = { [WALL]: 3, 'quest.enakhras_lament.boneguard-heard': 1 };

test('one who left before it told of Enakhra hears it out first, the wall built or not, and without a blow (83b96692 11812-12006)', async (t) => {
  for (const stage of [18, 19]) {
    const { f, npc, log } = await talkToBigOne(t);
    for (let i = 0; i < 10 && h.shown(f)?.who !== 'menu'; i++) await h.continueLine(f);
    await h.choose(f, "Of course, I'll help you out.");
    for (let i = 0; i < 6 && !h.shown(f).text.startsWith('Certainly, young'); i++) await h.continueLine(f);
    assert.equal(sent(f, 1572) ?? 0, 0, 'not told yet');
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getPrayerActive()[h.core.PrayerHandler.PROTECT_FROM_MELEE] = false;
    h.tick(f);
    if (stage === 19) { f.player.setAttribute(WALL, 3); h.quest().setStage(f.player, 19); }
    log.npc.length = 0;
    await h.talk(f, npc);
    assert.match(h.shown(f)?.text ?? '', /^I am impressed, young/, `stage ${stage}`);
    for (let i = 0; i < 10 && h.shown(f)?.who !== 'menu'; i++) await h.continueLine(f);
    await h.choose(f, "Of course, I'll help you out.");
    for (let i = 0; i < 10 && h.shown(f)?.who !== 'menu'; i++) await h.continueLine(f);
    assert.deepEqual([sent(f, 1572), log.npc.length], [1, 0]);
    await h.choose(f, "Okay, I'll start building.");
    for (let i = 0; i < 3 && h.shown(f); i++) await h.continueLine(f);
    if (stage < 19) continue;
    await h.talk(f, npc);
    assert.equal(h.shown(f)?.text, "The wall's finally built!");
  }
});

test('with the wall built its last words end the talk, and three ticks later Akthanakos stands there (545344de 4265-4278, 7471478c 5357-5372)', async (t) => {
  const { f, log } = await talkToBigOne(t, { stage: 19, attributes: BUILT });
  for (let i = 0; i < 3; i++) await h.continueLine(f);
  const start = f.tick;
  assert.deepEqual([h.shown(f), held(f)], [null, true]);
  assert.deepEqual([log.npc.at(-1)[1], log.glows.at(-1)[1], log.sounds.at(-1)[1]], [3077, 534, 316]);
  while (f.tick < start + 2) h.tick(f);
  assert.ok(temple.shownAs(f, BIG_BONEGUARD));
  h.tick(f);
  assert.deepEqual([temple.shownAs(f, BIG_BONEGUARD), held(f), sent(f, 1606)], [undefined, false, 1]);
  await h.talk(f, temple.shownAs(f, AKTHANAKOS));
  assert.equal(h.shown(f)?.text, 'After thousands of years... finally, I am no longer her slave.');
});

test('a player who leaves while it changes can talk to it again', async (t) => {
  for (const leave of [relog, (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)), (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }]) {
    const { f, npc } = await talkToBigOne(t, { stage: 19, attributes: BUILT });
    for (let i = 0; i < 3; i++) await h.continueLine(f);
    leave(f);
    h.ticks(f, 14);
    assert.deepEqual([held(f), sent(f, 1606)], [false, 0]);
    f.player.moveTo(new h.core.Location(...BY_BIG_ONE));
    h.ticks(f, 2);
    await h.talk(f, npc);
    assert.equal(h.shown(f)?.text, "The wall's finally built!");
  }
});

test('a second player in the room is not touched by the first one\'s fight', async (t) => {
  const watcher = h.actor(t, { stage: 17, at: BY_BIG_ONE });
  const { f } = await talkToBigOne(t);
  for (let i = 0; i < 3; i++) await h.continueLine(f);
  assert.deepEqual([h.stage(f), h.stage(watcher), held(watcher)], [18, 17, false]);
  assert.ok(temple.shownAs(watcher, BIG_BONEGUARD));
});

const WALL_LOC = [11027, [3105, 9291]], RUBBLE = [11040, [3108, 9295]];
const use = (f, [objectId, [x, y]], itemId) => h.dispatch(f, {
  type: 'item_on_object', objectId, x, y, itemId, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId), widgetId: 149 << 16,
});

test('the wall rises as each stone is laid, and Enakhra cries out after the third is trimmed (545344de 4201-4261, 7471478c 5263-5350)', async (t) => {
  const { CHISEL, SANDSTONE_5KG_ } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 18, items: [CHISEL], at: [3105, 9293, 1] });
  const wall = () => [1620, 1602].map((id) => sent(f, id));
  for (let stone = 1; stone <= 3; stone++) {
    await h.dispatch(f, { type: 'object_option', id: RUBBLE[0], x: RUBBLE[1][0], y: RUBBLE[1][1], clickType: 1 });
    for (let i = 0; i < 12 && !f.player.getInventory().getAmount(SANDSTONE_5KG_); i++) h.tick(f);
    assert.deepEqual([sent(f, 8067), sent(f, BUSY)], [stone, 0], 'the rubble');
    await use(f, WALL_LOC, SANDSTONE_5KG_);
    for (let i = 0; i < 12 && !wall()[0]; i++) h.tick(f);
    assert.deepEqual(wall(), [1, stone]);
    await use(f, WALL_LOC, CHISEL);
    for (let i = 0; i < 12 && wall()[0]; i++) h.tick(f);
    assert.deepEqual(wall(), [0, stone]);
  }
  assert.deepEqual([h.stage(f), h.shown(f)], [19, null]);
  h.tick(f);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ['Enakhra', 'No! What have you done?']);
});

test('one who teleports as the last stone is trimmed hears nothing', async (t) => {
  const { CHISEL } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 18, items: [CHISEL], at: [3105, 9292, 1], attributes: { [WALL]: 2, [BITS]: 1 << 17 } });
  await use(f, WALL_LOC, CHISEL);
  for (let i = 0; i < 4 && h.stage(f) < 19; i++) h.tick(f);
  assert.equal(h.stage(f), 19);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
});

test('nor does one who dies as it is trimmed', async (t) => {
  const { CHISEL } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 18, items: [CHISEL], at: [3105, 9292, 1], attributes: { [WALL]: 2, [BITS]: 1 << 17 } });
  await use(f, WALL_LOC, CHISEL);
  for (let i = 0; i < 4 && h.stage(f) < 19; i++) h.tick(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 12);
  assert.ok(!f.said.some(({ who }) => who === 'Enakhra'));
});

test('a boost that runs out by the real decay before the cast frees nobody and costs no rune', async (t) => {
  const { Skill, CombatSpells, CacheDefinitions } = h.core;
  t.mock.method(h.core.AccuracyFormulasDpsCalc, 'rollAccuracy', () => true); // the dice only
  for (const [name, form, stage, at, level] of [['Crumble Undead', BONEGUARD, 16, NORTH_OF_GUARD, 39], ['Wind Bolt', FURNACE, 15, [3114, 9320, 1], 17], ['Fire Bolt', ICE, 15, [3100, 9308, 1], 35]]) {
    for (const expired of [false, true]) {
      const f = h.actor(t, { stage, at }), skills = f.player.getSkillManager();
      skills.setMaxLevels(Skill.MAGIC, level - 1, false).setCurrentLevels(Skill.MAGIC, level, false);
      for (const rune of CombatSpells.getCombatSpellByName(name).itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
      const runes = () => f.player.getInventory().getItems().reduce((total, item) => total + (item?.getId() > 0 ? item.getAmount() : 0), 0);
      const all = runes(), bits = Number(f.player.getAttribute(BITS)) || 0;
      h.ticks(f, 2);
      for (let i = 0; expired && i < 205; i++) { h.tick(f); h.PM.emitPlayerProcess({ player: f.player }); }
      assert.equal(skills.getCurrentLevel(Skill.MAGIC), expired ? level - 1 : level, `${name}: the boost`);
      const widget = CacheDefinitions.getSpellByName(name);
      await f.connection.dispatch([{ type: 'spell_on_npc', targetIndex: temple.shownAs(f, form).getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
      f.connection.processTurnPackets();
      h.ticks(f, 12);
      const done = h.stage(f) !== stage || (Number(f.player.getAttribute(BITS)) || 0) !== bits;
      assert.deepEqual([done, runes() < all], [!expired, !expired], `${name}, ${expired ? 'expired' : 'boosted'}`);
    }
  }
});

test('the spirit\'s five bones are its player\'s, seen by all after 100 ticks and gone after 200 (545344de 4107, 7471478c 5093)', async (t) => {
  const { f } = await cast(t, { spell: 'Crumble Undead', form: BONEGUARD, stage: 16, at: NORTH_OF_GUARD });
  const manager = h.core.ItemOnGroundManager, BIG_BONES = h.core.ItemIdentifiers.BIG_BONES;
  const mine = () => [...h.core.World.getItems()].filter((item) => item.getItem().getId() === BIG_BONES && item.getOwner() === f.player.getUsername() && !item.isPendingRemoval());
  h.ticks(f, 5);
  assert.equal(mine().length, 0, 'not before the spirit speaks');
  h.tick(f);
  assert.deepEqual(mine().map((item) => [item.getItem().getAmount(), item.getPosition().getX(), item.getPosition().getY(), item.getPosition().getZ()]), Array(5).fill([1, 3104, 9307, 2]));
  const timing = mine().map((item) => manager.getTiming(item));
  for (const { createdTick, privateUntilTick, expiresTick } of timing) assert.deepEqual([privateUntilTick - createdTick, expiresTick - createdTick], [100, 200]);
  const [seenAt, goneAt] = [timing[0].privateUntilTick, timing[0].expiresTick], states = new Map();
  for (let i = 0; i < 205; i++) {
    manager.process();
    states.set(h.core.World.getProcessCycle(), mine().map((item) => manager.getTiming(item).privateUntilTick === 0));
    h.core.World.processCycle++;
  }
  assert.deepEqual([states.get(seenAt - 1), states.get(seenAt)], [Array(5).fill(false), Array(5).fill(true)]);
  assert.deepEqual([states.get(goneAt - 1).length, states.get(goneAt).length], [5, 0]);
});
