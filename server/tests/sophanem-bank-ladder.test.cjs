// Run after `yarn build`: node --test tests/sophanem-bank-ladder.test.cjs
//
// The Sophanem bank basement's ladder down (contact_bank_fixed_ladder_top, 2800,5159) against
// rsprox.net recs 3015 (rev 231), 1757 (rev 227) and 331 (rev 230): the Contact Dungeon Ladder
// warning (cws_warning_2, 562) with the cache's text, the tinderbox question or the dark question;
// Yes gives the Bank Guard's "Be careful down there!", its Continue the climb (827) and the landing
// at 2166,4409,2 a tick later; No gives the player's "I'll come back when I'm better prepared.".
// On a real Player with its real DialogueManager, PacketSender and TaskManager, and the real
// WarningScreens unit.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');

const Shared = require('../plugins/world/warningscreens/Shared.WarningScreens');
const attachScreens = require('../plugins/world/warningscreens/Screens.WarningScreens');

let Ladder, core;
const hooks = { objects: {}, custom: new Map(), clicks: [] };

const SCREEN = 562;
const LADDER_TILE = [2800, 5159, 0];
const NPC_CONTINUE = (231 << 16) | 5;
const PLAYER_CONTINUE = (217 << 16) | 5;
const TINDERBOX = 590;
const LIT_TORCH = 594;

before(() => {
  CachePipeline.initialize();
  core = PluginManager.getCoreApi();
  const api = {
    core,
    persistAttribute: () => {},
    onPlayerLogin: () => {},
    onInterfaceActionClick: (handler) => hooks.clicks.push(handler),
    onCustomEvent: (name, handler) => hooks.custom.set(name, handler),
    emitCustomEvent: (name, event) => hooks.custom.get(name)?.(event),
    onObjectInteraction: (name, actions) => { hooks.objects[name] = { ...(hooks.objects[name] ?? {}), ...actions }; },
  };
  attachScreens(api);
  Ladder = require('../plugins/areas/SophanemBankLadder.plugin');
  Ladder.register(api);
});

function realPlayer(t, { light = true, tinderbox = true } = {}) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.setIndex(81);
  p.texts = [];
  p.opened = [];
  p.npcHeads = [];
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, 'isRegistered', () => true);
  t.mock.method(p, 'getDisplayName', () => 'Blurite Rock');
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendString', (text, id) => { p.texts.push([id >>> 16, id & 0xffff, text]); return sender; });
  t.mock.method(sender, 'sendInterface', (id) => { p.opened.push(id); return sender; });
  t.mock.method(sender, 'sendNpcHeadOnInterface', (npc) => { p.npcHeads.push(npc); return sender; });
  p.setLocation(new core.Location(2800, 5160, 0));
  if (light) p.getInventory().add(new core.Item(LIT_TORCH, 1));
  if (tinderbox) p.getInventory().add(new core.Item(TINDERBOX, 1));
  return p;
}

const ladderId = () => core.CacheDefinitions.getLocId('contact_bank_fixed_ladder_top');
function climb(p, objectId = ladderId(), tile = LADDER_TILE) {
  // As PluginManager sends it: the loc's tile as plain { x, y, z }.
  const event = { player: p, objectId, clickType: 1, location: { x: tile[0], y: tile[1], z: tile[2] } };
  const result = hooks.objects.Ladder['Climb-down'](event);
  return { result, event };
}
const click = (p, childId) => {
  const event = { player: p, groupId: SCREEN, childId };
  for (const handler of hooks.clicks) handler(event);
  return event;
};
const resume = (p, widget) => p.getDialogueManager().handleResume(widget, -1);
const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
const rewritten = (p) => p.texts.filter(([group]) => group === SCREEN).map(([, child, text]) => [child, text]);
const at = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];

test('with a light and a tinderbox the screen keeps the cache text; Yes, the guard, the climb, the landing a tick later (rec 3015 t557-560)', (t) => {
  const p = realPlayer(t);
  const { result, event } = climb(p);
  assert.equal(result, true);
  assert.equal(event.handled, true);
  assert.deepEqual(p.opened, [SCREEN]);
  assert.deepEqual(rewritten(p), [], 'nothing rewritten');
  assert.equal(Shared.state(p, 2), 1, 'the showing is counted');

  p.texts.length = 0;
  assert.equal(click(p, 17).handled, true);
  assert.ok(p.texts.some(([, , text]) => text === 'Be careful down there!'), JSON.stringify(p.texts));
  assert.ok(p.texts.some(([, , text]) => text === 'Bank Guard'));
  assert.deepEqual(at(p), [2800, 5160, 0], 'still upstairs until the line is continued');

  resume(p, NPC_CONTINUE);
  assert.equal(p.getAnimation()?.getId?.(), 827, 'the climb animation on the continue');
  assert.deepEqual(at(p), [2800, 5160, 0], 'not moved on the continue tick');
  ticks(1);
  assert.deepEqual(at(p), [2166, 4409, 2]);
});

test('a light but no tinderbox rewrites the question and answers (rec 1757 t19860)', (t) => {
  const p = realPlayer(t, { tinderbox: false });
  climb(p);
  assert.deepEqual(rewritten(p), [
    [14, "If your light source goes out down there, you'll be in trouble. Are you sure you want to go in without a tinderbox?"],
    [17, "Yes. I'll be fine without a tinderbox."],
    [18, "No. I'll come back with a tinderbox."],
  ]);
});

test('no light source asks the dark question (rec 3015 t860), whether or not a tinderbox is held', (t) => {
  for (const tinderbox of [true, false]) {
    const p = realPlayer(t, { light: false, tinderbox });
    climb(p);
    assert.deepEqual(rewritten(p), [
      [14, "The dungeon below is very dark and you don't have a light source. Are you sure you want to go down there?"],
      [17, "Yes. I'm not scared of the dark."],
      [18, "No. I'm scared of the dark."],
    ]);
  }
});

test("No: the player's line and no climb (rec 3015 t523); Close: nothing at all", (t) => {
  const p = realPlayer(t);
  climb(p);
  p.texts.length = 0;
  click(p, 18);
  assert.ok(p.texts.some(([, , text]) => text === "I'll come back when I'm better prepared."), JSON.stringify(p.texts));
  resume(p, PLAYER_CONTINUE);
  ticks(3);
  assert.deepEqual(at(p), [2800, 5160, 0]);

  const q = realPlayer(t);
  climb(q);
  q.texts.length = 0;
  click(q, 12);
  assert.deepEqual(q.texts, [], 'Close says nothing');
  ticks(3);
  assert.deepEqual(at(q), [2800, 5160, 0]);
});

test('walking off instead of continuing the guard leaves the player upstairs (rec 1757 t19865)', (t) => {
  const p = realPlayer(t);
  climb(p);
  click(p, 17);
  p.setLocation(new core.Location(2800, 5165, 0));
  resume(p, NPC_CONTINUE);
  ticks(2);
  assert.deepEqual(at(p), [2800, 5165, 0]);
});

test('a walk sent with the continue does not drop the climb: movement is held until the landing', (t) => {
  const p = realPlayer(t);
  climb(p);
  click(p, 17);
  resume(p, NPC_CONTINUE);
  const mq = p.getMovementQueue();
  assert.equal(mq.isMovementBlocked(), true, 'held over the climb tick');
  mq.addFirstStep(new core.Location(2800, 5161, 0));
  mq.process();
  assert.deepEqual(at(p), [2800, 5160, 0], 'the walk does not step off the ladder');
  ticks(1);
  assert.deepEqual(at(p), [2166, 4409, 2]);
  assert.equal(mq.isMovementBlocked(), false, 'released after the landing');
});

test('a fatal hit between the continue and the landing cancels the climb', (t) => {
  const p = realPlayer(t);
  climb(p);
  click(p, 17);
  resume(p, NPC_CONTINUE);
  // appendDeath in the same tick: dying set, hitpoints 0, still registered on the same tile.
  t.mock.method(p, 'isDyingReturn', () => true);
  t.mock.method(p, 'getHitpoints', () => 0);
  ticks(1);
  assert.deepEqual(at(p), [2800, 5160, 0], 'the dead player stays where they died');
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, 'movement released');
});

test('a dying player cannot start the climb', (t) => {
  const p = realPlayer(t);
  climb(p);
  click(p, 17);
  t.mock.method(p, 'isDyingReturn', () => true);
  t.mock.method(p, 'getHitpoints', () => 0);
  resume(p, NPC_CONTINUE);
  assert.notEqual(p.getAnimation()?.getId?.(), 827, 'no climb animation');
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  ticks(1);
  assert.deepEqual(at(p), [2800, 5160, 0]);
});

test('with the warning toggled off the guard speaks at once, then the climb', (t) => {
  const p = realPlayer(t);
  Shared.setState(p, 2, Shared.OFF);
  climb(p);
  assert.deepEqual(p.opened, [], 'no screen');
  assert.ok(p.texts.some(([, , text]) => text === 'Be careful down there!'));
  resume(p, NPC_CONTINUE);
  ticks(1);
  assert.deepEqual(at(p), [2166, 4409, 2]);
});

test('other ladders are left alone', (t) => {
  const p = realPlayer(t);
  assert.equal(climb(p, ladderId(), [2800, 5160, 0]).result, false);
  assert.equal(climb(p, ladderId() + 1).result, false);
  assert.deepEqual(p.opened, []);
});
