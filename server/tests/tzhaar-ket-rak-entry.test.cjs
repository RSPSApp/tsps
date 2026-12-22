// The staged entry of TzHaar-Ket-Rak's Challenges as the client is told it, by rsprox.net recordings 3886 and
// 3891 (revision 235, normal worlds: 15 entries, all alike; ticks from the pick): a real player, real packets, every plugin loaded.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const h = require('./shilo-village-harness.cjs');

const KET_RAK = 10626;
const EXIT = 30283;
const MENU_ROWS = (187 << 16) | 3;
const OVERLAY = (161 << 16) | 1;
const LANDING = [2271, 5344];
const OUTSIDE = [2544, 5111];
let Challenge, busy, minimap, inInferno;

before(async () => {
  await h.setup([[2544, 5111], [2271, 5344]]);
  Challenge = require('../plugins/minigames/tzhaarketrak/Challenge.TzHaarKetRak');
  busy = h.core.CacheDefinitions.getVarbitId('busy');
  minimap = h.core.CacheDefinitions.getVarbitId('minimap_state');
  inInferno = h.core.CacheDefinitions.getVarbitId('player_in_inferno');
});
after(() => h.teardown());

const sent = (f, id) => f.calls.filter((c) => c.name === 'sendVarbit' && c.args[0] === id).map((c) => [c.tick - f.pick, c.args[1]]);
/** The values alone, a repeat counted once: other plugins send busy and the minimap again on a logout. */
const changes = (f, id) => sent(f, id).map(([, value]) => value).filter((value, i, all) => value !== all[i - 1]);
const overlay = (f) => f.calls.filter((c) => /^(send|close)SubInterface$/.test(c.name) && c.args[0] === OVERLAY)
  .map((c) => [c.tick - f.pick, c.name === 'sendSubInterface' ? 'open' : 'close']);
const click = (f, option) => f.connection.dispatch([{ type: 'object_option', id: EXIT, x: 2269, y: 5325, clickType: option }]);
const to = (f, tick) => { while (f.tick - f.pick < tick) h.tick(f); };

/** His Challenge option, then the First Challenge on the menu: `f.pick` is that click's tick. */
async function enter(t, { clicks = 1, items = [] } = {}) {
  const f = h.actor(t, { items, at: [...OUTSIDE, 0], attributes: { 'tzhaar-ket-rak:met': true } });
  const sender = f.player.getPacketSender();
  // As his login hook sends it from the attribute: it turns him into the form with the Challenge option.
  sender.sendVarbit(h.core.CacheDefinitions.getVarbitId('jad_challenge_master_met'), 1);
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid, ...rest) => { f.calls.push({ tick: f.tick, name: 'closeSubInterface', args: [uid] }); return close(uid, ...rest); };
  const npc = h.spawn(f, KET_RAK, [2545, 5110, 0]);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== 187; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 187, `his menu (busy ${f.player.busy()}, at ${h.at(f)}, his options ${npc.getCurrentDefinition(f.player).getActions()})`);
  f.calls.length = 0;
  // Clicks are taken on the next tick.
  f.pick = f.tick + 1;
  for (let i = 0; i < clicks; i++) await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: MENU_ROWS, childIndex: 0 }]);
  h.tick(f);
  assert.equal(Challenge.challengeOf(f.player)?.number, 1);
  return f;
}

test('the player is held, busy, until 13 ticks after the pick; an exit clicked before that is dropped', async (t) => {
  const f = await enter(t);
  to(f, 9);
  assert.deepEqual(h.at(f), LANDING);
  await click(f, 2);
  to(f, 12);
  assert.deepEqual(h.at(f), LANDING, 'still held');
  assert.deepEqual(sent(f, busy), [[0, 1]]);
  to(f, 17);
  assert.deepEqual(h.at(f), LANDING, 'the click is not kept for the release');
  assert.deepEqual(sent(f, busy), [[0, 1], [13, 0]]);
  await click(f, 2);
  h.tick(f);
  assert.notDeepEqual(h.at(f), LANDING, 'free to walk');
  assert.deepEqual(sent(f, inInferno), [[3, 1]], 'from the landing');
  for (let i = 0; i < 30 && Challenge.challengeOf(f.player); i++) h.tick(f);
  assert.deepEqual(h.at(f), OUTSIDE, 'out by the cave exit');
  assert.deepEqual(sent(f, inInferno).map(([, value]) => value), [1, 0]);
});

test('the minimap is off from 1 to 6 ticks after the pick, and the cleared overlay closes at 13', async (t) => {
  const f = await enter(t);
  to(f, 17);
  assert.deepEqual(sent(f, minimap), [[1, 2], [6, 0]]);
  assert.deepEqual(overlay(f), [[0, 'open'], [6, 'open'], [13, 'close']]);
  Challenge.end(f.player);
});

test('a walk click during the hold goes nowhere, and the menu picked twice in one tick starts one challenge', async (t) => {
  const f = await enter(t, { clicks: 2 });
  to(f, 8);
  await f.connection.dispatch([{ type: 'move', worldX: 2271, worldY: 5335, modifierFlags: 0 }]);
  to(f, 18);
  assert.deepEqual(h.at(f), LANDING);
  assert.equal(f.messages.filter((m) => m.text.startsWith('You enter the Inferno')).length, 1);
  assert.equal(Challenge.challengeOf(f.player).jads.length, 1);
  assert.deepEqual(sent(f, busy), [[0, 1], [13, 0]]);
  await f.connection.dispatch([{ type: 'move', worldX: 2271, worldY: 5335, modifierFlags: 0 }]);
  h.ticks(f, 2);
  assert.notDeepEqual(h.at(f), LANDING, 'the same click works once released');
  Challenge.end(f.player);
});

test('a teleport tablet broken during the fade or the hold goes nowhere and is kept', async (t) => {
  const tablet = h.core.ItemIdentifiers.VARROCK_TELEPORT;
  const f = await enter(t, { items: [tablet] });
  const inventory = f.player.getInventory();
  for (const when of [1, 8]) {
    to(f, when);
    await f.connection.dispatch([{ type: 'inventory_action', slot: inventory.getSlotForItemId(tablet), itemId: tablet, widgetId: 3214, option: 'Break' }]);
  }
  to(f, 17);
  assert.deepEqual(h.at(f), LANDING);
  assert.equal(inventory.getAmount(tablet), 1);
  assert.deepEqual(sent(f, busy), [[0, 1], [13, 0]]);
  Challenge.end(f.player);
});

const INTERRUPTS = [
  ['a death', (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
  ['a logout', (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
  ['the escape crystal', (f) => h.PM.emitCustomEvent('escape-crystal:escape', { player: f.player, handled: false })],
];
for (const [how, leave] of INTERRUPTS) for (const when of [2, 4, 9]) {
  test(`${how} ${when} ticks after the pick gives back the minimap, busy and the walk`, async (t) => {
    const f = await enter(t);
    to(f, when);
    leave(f);
    for (let i = 0; i < 30 && Challenge.challengeOf(f.player); i++) h.tick(f);
    assert.equal(Challenge.challengeOf(f.player), null);
    h.ticks(f, 20);
    assert.deepEqual(changes(f, minimap), [2, 0]);
    assert.deepEqual(changes(f, busy), [1, 0]);
    assert.notEqual(changes(f, inInferno).at(-1), 1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(overlay(f).at(-1)[1], 'close');
    assert.deepEqual(h.at(f), OUTSIDE);
  });
}
