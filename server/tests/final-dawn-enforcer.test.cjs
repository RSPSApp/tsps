// Run after `yarn build`: node --test tests/final-dawn-enforcer.test.cjs
// The Emissary Enforcer's fight (plugins/quests/finaldawn/Enforcer.TheFinalDawn.js) against rsprox 3128
// (rev 232.1, ticks 649-811) and 1162 (rev 237, ticks 8346-8371), and the Wiki. Real cache, real temple map,
// every plugin loaded, a real Player registered in the World, and World.process() ticks; the transport is stubbed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');

process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const ENFORCER = 14268;
const ATTACK = 12258;
const CHARGE = 12301;
const SMOKE = [3332, 3333, 3334, 3335];
const PRAYER_MESSAGE = 'An enchantment on the room stops your prayers from working.';
const BLOCKED_MESSAGE = 'An enchantment on the room stops you from doing that.';
const BLEED_MESSAGE = '<col=ff3045>You have started bleeding!';
// Capture 3128 tick 649: the player lands here and the Enforcer appears three tiles west.
const PLAYER_TILE = [1715, 9706, 0];
const ENFORCER_TILE = [1712, 9706, 0];

let core, Enforcer, quest;
let nextIndex = 9500;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1712, 9706);
  Enforcer = require('../plugins/quests/finaldawn/Enforcer.TheFinalDawn');
  quest = require('../plugins/quests/QuestRuntime').questNamed('The Final Dawn');
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) core.World.process();
}

/** Every Math.random draw answers `value`: 0.5 takes each pick's second choice and fails the 1-in-2 bleed roll. */
function fixedRandom(t, value) {
  t.mock.method(Math, 'random', () => value);
}

function fixture(t, { at = PLAYER_TILE, stage = null } = {}) {
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex?.(nextIndex);
  player.setUsername(`fdenforcer${nextIndex++}`);
  player.setAttribute('bot-skip-persistence', true);
  for (const skill of core.Skill.values()) player.getSkillManager().setCurrentLevels(skill, 99).setMaxLevel(skill, 99);
  player.setHitpoints(99);
  if (stage != null) quest.setStage(player, stage);
  player.setLocation(new core.Location(...at));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  const now = () => core.World.getProcessCycle();
  const messages = [], hits = [], graphics = [], sounds = [], areaSounds = [];
  t.mock.method(player, 'sendMessage', (text) => messages.push([now(), text]));
  const addTickHit = player.addTickHit.bind(player);
  t.mock.method(player, 'addTickHit', (hit) => {
    hits.push([now(), hit.getDamage(), hit.getSplatType(true)]);
    addTickHit(hit);
  });
  const sender = player.getPacketSender();
  t.mock.method(sender, 'sendGlobalGraphic', (gfx, loc) => {
    graphics.push([now(), gfx.id, gfx.delay ?? 0, loc.getX(), loc.getY()]);
    return sender;
  });
  const sound = sender.sendSound.bind(sender);
  t.mock.method(sender, 'sendSound', (id, volume, delay) => (sounds.push([now(), id, delay]), sound(id, volume, delay)));
  t.mock.method(sender, 'sendAreaSound', (id, x, y, z, loops, delay, radius) => (areaSounds.push([now(), id, x, y, radius]), sender));
  t.after(() => {
    player.getArea()?.leave(player, true);
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    for (const npc of [...core.World.getNpcs()]) if (npc?.getId?.() === ENFORCER && npc.isRegistered()) removeNpc(npc);
    tick();
  });
  return { player, messages, hits, graphics, sounds, areaSounds, now };
}

function removeNpc(npc) {
  core.World.getNpcs().remove(npc);
}

function spawn(f, tile = ENFORCER_TILE) {
  const npc = PM.spawnNpc({ id: ENFORCER, x: tile[0], y: tile[1], z: tile[2], wanderRadius: 0, owner: f.player });
  assert.ok(npc, 'spawned');
  const anims = [], says = [], moves = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => (anims.push([f.now(), animation.getId()]), perform(animation));
  const forceChat = npc.forceChat.bind(npc);
  npc.forceChat = (line) => (says.push([f.now(), line]), forceChat(line));
  const exactMove = npc.exactMove.bind(npc);
  npc.exactMove = (to, options) => (moves.push([f.now(), to.getX(), to.getY(), options]), exactMove(to, options));
  tick(); // joins the world
  return { npc, anims, says, moves };
}

const chebyshevTo = (mobile, at) => Math.max(Math.abs(mobile.getLocation().getX() - at.getX()), Math.abs(mobile.getLocation().getY() - at.getY()));
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const slamsOf = (e) => e.anims.filter(([, id]) => id === ATTACK).map(([at]) => at);

test('he has 180 hitpoints (3128 and 1162 hpbar_hud_basehp), not the infobox\'s 126', (t) => {
  const f = fixture(t);
  const e = spawn(f);
  assert.equal(e.npc.getMaxHitpoints(), 180);
  assert.equal(e.npc.getHitpoints(), 180);
});

test('the opening: his line two ticks in, his first attack two ticks after, as captured', (t) => {
  fixedRandom(t, 0.99);
  const f = fixture(t);
  const e = spawn(f);
  const start = f.now();
  Enforcer.engage(e.npc, f.player);
  tick(2);
  assert.deepEqual(e.says, [[start + 2, "You won't escape from me!"]]);
  assert.deepEqual(slamsOf(e), []);
  tick(3);
  assert.deepEqual(slamsOf(e), [start + 4], '3128: line 651, attack 653');
  assert.ok(Math.max(Math.abs(tileOf(e.npc)[0] - 1715), Math.abs(tileOf(e.npc)[1] - 9706)) <= 1, 'he ran into reach');
});

test('standard attack: seq 12258 + synth 2548, two ticks later the smoke ring, sound 10481 and the hit', (t) => {
  fixedRandom(t, 0.99);
  t.mock.method(core.PendingHit.prototype, 'isAccurate', () => true);
  const f = fixture(t, { at: [1715, 9706, 0] });
  const e = spawn(f, [1714, 9706, 0]);
  e.npc.getCombat().attack(f.player);
  tick(1);
  const [attack] = slamsOf(e);
  assert.ok(attack, 'he attacks');
  assert.deepEqual(f.sounds.filter(([, id]) => id === 2548), [[attack, 2548, 30]]);
  tick(1);
  assert.deepEqual(f.hits.filter(([at]) => at > attack), [], 'nothing on the tick after');
  assert.deepEqual(tileOf(e.npc), [1714, 9706], 'he stands while it lands');
  tick(1);
  const ring = f.graphics.filter(([at]) => at === attack + 2);
  assert.equal(ring.length, 8, 'smoke on the eight tiles round him (3128 655)');
  assert.ok(ring.every(([, id, delay]) => SMOKE.includes(id) && delay === 0));
  assert.deepEqual(new Set(ring.map(([, , , x, y]) => `${x},${y}`)), new Set(
    ['1713,9705', '1713,9706', '1713,9707', '1714,9705', '1714,9707', '1715,9705', '1715,9706', '1715,9707']));
  assert.deepEqual(f.areaSounds, [[attack + 2, 10481, 1714, 9706, 1]]);
  const landed = f.hits.filter(([at]) => at === attack + 2);
  assert.equal(landed.length, 1);
  assert.ok(landed[0][1] >= 0 && landed[0][1] <= 18, 'up to 18 (Wiki)');
  tick(3);
  assert.equal(slamsOf(e)[1], attack + 4, 'every 4 ticks');
});

test('standard attack: a step off the ring before it lands avoids it; the landing tick\'s step does not', (t) => {
  fixedRandom(t, 0.99);
  t.mock.method(core.PendingHit.prototype, 'isAccurate', () => true);
  const f = fixture(t, { at: [1715, 9706, 0] });
  const e = spawn(f, [1714, 9706, 0]);
  e.npc.getCombat().attack(f.player);
  tick(1);
  const [attack] = slamsOf(e);
  tick(1);
  // 3128 657/658: off the ring on the tick after the swing.
  f.player.setLocation(new core.Location(1714, 9708, 0));
  tick(1);
  assert.deepEqual(f.hits.filter(([at]) => at === attack + 2), [], 'missed');

  // 3128 662/664: still in the ring when the landing tick starts, so a step on that tick is too late.
  const next = attack + 4;
  f.player.setLocation(new core.Location(1715, 9707, 0));
  while (f.now() < next + 1) tick();
  assert.equal(slamsOf(e)[1], next);
  const npcAt = e.npc.getLocation().clone();
  f.player.setLocation(new core.Location(npcAt.getX() + 1, npcAt.getY(), 0));
  f.player.getMovementQueue().reset();
  f.player.getMovementQueue().walkStep(1, 0);
  f.player.getMovementQueue().walkStep(1, 0);
  tick(1); // the landing tick: the hit is judged, then the player steps
  assert.ok(chebyshevTo(f.player, npcAt) >= 2, 'the player stepped off on the landing tick');
  assert.equal(f.hits.filter(([at]) => at === next + 2).length, 1, 'hit');
});

/** Standard attacks until the charge's shout, the player held beside him and kept alive. */
function untilShout(f, e) {
  e.npc.getCombat().attack(f.player);
  for (let i = 0; i < 40 && e.says.length === 0; i++) {
    f.player.setHitpoints(99);
    tick();
  }
  f.player.setHitpoints(99);
  assert.equal(e.says.length, 1, 'he charges');
  return e.says[0];
}

test('charge after 4 or 5 standard attacks: shout, trail, seq 12301, the crossing, the hit, the next attack 9 ticks on', (t) => {
  fixedRandom(t, 0.5); // the second choice of each pick (5 attacks, 4 ticks), no bleed, middling rolls
  t.mock.method(core.PendingHit.prototype, 'isAccurate', () => true);
  const f = fixture(t, { at: [1715, 9706, 0] });
  const e = spawn(f, [1714, 9706, 0]);
  const [shout, line] = untilShout(f, e);
  const slams = slamsOf(e);
  assert.equal(slams.length, 5, 'Wiki: every 4 or 5 attacks; 3128 had 5 before the first charge');
  const last = slams.at(-1);
  assert.equal(shout, last + 4, 'captured: 3 or 4 ticks after the last standard attack');
  assert.ok(['Thief!', 'Traitor!'].includes(line));
  const trail = f.graphics.filter(([at, , delay]) => at === shout && delay >= 75);
  assert.ok(trail.length >= 2);
  trail.forEach(([, id, delay], index) => {
    assert.ok(SMOKE.includes(id));
    assert.equal(delay, 75 + 7 * index, 'delays 75 + 7 a tile');
  });
  const [, , , endX, endY] = trail[trail.length - 1];
  tick(1);
  assert.deepEqual(e.anims.filter(([at]) => at === shout + 1), [[shout + 1, CHARGE]]);
  tick(1);
  assert.equal(e.moves.length, 1);
  const [movedAt, toX, toY, options] = e.moves[0];
  assert.deepEqual([movedAt, toX, toY], [shout + 2, endX, endY]);
  assert.deepEqual([options.startCycles, options.endCycles], [15, 45]);
  tick(1);
  const charged = f.hits.filter(([at]) => at === shout + 3);
  assert.equal(charged.length, 1, 'the player stood on the trail');
  assert.ok(charged[0][1] <= 30, 'up to 30 (Wiki)');
  assert.deepEqual(f.messages.filter(([, text]) => text === BLEED_MESSAGE), [], 'no bleed on this roll');
  while (f.now() < shout + 12) tick();
  assert.equal(slamsOf(e).find((at) => at > shout), shout + 9, '3128: the next attack 9 ticks after the shout');
});

test('the first choices: a charge after 4 standard attacks, shouted 3 ticks after the last (1162 8350-8365)', (t) => {
  fixedRandom(t, 0);
  const f = fixture(t, { at: [1715, 9706, 0] });
  const e = spawn(f, [1714, 9706, 0]);
  const [shout] = untilShout(f, e);
  const slams = slamsOf(e);
  assert.equal(slams.length, 4);
  assert.deepEqual(slams.map((at) => at - slams[0]), [0, 4, 8, 12]);
  assert.equal(shout, slams[3] + 3);
});

test('a step sideways off the trail before he crosses avoids the charge (Wiki quick guide; 3128 723-726)', (t) => {
  fixedRandom(t, 0.5);
  t.mock.method(core.PendingHit.prototype, 'isAccurate', () => true);
  const f = fixture(t, { at: [1715, 9706, 0] });
  const e = spawn(f, [1714, 9706, 0]);
  const [shout] = untilShout(f, e);
  const trail = new Set(f.graphics.filter(([at, , delay]) => at === shout && delay >= 75).map(([, , , x, y]) => `${x},${y}`));
  const at = f.player.getLocation();
  const aside = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => [at.getX() + dx, at.getY() + dy])
    .find(([x, y]) => !trail.has(`${x},${y}`) && !(x === e.npc.getLocation().getX() && y === e.npc.getLocation().getY()));
  tick(1);
  // A walk click ends the attack: one still attacking follows him back onto the trail.
  f.player.getCombat().reset();
  f.player.setLocation(new core.Location(aside[0], aside[1], 0));
  tick(3);
  assert.deepEqual(f.hits.filter(([when]) => when === shout + 3), []);
  assert.deepEqual(f.messages.filter(([, text]) => text === BLEED_MESSAGE), []);
});

test('the charge trail runs to two tiles past the player, as captured in 3128, and stops at the room\'s wall', () => {
  const { chargeTrail } = Enforcer._test;
  const L = (x, y) => new core.Location(x, y, 0);
  // 3128 673: from 1712,9707 at the player on 1715,9708, smoke on these seven tiles in this order.
  assert.deepEqual(chargeTrail(L(1712, 9707), L(1715, 9708), null),
    [[1712, 9707], [1713, 9707], [1714, 9707], [1714, 9708], [1715, 9708], [1716, 9708], [1717, 9708]]);
  // 3128 698 and 723: straight lines.
  assert.deepEqual(chargeTrail(L(1713, 9707), L(1714, 9707), null), [[1713, 9707], [1714, 9707], [1715, 9707], [1716, 9707]]);
  assert.deepEqual(chargeTrail(L(1711, 9708), L(1711, 9707), null), [[1711, 9708], [1711, 9707], [1711, 9706], [1711, 9705]]);
  // 3128 773: five tiles south.
  assert.deepEqual(chargeTrail(L(1713, 9709), L(1713, 9706), null).at(-1), [1713, 9704]);
  // 3128 747: at the player on 1717,9709 he ends on 1718,9710, short of the line's end by the north wall.
  assert.deepEqual(chargeTrail(L(1716, 9707), L(1717, 9709), null).at(-1), [1718, 9710]);
});

test('bleed: the shared bleed, "You have started bleeding!" with synth 7081, then 1 (hitsplat 67) 6, 11 and 16 ticks on standing still', (t) => {
  fixedRandom(t, 0.5); // no bleed until the charge's own roll
  t.mock.method(core.PendingHit.prototype, 'isAccurate', () => true);
  const f = fixture(t, { at: [1715, 9706, 0] });
  const e = spawn(f, [1714, 9706, 0]);
  const [shout] = untilShout(f, e);
  tick(2);
  // On the trail's end tile for the hit, and the bleed's roll comes up.
  const [, x, y] = e.moves[0];
  f.player.setLocation(new core.Location(x, y, 0));
  t.mock.method(Math, 'random', () => 0);
  tick(1);
  assert.deepEqual(f.messages.filter(([, text]) => text === BLEED_MESSAGE), [[shout + 3, BLEED_MESSAGE]]);
  assert.deepEqual(f.sounds.filter(([, id]) => id === 7081), [[shout + 3, 7081, 0]]);
  // Keep him off the player so only the bleed hits, and the player standing still.
  e.npc.getMovementQueue().setBlockMovement(true);
  f.player.setLocation(new core.Location(1711, 9704, 0));
  f.player.getMovementQueue().reset();
  f.player.getMovementQueue().setBlockMovement(true);
  while (f.now() < shout + 3 + 18) tick();
  const bleed = f.hits.filter(([, , splat]) => splat === 67);
  // 3128 701: hits at 707, 712 and 717 (703 follows a run step, which this player does not take).
  assert.deepEqual(bleed, [6, 11, 16].map((offset) => [shout + 3 + offset, 1, 67]));
});

test('the room: prayers, gear and teleports are refused while he fights the player, with the captured lines', (t) => {
  fixedRandom(t, 0.99);
  const f = fixture(t);
  const e = spawn(f);
  const { PrayerHandler } = core;
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE), true, 'no fight, no rule');

  Enforcer.engage(e.npc, f.player);
  assert.equal(PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE), false, 'put out as the fight starts');
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE), false);
  assert.ok(f.messages.some(([, text]) => text === PRAYER_MESSAGE), '3128 656');

  f.player.getInventory().adds(1115, 1); // iron platebody
  const slot = f.player.getInventory().getSlotForItemId(1115);
  EquipPacketListener.equip(f.player, 1115, slot, core.Inventory.INTERFACE_ID);

  assert.equal(f.player.getEquipment().getAmount(1115), 0, 'still in the pack');
  assert.equal(f.messages.at(-1)[1], BLOCKED_MESSAGE, '3128 758');
  const said = f.messages.length;
  assert.equal(PM.emitCanEquip(f.player, core.Equipment.AMMUNITION_SLOT, new core.Item(884, 1), true), false);
  assert.equal(f.messages.length, said, "no message for an item the player didn't put on (an Ava's device's find)");
  assert.equal(PM.emitCanTeleport(f.player, 20), false, 'Wiki: no teleporting');

  // When he is gone the rules go with him.
  removeNpc(e.npc);
  tick(2);
  assert.equal(Enforcer.inFight(f.player), false);
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE), true);
});

test('stomp (Wiki): chased too long, he shouts "Face me!" or "You can\'t escape me!" and hits for a little', (t) => {
  fixedRandom(t, 0.99);
  const f = fixture(t);
  const e = spawn(f);
  Enforcer.engage(e.npc, f.player);
  // Kited: always four tiles from him, across the chamber.
  const kite = () => {
    const x = e.npc.getLocation().getX() >= 1714 ? 1710 : 1718;
    f.player.setLocation(new core.Location(x, e.npc.getLocation().getY(), 0));
  };
  let stomped = null;
  for (let i = 0; i < 30 && !stomped; i++) {
    kite();
    tick();
    stomped = e.says.find(([, line]) => line === 'Face me!' || line === "You can't escape me!");
  }
  assert.ok(stomped, 'he stomps');
  assert.deepEqual(f.hits, [], 'never in reach of a standard attack');
  tick(2);
  const hit = f.hits.find(([at]) => at === stomped[0] + 2);
  assert.ok(hit && hit[1] >= 1 && hit[1] <= 5, 'a small amount');
});

function findEnforcer() {
  return [...core.World.getNpcs()].find((n) => n?.getId?.() === ENFORCER && n.isRegistered());
}

test('quest: the chest\'s cutscene, the fight after "Death." on the captured tiles, and his kill advances the quest', (t) => {
  fixedRandom(t, 0.99);
  const f = fixture(t, { at: [1723, 9708, 0], stage: 7 });
  f.player.setAttribute('the-final-dawn:chest-lockpick-solved', true);
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const chest = MapObjects.get(56537, new core.Location(1723, 9709, 0), null);
  assert.ok(chest, 'the chest on the map');
  const click = {
    player: f.player, object: chest, definition: ObjectDefinition.forPlayer(56537, f.player), objectId: 56537, clickType: 1,
    location: { x: 1723, y: 9709, z: 0 }, sourceLocation: { x: 1723, y: 9708, z: 0 }, handled: false,
  };
  PM.emitObjectInteraction(click);
  assert.equal(click.handled, true);
  // Through his lines; he only appears after "Death." (3128 647-649).
  let sawStageBeforeSpawn = false;
  for (let i = 0; i < 20 && !findEnforcer(); i++) {
    if (quest.getStage(f.player) === 8) sawStageBeforeSpawn = true;
    f.player.getDialogueManager().advance();
    tick();
  }
  assert.equal(sawStageBeforeSpawn, true, 'stage 8 comes with the cutscene, the fight after it');
  const npc = findEnforcer();
  assert.ok(npc, 'he is there');
  assert.deepEqual(tileOf(npc), [1712, 9706], '3128 649');
  assert.deepEqual(tileOf(f.player), [1715, 9706], '3128 649');
  assert.equal(Enforcer.inFight(f.player), true);

  // His death (the quest's own handler) gives the scroll and stage 9.
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  for (let i = 0; i < 10 && quest.getStage(f.player) !== 9; i++) tick();
  assert.equal(quest.getStage(f.player), 9);
  assert.equal(Enforcer.inFight(f.player), false, 'the room\'s rules end with him');
});

test('quest: a fight left before he fell starts again when the chest is searched, through its own transcript', (t) => {
  fixedRandom(t, 0.99);
  // Stage 8 with no Enforcer: the dialogue was closed before "Death.", or the player died or logged out.
  const f = fixture(t, { at: [1723, 9708, 0], stage: 8 });
  f.player.setAttribute('the-final-dawn:chest-lockpick-solved', true);
  assert.equal(findEnforcer(), undefined, 'no Enforcer to begin with');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const chest = MapObjects.get(56537, new core.Location(1723, 9709, 0), null);
  const click = {
    player: f.player, object: chest, definition: ObjectDefinition.forPlayer(56537, f.player), objectId: 56537, clickType: 1,
    location: { x: 1723, y: 9709, z: 0 }, sourceLocation: { x: 1723, y: 9708, z: 0 }, handled: false,
  };
  PM.emitObjectInteraction(click);
  assert.equal(click.handled, true);
  // Not the "again" line ("You already have the scroll from this chest."): the search scene plays, and
  // he appears only at its "Death." step, as on the first search.
  assert.equal(findEnforcer(), undefined, 'he waits for the transcript');
  for (let i = 0; i < 20 && !findEnforcer(); i++) {
    f.player.getDialogueManager().advance();
    tick();
  }
  const npc = findEnforcer();
  assert.ok(npc, 'the fight starts again');
  assert.deepEqual(tileOf(npc), [1712, 9706], '3128 649');
  assert.deepEqual(tileOf(f.player), [1715, 9706], '3128 649');
  assert.equal(quest.getStage(f.player), 8);
});
