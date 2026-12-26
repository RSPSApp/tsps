// Run after `yarn build`: node --test tests/enakhras-lament-scenes.test.cjs
//
// Enakhra's Lament's fall, pedestal scene and last scene as public recordings on normal worlds play them
// (docs/quests/enakhras-lament/README.md lists them). Real packets, every plugin, the real transcripts.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const BITS = 'quest.enakhras_lament.bits', CHOICE = 'quest.enakhras_lament.head-choice', MADE = 'quest.enakhras_lament.head-made';
const STATUE = [3191, 2925, 0], ARRIVAL = [3128, 9326, 0], PEDESTAL = [3104, 9312], AT_PEDESTAL = [3103, 9312, 1];
const BY_AKTHANAKOS = [3105, 9296, 1];
const LAZIM_AT_STATUE = 6150, BUSY = 12393, STATUE_VARBIT = 1593, WALL_VARBIT = 1602;
const PROMISED = { [CHOICE]: 1, [MADE]: 1 };
const HEAD_PLACED = 1 << 12, FREED = 1 << 29;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3191, 2925], [3128, 9326], [3104, 9312], [3104, 9292]], { definitions: true });
  temple.spawnTemple();
});
after(() => h.teardown());

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
/** The line in the open chatbox, held or not. */
function said(f) {
  if (![217, 231].includes(f.player.getPacketSender().getChatboxGroupId())) return null;
  const line = f.messages.findLast(({ text }) => String(text).includes('|'));
  return line ? line.text.slice(line.text.indexOf('|') + 1) : null;
}
const held = (f) => f.player.getMovementQueue().blockMovement;
const sent = (f, id) => f.player.getPacketSender().getVarbit(id);
/** The statue's Lazim. */
const lazim = () => [...h.core.World.getNpcs()].find((npc) => npc.getId() === LAZIM_AT_STATUE);

/** Every head animation, sound and animation of player and Lazim by tick. */
function listen(t, f) {
  const log = { heads: [], sounds: [], lazim: [] };
  const sender = f.player.getPacketSender();
  const head = sender.sendInterfaceAnimation.bind(sender), sound = sender.sendSoundEffect.bind(sender);
  sender.sendInterfaceAnimation = (uid, id) => { log.heads.push([f.tick, id]); return head(uid, id); };
  sender.sendSoundEffect = (id, loops, ...rest) => { log.sounds.push([f.tick, id, loops]); return sound(id, loops, ...rest); };
  const npc = lazim();
  if (npc) t.mock.method(npc, 'performAnimation', (animation) => { log.lazim.push([f.tick, animation.getId()]); });
  return log;
}

/** The talk about the head up to its last line's continue: the scene's own clock starts there. */
async function startFall(t, attributes = PROMISED, items = [h.core.ItemIdentifiers.STONE_HEAD]) {
  const f = h.actor(t, { stage: 9, items, at: STATUE, attributes });
  const log = listen(t, f);
  await h.talk(f, lazim());
  for (let i = 0; i < 12 && !held(f); i++) await h.continueLine(f);
  assert.ok(held(f), 'the scene holds the player');
  const start = f.tick;
  return { f, log, start, until: (tick) => { while (f.tick < start + tick) h.tick(f); } };
}

test('Lazim fits the approved head himself and the player falls (545344de 3424-3447, 7471478c 4206-4229)', async (t) => {
  const { f, log, start, until } = await startFall(t);
  const holes = [];
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.STONE_HEAD), 0, 'the head is on the statue');
  for (const [tick, hole, line] of [
    [0, 12, null], [2, 20, null], [4, 28, "What's going on?"], [7, 28, null], [11, 28, 'Ow!'], [13, 28, 'Ouch!'],
    [15, 28, 'Argh, my duodenum!'], [17, 28, null],
  ]) {
    until(tick);
    holes.push([tick, sent(f, STATUE_VARBIT), said(f)]);
    assert.deepEqual(holes.at(-1), [tick, hole, line]);
    assert.deepEqual([where(f), h.stage(f), sent(f, BUSY)], [STATUE, 9, 1]);
  }
  until(18);
  assert.deepEqual([where(f), h.stage(f)], [ARRIVAL, 10]);
  until(19);
  assert.equal(h.shown(f)?.text, 'Ow... Lazim has some explaining to do!');
  const since = (list) => list.filter(([tick]) => tick >= start).map(([tick, ...rest]) => [tick - start, ...rest]);
  assert.deepEqual(since(log.lazim), [[0, 810], [7, 810]], 'Lazim fits the head, then pushes');
  assert.deepEqual(since(f.animations.map(({ tick, id }) => [tick, id])), [[8, 3094], [19, 3103]]);
  assert.deepEqual(since(log.sounds).map(([tick, id]) => [tick, id]), [[0, 1550], [8, 1387], [11, 518], [13, 520], [15, 522]]);
  assert.deepEqual(since(log.heads), [[4, 575], [11, 571], [13, 571], [15, 571], [19, 600]]);
  assert.ok(held(f), 'held until the last line is continued');
  await h.continueLine(f);
  assert.deepEqual([held(f), sent(f, BUSY), h.shown(f)], [false, 0, null]);
  await h.dispatch(f, { type: 'move', worldX: ARRIVAL[0], worldY: ARRIVAL[1] + 1, modifierFlags: 0, run: false });
  h.ticks(f, 2);
  assert.notDeepEqual(where(f), ARRIVAL, 'and can walk');
});

test('a head other than the promised one is not fitted', async (t) => {
  const f = h.actor(t, { stage: 9, items: [h.core.ItemIdentifiers.STONE_HEAD_2], at: STATUE, attributes: { [CHOICE]: 1, [MADE]: 2 } });
  listen(t, f);
  await h.talk(f, lazim());
  for (let i = 0; i < 12 && h.shown(f) && h.shown(f).who !== 'menu'; i++) await h.continueLine(f);
  h.ticks(f, 25);
  assert.deepEqual([held(f), h.stage(f), where(f)], [false, 9, STATUE]);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.STONE_HEAD_2), 1);
});

test('a logout on the way down wakes the player in the temple at their next login', async (t) => {
  for (const tick of [1, 8, 16]) {
    const { f, until } = await startFall(t);
    until(tick);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 25);
    assert.deepEqual([h.stage(f), where(f)], [9, STATUE], 'nothing of the scene runs on');
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([h.stage(f), where(f)], [10, ARRIVAL], `logout at tick ${tick}`);
  }
});

test('an old save whose head is on the statue but whose player never fell has the temple open, and stays put', (t) => {
  const f = h.actor(t, { stage: 9, at: STATUE, attributes: { ...PROMISED, [BITS]: HEAD_PLACED } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([h.stage(f), where(f), f.player.getPacketSender().getVarbit(1599)], [10, STATUE, 1], 'its east entrance');
});

test('a player moved or killed on the way down stays there, free, with the temple open to them', async (t) => {
  const moved = await startFall(t);
  moved.until(5);
  moved.f.player.moveTo(new h.core.Location(3222, 3218, 0));
  moved.until(25);
  assert.deepEqual([h.stage(moved.f), where(moved.f), held(moved.f), h.shown(moved.f)], [10, [3222, 3218, 0], false, null]);
  const dead = await startFall(t);
  dead.until(5);
  dead.f.player.setHitpoints(0);
  dead.f.player.appendDeath();
  h.ticks(dead.f, 25);
  assert.deepEqual([h.stage(dead.f), held(dead.f), h.shown(dead.f), dead.f.player.getHitpoints() > 0], [10, false, null, true]);
  assert.notDeepEqual(where(dead.f), ARRIVAL, 'the fall does not take them back from their respawn');
});

test('Escape and a world click do not close the fall', async (t) => {
  const { f, until } = await startFall(t);
  until(5);
  await f.connection.dispatch([{ type: 'move', worldX: 3195, worldY: 2920, modifierFlags: 0, run: false }]);
  until(18);
  assert.deepEqual(where(f), ARRIVAL);
});

async function fitCamelHead(t) {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 14, items: [I.STONE_HEAD_5], at: AT_PEDESTAL });
  const log = listen(t, f);
  await h.dispatch(f, { type: 'item_on_object', objectId: 10987, x: PEDESTAL[0], y: PEDESTAL[1], itemId: I.STONE_HEAD_5, slot: 0, widgetId: 149 << 16 });
  for (let i = 0; i < 6 && !held(f); i++) await h.continueLine(f);
  assert.ok(held(f), 'the scene holds the player');
  const start = f.tick, lines = [];
  h.core.NpcDialogue.sendDialogueChatLine = listenLines(t, f, lines);
  return { f, log, start, lines, until: (tick) => { while (f.tick < start + tick) h.tick(f); } };
}

function listenLines(t, f, lines) {
  const chat = h.core.NpcDialogue.sendDialogueChatLine;
  t.after(() => { h.core.NpcDialogue.sendDialogueChatLine = chat; });
  return function (player, speaker, text) {
    if (player === f.player) lines.push([f.tick, `${speaker}: ${text}`]);
    return chat.call(h.core.NpcDialogue, player, speaker, text);
  };
}

/** The scene's cast on the temple's own tiles. */
const cast = (f, plane) => {
  const area = f.player.getArea();
  return [...h.core.World.getNpcs()].filter((npc) => npc.getOwner?.() === f.player && npc.getArea?.() === area).map((npc) => {
    const at = npc.getLocation();
    return [npc.getId(), at.getX() - area.getBaseX() + plane[0], at.getY() - area.getBaseY() + plane[1]];
  }).sort();
};

test('the pedestal scene plays before the head is kept (545344de 3920-3949, 7471478c 4836-4866)', async (t) => {
  const { f, log, start, lines, until } = await fitCamelHead(t);
  const camel = () => f.player.getInventory().getAmount(h.core.ItemIdentifiers.STONE_HEAD_5);
  until(5);
  assert.deepEqual(cast(f, [386 * 8, 1163 * 8]), [[3581, 3105, 9312], [3582, 3104, 9311]]);
  assert.equal(f.player.getNpcTransformationId(), 716, 'the player is not seen in it');
  until(28);
  assert.deepEqual([camel(), h.stage(f)], [1, 14], 'not before the last tick');
  until(29);
  assert.deepEqual([camel(), h.stage(f), where(f), f.player.getArea(), held(f)], [0, 15, AT_PEDESTAL, null, false]);
  assert.equal(f.player.getNpcTransformationId(), -1);
  assert.deepEqual(lines.map(([tick, line]) => [tick - start, line]), [
    [6, "Enakhra: But it's still a nice temple, isn't it?"], [11, 'Akthanakos: Wait... What is this?'],
    [18, "Enakhra: Ha ha ha. You believed me, didn't you?"], [22, 'Enakhra: I would never desert my lord!'],
  ]);
  assert.deepEqual(log.heads.filter(([tick]) => tick >= start).map(([, id]) => id), [588, 596, 13963, 614]);
  assert.deepEqual(log.sounds.filter(([tick]) => tick >= start).map(([tick, ...sound]) => [tick - start, ...sound]), [[3, 1557, 17]]);
});

test('a pedestal scene that is not seen to its end leaves the head with the player', async (t) => {
  for (const leave of [(f) => f.player.onLogout(), (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))]) {
    const { f, until } = await fitCamelHead(t);
    until(12);
    leave(f);
    h.ticks(f, 30);
    assert.deepEqual([f.player.getInventory().getAmount(h.core.ItemIdentifiers.STONE_HEAD_5), h.stage(f)], [1, 14]);
  }
});

const akthanakos = (f, id = 3578) => temple.shownAs(f, id);
const LAST = { [BITS]: FREED, 'quest.enakhras_lament.wall-taken': 3 };

async function startEnding(t, items = []) {
  const f = h.actor(t, { stage: 19, items, at: BY_AKTHANAKOS, attributes: LAST });
  const log = listen(t, f);
  await h.talk(f, akthanakos(f));
  for (let i = 0; i < 12 && !held(f); i++) await h.continueLine(f);
  assert.ok(held(f), 'the scene holds the player');
  const start = f.tick, lines = [];
  h.core.NpcDialogue.sendDialogueChatLine = listenLines(t, f, lines);
  return { f, log, start, lines, until: (tick) => { while (f.tick < start + tick) h.tick(f); } };
}

test('the last scene brings the wall down and the quest completes two ticks after it (545344de 4304-4366)', async (t) => {
  const { f, log, start, lines, until } = await startEnding(t);
  assert.deepEqual([f.player.getInventory().getAmount(h.core.ItemIdentifiers.CAMULET), sent(f, 1560), sent(f, 1574)], [1, 65, 4], 'the Camulet comes before the scene, with four charges');
  const animated = [];
  t.mock.method(f.player.getPacketSender(), 'sendObjectAnimation', (loc, animation) => { animated.push([f.tick - start, loc.getId(), animation.getId()]); });
  until(8);
  assert.deepEqual(animated, [[7, 11027, 3098], [7, 11026, 3098]]);
  until(12);
  assert.equal(sent(f, WALL_VARBIT), 5);
  assert.deepEqual(cast(f, [387 * 8, 1160 * 8]), [[12395, 3104, 9294], [12397, 3105, 9297]]);
  until(39);
  assert.deepEqual(cast(f, [387 * 8, 1160 * 8]).map(([id]) => id), [12398, 3576], 'both have changed form');
  until(58);
  assert.deepEqual(cast(f, [387 * 8, 1160 * 8]), [], 'both have left');
  until(60);
  assert.deepEqual([where(f), h.stage(f)], [BY_AKTHANAKOS, 19]);
  f.calls.length = 0;
  until(62);
  assert.equal(h.stage(f), 20);
  assert.deepEqual(lines.map(([tick, line]) => [tick - start, line]), [
    [13, "Enakhra: After so many years, why didn't you just give up?"],
    [17, 'Enakhra: Now my lord will punish you for destroying his weapon.'],
    [24, "Akthanakos: Ha ha... in that case, I'm sure lord Zaros will be happy to intervene."],
    [40, "Enakhra: I'll be waiting for you in the north, Akthanakos."],
    [51, "Akthanakos: It'll be a pleasure to fight you once more..."],
  ]);
  assert.deepEqual(log.heads.filter(([tick]) => tick >= start).map(([, id]) => id), [554, 614, 568, 614, 567]);
  assert.deepEqual(log.sounds.filter(([tick]) => tick >= start && tick < start + 61).map(([tick, id]) => [tick - start, id]),
    [[7, 1563], [7, 1563], [11, 197], [30, 6767], [35, 6767], [47, 6833], [55, 6833]]);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.CAMULET), 1);
  assert.deepEqual([1602, 1605, 1606].map((id) => sent(f, id)), [5, 2, 3], 'what the scene showed stays');
});

test('leaving the last scene early leaves the quest open, and Akthanakos plays it again', async (t) => {
  const { f, until } = await startEnding(t);
  until(33);
  f.player.moveTo(new h.core.Location(...BY_AKTHANAKOS));
  h.ticks(f, 40);
  assert.deepEqual([h.stage(f), held(f), sent(f, WALL_VARBIT) === 5, sent(f, 1606)], [19, false, false, 1]);
  await h.talk(f, akthanakos(f));
  for (let i = 0; i < 12 && !held(f); i++) await h.continueLine(f);
  h.ticks(f, 63);
  assert.equal(h.stage(f), 20);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.CAMULET), 1, 'one Camulet, however often it plays');
});

test('after a relog with the wall built, the one the player still has to talk to is there', (t) => {
  for (const [bits, id] of [[0, 3577], [FREED, 3578]]) {
    const f = h.actor(t, { stage: 19, at: BY_AKTHANAKOS, attributes: { ...LAST, [BITS]: bits } });
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.ok(akthanakos(f, id), `NPC ${id}`);
  }
});

test('the completion scroll lists the recorded rewards and shows the Camulet, with its jingle (545344de 4366, 7471478c 5465)', (t) => {
  const f = h.actor(t, { stage: 19, at: BY_AKTHANAKOS, attributes: LAST });
  const placed = [];
  const sender = f.player.getPacketSender(), move = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { placed.push(args); return move(...args); };
  const jingles = t.mock.method(sender, 'sendJingle').mock;
  h.quest().complete(f.player);
  const text = f.calls.filter(({ name }) => name === 'sendString').map(({ args }) => String(args[0])).filter(Boolean);
  for (const line of ['2 Quest Points', '7,000 Crafting XP', '7,000 Magic XP', '7,000 Mining XP', '7,000 Firemaking XP', 'A Camulet']) {
    assert.ok(text.includes(line), line);
  }
  assert.equal(text.some((line) => /camel mask/i.test(line)), false);
  assert.ok(f.calls.some(({ name, args }) => name === 'sendItemOnInterfaces' && args[1] === 6707 && args[2] === 400), 'the Camulet at zoom 400');
  assert.deepEqual(placed, [[(153 << 16) | 5, 77, 128]]);
  assert.deepEqual(jingles.calls.map(({ arguments: [id] }) => id), [152]);
});
