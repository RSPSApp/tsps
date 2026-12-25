// Crab Quest's dream and ceremony instances, against RSProx capture 20261103T014803-ee79c12
// (revision 241): the bottle's black-out, what the dream holds, the floatsam, the band and the
// ceremony timeline.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { setup } = require('./crab-quest-harness.cjs');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../dist/game/definition/ObjectDefinition').ObjectDefinition.init();
});

const MAIN_CRAB = 16471;
const FIRST_BLACKOUT = 'Cc5OQV';
const REALITY_BLACKOUT = '51SJsJ';

/** Starts the quest and blacks out into the dream; returns the instance offset from source tiles. */
function dream(h, stage = 5) {
  const quest = h.loadQuest();
  quest.setStage(h.player, stage);
  h.emit('npc-dialogue:action', { npcId: MAIN_CRAB, stepId: FIRST_BLACKOUT, kind: 'message' });
  h.tick(20);
  const crab = h.spawned.find((npc) => npc.definition.id === 16469 || npc.definition.id === 16470);
  const source = [3056, 2637];
  return { quest, dx: crab.definition.x - source[0], dy: crab.definition.y - source[1] };
}

const sourceOf = ({ dx, dy }, x, y) => [x - dx, y - dy];

test('the first sip blacks out into a private copy of Dognose Island on the captured ticks', () => {
  const h = setup();
  const quest = h.loadQuest();
  quest.setStage(h.player, 5);
  const event = { npcId: MAIN_CRAB, stepId: FIRST_BLACKOUT, kind: 'message' };
  h.emit('npc-dialogue:action', event);
  assert.equal(event.end, true, 'the transcript stops at the black-out');
  assert.equal(h.area, null, 'still on the real beach');
  h.tick(2);
  assert.deepEqual(h.typed.at(-1), [h.core.ChatType.SPAM, '...and immediately black out.'], 'black-out message two ticks after the sip');
  h.tick(2);
  assert.equal(h.area?.getName?.(), 'Crab Quest dream');
  assert.equal(h.varValues.get(15868), 1, 'crab_put_back_in_instance');
  assert.equal(h.varValues.get(15888), 0, 'crab_net: no net of their own');
  h.tick(10);
  assert.deepEqual(h.player.graphics, [245], 'the dizzy spotanim as the screen fades in');
  assert.ok(h.player.animations.includes(7330), 'the player gets up');
  assert.ok(h.currentDialogue, 'the rest of the conversation plays');
});

test('issue 6670: getting up ends with the animation reset live sends, so the player can walk', () => {
  // human_death_reverse 7330 holds its last frame for 669 ticks and blocks client movement; live
  // sends sequence -1 the tick after it (capture ticks 5962-5963).
  const h = setup();
  h.loadQuest().setStage(h.player, 5);
  h.emit('npc-dialogue:action', { npcId: MAIN_CRAB, stepId: FIRST_BLACKOUT, kind: 'message' });
  h.tick(13);
  assert.deepEqual(h.player.animations, [836, 7330], 'getting up');
  h.tick(1);
  assert.deepEqual(h.player.animations, [836, 7330, 65535], 'reset with the first line');
  assert.ok(h.currentDialogue, 'the first line plays on that tick');
});

test('issue 6670: a shy crab comes out for a Sit inside the dream (instance tiles)', () => {
  const h = setup();
  const offset = dream(h, 47);
  const at = (x, y) => [x + offset.dx, y + offset.dy];
  assert.notDeepEqual(at(3047, 2655), [3047, 2655], 'the dream is an instance, away from the source tiles');
  const [treeX, treeY] = at(3046, 2656);
  const [sitX, sitY] = at(3047, 2655);
  h.setLocation(sitX, sitY);
  h.investigate(62475, treeX, treeY);
  assert.ok((h.attrs.get('quest.crab_quest.scared') & (1 << 9)) !== 0, 'too scared');
  h.sit(sitX, sitY);
  assert.equal(h.messages.at(-1), 'And now, you wait...');
  h.tick(3);
  assert.equal(h.attrs.get('quest.crab_quest.met') & (1 << 9), 0, 'still hiding after 3 ticks');
  h.tick(9);
  assert.ok((h.attrs.get('quest.crab_quest.met') & (1 << 9)) !== 0, 'the crab is out 12 ticks after the Sit at the latest (capture 6369-6381)');
  assert.ok(h.currentDialogue, 'A crab appears!');
});

test('the dream holds the crab, the floatsam, the quest locs and the shells where live puts them', () => {
  const h = setup();
  const offset = dream(h);
  const spawned = h.spawned.map((npc) => [npc.definition.id, ...sourceOf(offset, npc.definition.x, npc.definition.y)]);
  assert.deepEqual(spawned[0], [16469, 3056, 2637]);
  assert.equal(spawned[1][0], 16820);
  assert.ok(['3048,2632', '3051,2632', '3053,2632', '3057,2633'].includes(spawned[1].slice(1).join()), 'one of the flotsam\'s four places');
  assert.equal(spawned.length, 2);
  const placed = h.placed.map(({ id, x, y }) => [id, ...sourceOf(offset, x, y)]);
  for (const loc of [[62438 + 4, 3057, 2637], [62459, 3056, 2637], [62466, 3054, 2637], [62474, 3043, 2640], [13723, 3059, 2639]]) {
    assert.ok(placed.some((entry) => entry.join() === loc.join()), `loc ${loc}`);
  }
  assert.ok(!placed.some(([id]) => id === 62438), 'the bottle is the cache map\'s own loc, not a second copy');
  const items = h.core.World.getItems().filter((item) => item.getPrivateArea() === h.area)
    .map((item) => [item.getItem().getId(), ...sourceOf(offset, item.getPosition().getX(), item.getPosition().getY())]);
  for (const shell of [[34575, 3059, 2648], [34576, 3044, 2652], [34577, 3051, 2634], [34581, 3040, 2636],
    [34582, 3048, 2645], [34583, 3055, 2654], [305, 3061, 2646]]) {
    assert.ok(items.some((entry) => entry.join() === shell.join()), `item ${shell}`);
  }
});

test('drinking again inside wakes the player on the real beach with progress kept', () => {
  const h = setup();
  const { quest } = dream(h, 25);
  h.emit('npc-dialogue:action', { npcId: MAIN_CRAB, stepId: REALITY_BLACKOUT, kind: 'message' });
  h.tick(6);
  assert.equal(h.area, null);
  assert.equal(h.varValues.get(15868), 0);
  const at = h.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3041, 2638], 'where they drank');
  assert.equal(quest.getStage(h.player), 25);
});

test('the dream is the headache: no boat and no teleport', () => {
  const h = setup();
  dream(h);
  const board = { player: h.player, allow: true };
  h.emit('sailing:can-board', board);
  assert.equal(board.allow, false);
  assert.match(h.showing().text, /difficult to find your boat/);
  const teleport = { player: h.player, allow: true };
  h.emit('teleport:can-start', teleport);
  assert.equal(teleport.allow, false);
});

test('a session cut off inside the dream logs back in on the real beach', () => {
  const h = setup();
  dream(h);
  assert.equal(h.attrs.get('crab-quest:in-instance'), true);
  h.player.moveTo(new h.core.Location(9000, 1700, 0));
  for (const fn of h.hooks.login) fn({ player: h.player });
  const at = h.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3056, 2639]);
  assert.equal(h.attrs.get('crab-quest:in-instance'), false);
});

test('the ceremony timeline keeps the captures\' waits and their ticks between them', () => {
  const timeline = require('../plugins/quests/crab/data/ceremony-timeline.json');
  assert.deepEqual(timeline.source.ticks, [6678, 7045]);
  assert.equal(timeline.segments.length, 7, 'six waits');
  timeline.segments.forEach((segment, index) => {
    assert.ok(segment.every((event, at) => at === 0 || segment[at - 1].tick <= event.tick), `segment ${index} in order`);
    assert.equal(segment.filter((event) => event.wait).length, index < 6 ? 1 : 0, `segment ${index} ends on its wait`);
  });
  const events = timeline.segments.flat();
  assert.deepEqual(events.filter((event) => event.skybox !== undefined).map((event) => event.skybox), [61359, 61907, -1]);
  assert.ok(events.some((event) => event.mesbox?.startsWith('You carry the various instruments onto the heights')));
  assert.ok(events.some((event) => event.mesbox?.startsWith('As the day draws to an end')));
  assert.ok(events.some((event) => event.actorSay?.text === 'And a 1, 2, 3, 10!'));
});

test('the shy crab comes out of her palm, blushes and scutters to 3055,2650 only through the capture', () => {
  const valueOf = (h, id) => [...h.varbits].reverse().find((entry) => entry.id === id)?.value;
  const h = setup();
  const offset = dream(h, 47);
  h.investigate(62472, 3044 + offset.dx, 2653 + offset.dy); // crab_palm_update03
  assert.ok(h.currentDialogue, 'A crab comes out shyly. (a message box since #6819)');
  const found = h.spawned.filter((npc) => npc.getId() === 16484).at(-1);
  assert.deepEqual(sourceOf(offset, found.definition.x, found.definition.y), [3045, 2653], 'captured shy spawn tile');
  assert.equal(valueOf(h, 15865), 0, 'finding her does not publish shy progress');
  h.emit('npc-dialogue:action', { npcId: 16484, stepId: 'shy-crab-blush' });
  assert.equal(valueOf(h, 15865), 1, 'the captured blush publishes 1');
  h.emit('npc-dialogue:action', { npcId: 16484, stepId: 'shy-crab-scutter' });
  h.tick(1);
  assert.equal(valueOf(h, 15865), 2, 'the captured scutter publishes 2');
  const moved = h.spawned.filter((npc) => npc.getId() === 16484).at(-1);
  assert.deepEqual(sourceOf(offset, moved.definition.x, moved.definition.y), [3055, 2650], 'captured scutter tile');
  assert.equal(found.isRegistered(), false, 'the hiding crab is removed');

  const again = setup();
  again.attrs.set('crab-quest:shy-progress', 3);
  const back = dream(again, 47);
  const restored = again.spawned.filter((npc) => npc.getId() === 16484).at(-1);
  assert.deepEqual(sourceOf(back, restored.definition.x, restored.definition.y), [3055, 2650], 'the next dream keeps her there');
});

test('the dance lesson plays in the dream: the crab moves to its circle under the skybox', () => {
  const h = setup();
  const offset = dream(h, 50);
  h.emit('npc-dialogue:action', { npcId: 16474, stepId: 'uZozUI', kind: 'action' });
  h.tick(2);
  assert.ok(h.cameras.some(([kind, model]) => kind === 'skybox' && model === 61359), 'cam_skybox 61359');
  h.tick(2);
  const crab = h.spawned.find((npc) => npc.definition.id === 16474);
  assert.deepEqual(sourceOf(offset, crab.definition.x, crab.definition.y), [3062, 2641], 'the dancing crab');
  const placed = h.placed.map(({ id, x, y }) => [id, ...sourceOf(offset, x, y)].join());
  assert.ok(placed.includes('62479,3062,2641') && placed.includes('62480,3062,2642'), 'both sand circles');
  assert.ok(h.cameras.some(([kind, x, y, height]) => kind === 'move'
    && x - offset.dx === 3071 && y - offset.dy === 2637 && height === 470), 'the captured dance camera');
  h.emit('npc-dialogue:action', { npcId: 16474, stepId: 'UOa-Sd', kind: 'action' });
  h.tick(3);
  assert.ok(h.cameras.some(([kind, model]) => kind === 'skybox' && model === -1), 'the skybox clears');
  assert.equal(crab.isRegistered(), false);
});

/** At stage 60 in the dream, the ceremony variant's hand-over step starts the cutscene. */
function ceremony(h) {
  const offset = dream(h, 60);
  h.emit('npc-dialogue:action', { npcId: 16474, stepId: 'dTDVEF', kind: 'message' });
  return offset;
}

test('review #4037: logging out before the ceremony rebuild stops it for good', () => {
  const h = setup();
  ceremony(h);
  h.player.online = false;
  for (const fn of h.hooks.logout) fn({ player: h.player });
  const before = h.spawned.length;
  h.tick(400);
  assert.equal(h.spawned.length, before, 'no ceremony actors spawn for the offline player');
  assert.notEqual(h.area?.getName?.(), 'Crab Quest ceremony');
  assert.ok(!h.messages.some((text) => text.includes('completed a quest')), 'the closing steps never play');
});

test('review #4037: a flotsam outside the dream changes nothing', () => {
  const h = setup();
  const quest = h.loadQuest();
  quest.setStage(h.player, 30);
  h.inventory.set(305, 1);
  const definition = { getActions: () => ['Net'] };
  h.hooks.npcs[0]({ player: h.player, npcId: 16817, clickType: 1, definition });
  h.tick(20);
  assert.equal(quest.getStage(h.player), 30);
  assert.deepEqual(h.messages, []);
  assert.equal(h.inventory.get(34586) ?? 0, 0);
});
