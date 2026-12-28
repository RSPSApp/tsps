// The staged entry of TzHaar-Ket-Rak's Challenges as the client is told it, by rsprox.net recordings 3886 and
// 3891 (revision 235, normal worlds: 15 entries, all alike; ticks from the pick): a real player, real packets, every plugin loaded.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const h = require('./shilo-village-harness.cjs');
const { encodePlaySong } = require('../dist/net/protocol/ClientProtocol');

const KET_RAK = 10626;
const EXIT = 30283;
const MENU_ROWS = (187 << 16) | 3;
const OVERLAY = (161 << 16) | 1;
const LANDING = [2271, 5344];
const OUTSIDE = [2544, 5111];
const MENU = 187;
const [AREA, SHUFFLE, SINGLE] = [0, 1, 2];
const [SILENCE, INFERNO, MOR_UL_REK, OWN_SONG] = [147, 500, 502, 76];
let Challenge, busy, minimap, inInferno;

before(async () => {
  await h.setup([[2544, 5111], [2271, 5344]]);
  Challenge = require('../plugins/minigames/tzhaarketrak/Challenge.TzHaarKetRak');
  busy = h.core.CacheDefinitions.getVarbitId('busy');
  minimap = h.core.CacheDefinitions.getVarbitId('minimap_state');
  inInferno = h.core.CacheDefinitions.getVarbitId('player_in_inferno');
});
after(() => h.teardown());

/** Every varbit sent, those from inside another send (a menu closing) too: the harness's own list leaves them out. */
const sent = (f, id) => f.varbits.filter((c) => c.id === id).map((c) => [c.tick - f.pick, c.value]);
/** The values alone, a repeat counted once: other plugins send busy and the minimap again on a logout. */
const changes = (f, id) => sent(f, id).map(([, value]) => value).filter((value, i, all) => value !== all[i - 1]);
const overlay = (f) => f.calls.filter((c) => /^(send|close)SubInterface$/.test(c.name) && c.args[0] === OVERLAY)
  .map((c) => [c.tick - f.pick, c.name === 'sendSubInterface' ? 'open' : 'close']);
const click = (f, option) => f.connection.dispatch([{ type: 'object_option', id: EXIT, x: 2269, y: 5325, clickType: option }]);
const to = (f, tick) => { while (f.tick - f.pick < tick) h.tick(f); };

/** His Challenge option, to the menu: `f.pick` is the tick it opened, until a pick (`enter`) makes it that click's. */
async function openMenu(t, { items = [], mode = AREA, precise = false } = {}) {
  const f = h.actor(t, { items, at: [...OUTSIDE, 0], attributes: { 'tzhaar-ket-rak:met': true } });
  const sender = f.player.getPacketSender();
  // As his login hook sends it from the attribute: it turns him into the form with the Challenge option.
  sender.sendVarbit(h.core.CacheDefinitions.getVarbitId('jad_challenge_master_met'), 1);
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid, ...rest) => { f.calls.push({ tick: f.tick, name: 'closeSubInterface', args: [uid] }); return close(uid, ...rest); };
  const tab = sender.sendTabInterface.bind(sender);
  sender.sendTabInterface = (...args) => { f.calls.push({ tick: f.tick, name: 'sendTabInterface', args }); return tab(...args); };
  if (precise) sender.sendVarbit(h.core.CacheDefinitions.getVarbitId('option_precise_timing'), 1);
  if (mode !== AREA) f.player.setAudioSetting(h.core.Music.MODE_VARP, mode);
  f.varbits = [];
  const varbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { f.varbits.push({ tick: f.tick, id, value }); return varbit(id, value); };
  f.hidden = [];
  const display = sender.sendInterfaceDisplayState.bind(sender);
  sender.sendInterfaceDisplayState = (uid, hide) => { if (uid === ((303 << 16) | 5)) f.hidden.push([f.tick, hide]); return display(uid, hide); };
  // Songs as the client is sent them: [tick, track, fade out delay and speed, fade in delay and speed].
  f.songs = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  const opcode = encodePlaySong(0)[0];
  session.sendClientPacket = (packet) => {
    if (packet[0] === opcode) f.songs.push([f.tick, ...[10, 8, 6, 4, 2].map((back) => packet.readUInt16BE(packet.length - back))]);
    return send(packet);
  };
  const npc = f.ketRak = h.spawn(f, KET_RAK, [2545, 5110, 0]);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== MENU; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), MENU, `his menu (busy ${f.player.busy()}, at ${h.at(f)}, his options ${npc.getCurrentDefinition(f.player).getActions()})`);
  f.pick = f.tick;
  return f;
}

const pickRow = (f, childIndex) => f.connection.dispatch([{ type: 'dialogue_continue', widgetId: MENU_ROWS, childIndex }]);
const walk = (f, x = 2271, y = 5335) => f.connection.dispatch([{ type: 'move', worldX: x, worldY: y, modifierFlags: 0 }]);
/** The tick the player is back outside. */
const outsideAt = (f) => sent(f, inInferno).at(-1)[0];
const songs = (f) => f.songs.map(([tick, ...song]) => [tick - f.pick, ...song]);

async function enter(t, { clicks = 1, ...options } = {}) {
  const f = await openMenu(t, options);
  f.calls.length = f.varbits.length = 0;
  // Clicks are taken on the next tick.
  f.pick = f.tick + 1;
  for (let i = 0; i < clicks; i++) await pickRow(f, 0);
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
    // His talk outside is busy too, until it is answered.
    const talked = h.shown(f) !== null;
    if (talked) await h.continueLine(f);
    h.tick(f);
    assert.deepEqual(changes(f, busy), talked ? [1, 0, 1, 0] : [1, 0]);
    assert.notEqual(changes(f, inInferno).at(-1), 1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(overlay(f).at(-1)[1], 'close');
    assert.deepEqual(h.at(f), OUTSIDE);
  });
}

for (const [clicked, first] of [[[12], null], [[13], null], [[14], 14], [[12, 13], null], [[13, 15], 15]]) {
  test(`walk clicks on ${clicked.join(' and ')}: ${first ? `the first step comes on ${first}` : 'dropped'}`, async (t) => {
    const f = await enter(t);
    let moved = null;
    while (f.tick - f.pick < 18) {
      if (clicked.includes(f.tick + 1 - f.pick)) await walk(f);
      h.tick(f);
      if (moved === null && f.tick - f.pick > 3 && String(h.at(f)) !== String(LANDING)) moved = f.tick - f.pick;
    }
    assert.equal(moved, first);
    Challenge.end(f.player);
  });
}

test('busy comes on the tick after the menu opens, and off as it closes without a pick', async (t) => {
  const f = await openMenu(t);
  assert.deepEqual(sent(f, busy), []);
  h.ticks(f, 3);
  assert.deepEqual(sent(f, busy), [[1, 1]]);
  await f.connection.dispatch([{ type: 'interface_close' }]);
  h.ticks(f, 3);
  assert.notEqual(f.player.getInterfaceId(), MENU);
  assert.deepEqual(sent(f, busy).map(([, value]) => value), [1, 0]);
  assert.equal(Challenge.challengeOf(f.player), null);
});

test('closed again on the tick it opened, the menu never makes the player busy', async (t) => {
  const f = await openMenu(t);
  await f.connection.dispatch([{ type: 'interface_close' }]);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual(sent(f, busy), []);
});

for (const [how, act] of [
  ['(Cancel)', (f) => pickRow(f, 6)],
  ['a challenge still locked', (f) => pickRow(f, 1)],
  ['walking off', (f) => walk(f, 2541, 5111)],
]) {
  test(`${how} with the menu open ends busy`, async (t) => {
    const f = await openMenu(t);
    h.ticks(f, 2);
    await act(f);
    h.ticks(f, 3);
    assert.deepEqual(sent(f, busy).map(([, value]) => value), [1, 0]);
    assert.equal(Challenge.challengeOf(f.player), null);
  });
}

test('a pick keeps busy on from the menu to 13 ticks after it', async (t) => {
  const f = await openMenu(t);
  h.ticks(f, 2);
  f.pick = f.tick + 1;
  await pickRow(f, 0);
  to(f, 20);
  assert.deepEqual(sent(f, busy), [[-2, 1], [13, 0]]);
  Challenge.end(f.player);
});

test('the scoreboard clicked with the menu open: the menu ends busy, the board starts it again', async (t) => {
  const f = await openMenu(t);
  h.ticks(f, 2);
  const Scoreboard = require('../plugins/minigames/tzhaarketrak/Scoreboard.TzHaarKetRak');
  const id = h.core.CacheDefinitions.getLocId(Scoreboard.SCOREBOARD_LOC);
  const board = [...h.core.MapObjects.mapObjects.values()].flat().find((object) => object.getId() === id).getLocation();
  await f.connection.dispatch([{ type: 'object_option', id, x: board.getX(), y: board.getY(), clickType: 1 }]);
  for (let i = 0; i < 20 && f.player.getInterfaceId() !== h.core.CacheDefinitions.getInterfaceId(Scoreboard.INTERFACE_NAME); i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), h.core.CacheDefinitions.getInterfaceId(Scoreboard.INTERFACE_NAME));
  assert.deepEqual(sent(f, busy).map(([, value]) => value), [1, 0, 1]);
});

test('in Area mode, the recorded one: silence at the pick, the Inferno track at 17, the city track outside (rsprox 237/01151 t164-181)', async (t) => {
  const f = await enter(t, { mode: AREA });
  f.songs = f.songs.filter(([tick]) => tick >= f.pick);
  to(f, 13);
  await click(f, 2);
  for (let i = 0; i < 30 && Challenge.challengeOf(f.player); i++) h.tick(f);
  h.ticks(f, 10);
  assert.deepEqual(songs(f), [[0, SILENCE, 0, 50, 0, 0], [17, INFERNO, 0, 0, 0, 0], [outsideAt(f), MOR_UL_REK, 0, 60, 60, 0]]);
  assert.equal(f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE), false);
});

for (const [name, mode, own] of [['Area', AREA, false], ['Shuffle', SHUFFLE, true], ['Single', SINGLE, true]]) {
  const what = own ? "the victory jingle, and the player's own song goes on" : 'silence and the victory jingle, the city track outside (rsprox 227/00228 t79-82, 237/01151 t451-454)';
  test(`${name} mode, the last Jad down: ${what}`, async (t) => {
    const f = await enter(t, { mode, precise: true });
    const session = f.player.getSession();
    if (own) session.setCurrentMusicTrack(OWN_SONG);
    to(f, 30);
    f.songs = [];
    const jingles = [];
    const sender = f.player.getPacketSender(), jingle = sender.sendJingle.bind(sender);
    sender.sendJingle = (id, ...rest) => { jingles.push([f.tick, id]); return jingle(id, ...rest); };
    const challenge = Challenge.challengeOf(f.player);
    // A minute more: too slow for the speed task, whose own popup plays the same jingle.
    challenge.startTick -= 100;
    challenge.jads[0].npc.setHitpoints(0);
    for (let i = 0; i < 5 && challenge.endAt === -1; i++) h.tick(f);
    const died = f.tick, won = died + 5;
    h.ticks(f, 5);
    assert.deepEqual(jingles, [[won, 76]]);
    // The player's own song goes out again under the jingle, for the client to go back to.
    assert.deepEqual(f.songs, [[won, own ? OWN_SONG : SILENCE, 0, 0, 0, 0]]);
    const lasted = `1:0${((died - f.pick - 18) * 0.6).toFixed(2)}`;
    assert.ok(f.messages.some((m) => m.text === `Challenge duration: <col=ff0000>${lasted}</col> (new personal best)`), 'two decimals');
    while (Challenge.challengeOf(f.player)) h.tick(f);
    h.ticks(f, 3);
    assert.deepEqual(f.songs.slice(1).map(([tick, ...song]) => song), own ? [] : [[MOR_UL_REK, 0, 0, 0, 0]]);
    assert.equal(session.getCurrentMusicTrack(), own ? OWN_SONG : MOR_UL_REK);
    assert.notEqual(f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE), true);
  });
}

test('in Area mode, out during the silence: the city track, and the area music no longer held', async (t) => {
  const f = await enter(t, { mode: AREA });
  to(f, 9);
  h.PM.emitCustomEvent('escape-crystal:escape', { player: f.player, handled: false });
  h.ticks(f, 20);
  assert.deepEqual(songs(f).filter(([tick]) => tick >= 0).map(([, track]) => track), [SILENCE, MOR_UL_REK]);
  assert.equal(f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE), false);
});

test('in Area mode, switched to Single during the silence: the city track they last heard at once, on after leaving, and the area music no longer held', async (t) => {
  const f = await enter(t, { mode: AREA });
  to(f, 9);
  f.player.setAudioSetting(h.core.Music.MODE_VARP, SINGLE);
  to(f, 20);
  const heard = () => songs(f).filter(([tick]) => tick >= 0).map(([tick, track]) => [tick, track]);
  assert.deepEqual(heard(), [[0, SILENCE], [10, MOR_UL_REK]]);
  assert.equal(f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE), false);
  Challenge.end(f.player);
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), OUTSIDE);
  assert.equal(heard().length, 2, 'nothing sent outside');
  assert.equal(f.player.getSession().getCurrentMusicTrack(), MOR_UL_REK);
});

for (const [name, mode] of [['Shuffle', SHUFFLE], ['Single', SINGLE]]) {
  test(`in ${name} mode the player's own song goes on through the entry`, async (t) => {
    const f = await enter(t, { mode });
    to(f, 20);
    assert.deepEqual(songs(f).filter(([tick]) => tick >= 0).map(([tick, track]) => [tick, track]), []);
    Challenge.end(f.player);
  });
}

for (const [precise, time] of [[true, '0:03.00'], [false, '0:03.0']]) {
  test(`out by the exit, precise timing ${precise ? 'on' : 'off'}: the line and his talk come the tick after (rsprox.net 3886 t390-391)`, async (t) => {
    const f = await enter(t, { precise });
    to(f, 13);
    await click(f, 2);
    for (let i = 0; i < 30 && Challenge.challengeOf(f.player); i++) h.tick(f);
    assert.deepEqual(h.at(f), OUTSIDE);
    const out = f.tick - f.pick;
    assert.deepEqual(sent(f, inInferno), [[3, 1], [out, 0]]);
    assert.equal(f.messages.some((m) => m.text.startsWith('You survived')), false);
    assert.equal(h.shown(f), null);
    h.ticks(f, 3);
    assert.deepEqual(f.messages.filter((m) => m.text.startsWith('You survived')).map((m) => [m.tick - f.pick, m.text]),
      [[out + 1, `You survived for <col=ff0000>${time}</col> but failed to kill JalTok-Jad.`]]);
    assert.deepEqual(f.said.filter((s) => s.tick >= f.pick).map((s) => [s.tick - f.pick, s.text]), [[out + 1, 'Failure. Maybe the challenge is not for you.']]);
  });
}

/** The side tabs mounted, by group, with the PvP icons, from `from` on: [tick, group]. */
const mounts = (f, from) => f.calls.filter((c) => c.tick - f.pick >= from && ['sendTabInterface', 'sendSubInterface'].includes(c.name))
  .map((c) => [c.tick - f.pick, c.args[1]]).filter(([, group]) => [90, 320, 629, 387, 541, 1151, 116, 216].includes(group));
const TABS = [90, 320, 629, 387, 541, 1151, 116, 216]; // 1151: the standard spellbook, which the sender opens as 218

test('out by the exit: the side tabs and PvP icons sent again, busy from his talk to its end (rsprox 235/03886 t159-167)', async (t) => {
  const f = await enter(t);
  to(f, 13);
  await click(f, 2);
  for (let i = 0; i < 30 && Challenge.challengeOf(f.player); i++) h.tick(f);
  const out = f.tick - f.pick;
  assert.deepEqual([...new Set(mounts(f, 14).map(String))].sort(), TABS.map((group) => String([out, group])).sort());
  h.ticks(f, 4);
  assert.deepEqual(sent(f, busy), [[0, 1], [13, 0], [out + 1, 1]], 'busy with his talk up');
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.deepEqual(changes(f, busy), [1, 0, 1, 0]);
});

test('a challenge won: the tabs again and busy with the completion lines, until his talk is over (rsprox 237/01151 t451-461)', async (t) => {
  const f = await enter(t);
  to(f, 19);
  Challenge.challengeOf(f.player).jads[0].npc.setHitpoints(0);
  for (let i = 0; i < 9 && !f.messages.some((m) => m.text.startsWith('Your completion count')); i++) h.tick(f);
  const won = f.tick - f.pick;
  assert.deepEqual([...new Set(mounts(f, 14).map(String))].sort(), TABS.map((group) => String([won, group])).sort());
  assert.deepEqual(sent(f, busy), [[0, 1], [13, 0], [won, 1]]);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  for (let i = 0; i < 4 && h.shown(f); i++) {
    assert.deepEqual(changes(f, busy), [1, 0, 1], 'busy through his talk');
    await h.continueLine(f);
    h.tick(f);
  }
  h.ticks(f, 2);
  assert.deepEqual(changes(f, busy), [1, 0, 1, 0]);
});

const TOKKUL = 6529;
/** To the tick the only Jad dies on, `f.died`, with levels to restore. */
async function win(t) {
  const f = await enter(t);
  to(f, 19);
  const skills = f.player.getSkillManager(), { Skill } = h.core;
  skills.setCurrentLevel(Skill.ATTACK, skills.getMaxLevel(Skill.ATTACK) + 5, true);
  skills.setCurrentLevel(Skill.PRAYER, 0, true);
  f.levels = () => [Skill.ATTACK, Skill.HITPOINTS, Skill.PRAYER].map((skill) => skills.getCurrentLevel(skill) - skills.getMaxLevel(skill));
  const challenge = Challenge.challengeOf(f.player);
  challenge.jads[0].npc.setHitpoints(0);
  for (let i = 0; i < 5 && challenge.wonAt === -1; i++) h.tick(f);
  f.died = f.tick - f.pick;
  f.tokkul = () => f.player.getInventory().getAmount(TOKKUL);
  return f;
}
const after19 = (f, list) => list.filter(([tick]) => tick >= 19).map(([tick, value]) => [tick - f.died, value]);

test('a challenge won, tick by tick: the lines and the dark at 5, outside at 8, light at 9, the TokKul and his line at 11 (rsprox 237/01151 t446-457)', async (t) => {
  const f = await win(t);
  const seen = [];
  let last;
  while (f.tick - f.pick < f.died + 11) {
    const now = JSON.stringify([h.at(f), f.tokkul(), h.shown(f) !== null, f.levels()[0], f.levels()[2] < 0]);
    if (now !== last) seen.push([f.tick - f.pick - f.died, ...JSON.parse(last = now)]);
    // Not on the last tick: that click would be taken as he starts to speak, and close his line.
    if (f.tick - f.pick < f.died + 10) await walk(f);
    h.tick(f);
  }
  assert.deepEqual([h.at(f), f.tokkul(), h.shown(f) !== null], [OUTSIDE, 80, true], 'at 11');
  assert.deepEqual(seen.filter(([tick]) => tick >= 5).map(([tick, at, ...rest]) => [tick, String(at) === String(OUTSIDE), ...rest]),
    [[5, false, 0, false, 0, false], [8, true, 0, false, 0, false]], 'held from the lines on, the walk clicks dropped');
  assert.deepEqual(f.levels(), [0, 0, 0]);
  assert.deepEqual(after19(f, sent(f, inInferno)), [[5, 0]]);
  assert.deepEqual(after19(f, sent(f, minimap)), [[6, 2], [9, 0]]);
  assert.deepEqual(after19(f, overlay(f)), [[5, 'open'], [9, 'open']]);
  assert.deepEqual(f.messages.filter((m) => m.text.startsWith('Your completion count')).map((m) => m.tick - f.pick - f.died), [5]);
  while (h.shown(f)) { await h.continueLine(f); h.tick(f); }
  h.ticks(f, 2);
  assert.equal(overlay(f).at(-1)[1], 'close', 'the overlay goes with his talk');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test('a challenge won while diseased: cured with the lines, and the levels stay restored (rsprox 237/01151 t451)', async (t) => {
  const f = await win(t);
  const disease = () => { const query = { player: f.player }; h.PM.emitCustomEvent('disease:state', query); return query.value; };
  h.PM.emitCustomEvent('disease:inflict', { player: f.player, value: 20 });
  h.ticks(f, 4);
  assert.equal(disease(), 20, 'until the lines');
  h.tick(f);
  assert.equal(disease(), -1);
  const levels = () => h.core.Skill.values().map((skill) => f.player.getSkillManager().getCurrentLevel(skill));
  const restored = levels();
  h.ticks(f, 40);
  assert.deepEqual([levels(), disease()], [restored, 0]);
});

for (const [number, before, after, attributes = {}] of [
  [1, [], ["TzHaar-Ket-Rak's Speed-Trialist"]],
  [2, ['Facing Jad Head-on III'], ['The II Jad Challenge']],
  [3, ["Supplies? Who Needs 'em?"], ["TzHaar-Ket-Rak's Speed-Chaser"]],
  [6, ["It Wasn't a Fluke"], ['The VI Jad Challenge'], { 'tzhaar-ket-rak:last-completed': 5 }],
]) {
  test(`challenge ${number} won: the tasks for how it was fought before its lines, those for the completion and its time after (rsprox 237/01141 t12916, 237/01161 t23735)`, (t) => {
    const f = h.actor(t, { items: [], at: [...OUTSIDE, 0], attributes: { ...attributes, 'inferno:completions': 1, [`tzhaar-ket-rak:challenge-${number - 1}-completions`]: 1 } });
    const challenge = Challenge.start(f.player, number);
    for (let i = 0; i < 30 && challenge.jads.length === 0; i++) h.tick(f);
    for (const { npc } of challenge.jads) npc.setHitpoints(0);
    h.ticks(f, 9);
    const lines = f.messages.map((m) => m.text).filter((text) => /combat task|completion count|Challenge duration/.test(text))
      .map((text) => (/completion count/.test(text) ? 'count' : /duration/.test(text) ? 'duration' : /<col=\w+>(.*?)<\/col>/.exec(text)[1]));
    assert.deepEqual(lines, [...before, 'count', 'duration', ...after]);
  });
}

for (const when of [2, 6, 9]) {
  test(`a logout ${when} ticks after the last Jad's death: the win and its TokKul once, nothing left dark or held`, async (t) => {
    const f = await win(t);
    h.ticks(f, when);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(f.tokkul(), 80, 'before the save');
    h.ticks(f, 15);
    assert.deepEqual([f.tokkul(), f.player.getAttribute('tzhaar-ket-rak:challenge-1-completions'), h.at(f)], [80, 1, OUTSIDE]);
    assert.equal(f.messages.filter((m) => m.text.startsWith('Your completion count')).length, 1);
    assert.equal(f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE) === true, false);
  });
}

test('a connection lost outside in the dark and back: paid once, and let go', async (t) => {
  const f = await win(t);
  h.ticks(f, 9);
  h.PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 6);
  assert.deepEqual([f.tokkul(), f.player.getMovementQueue().isMovementBlocked(), h.shown(f) !== null], [80, false, true]);
});

test('dead before the lines: the win told and paid all the same', async (t) => {
  const f = await win(t);
  h.ticks(f, 2);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 20);
  assert.deepEqual([f.tokkul(), f.messages.filter((m) => m.text.startsWith('Your completion count')).length, h.at(f)], [80, 1, OUTSIDE]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(changes(f, minimap).at(-1), 0);
});

test('gone from the world on the tick after leaving: no line, no talk', async (t) => {
  const f = await enter(t);
  to(f, 13);
  await click(f, 2);
  for (let i = 0; i < 30 && Challenge.challengeOf(f.player); i++) h.tick(f);
  t.mock.method(f.player, 'isRegistered', () => false);
  h.ticks(f, 3);
  assert.equal(f.messages.some((m) => m.text.startsWith('You survived')), false);
  assert.equal(h.shown(f), null);
});

test('each fade blanks its message and hides the health bar', async (t) => {
  const f = await enter(t);
  to(f, 17);
  assert.deepEqual(f.calls.filter((c) => c.name === 'sendString' && c.args[1] === ((174 << 16) | 4)).map((c) => [c.tick - f.pick, c.args[0]]), [[0, ''], [6, '']]);
  assert.deepEqual(f.hidden.map(([tick, hide]) => [tick - f.pick, hide]).filter(([tick]) => tick >= 0), [[0, true], [6, true]]);
  Challenge.end(f.player);
});

/** The ticks between each Jad's attacks over `ticks` ticks of challenge `number`, for a character of `league` (0: none). */
function attackGaps(t, number, league, ticks = 40) {
  const Common = require('../plugins/minigames/tzhaarketrak/Common.TzHaarKetRak');
  const emit = Common.api.emitCustomEvent;
  t.mock.method(Common.api, 'emitCustomEvent', function (name, payload) {
    if (name === 'league:profile') payload.league = league || null;
    else emit.call(this, name, payload);
  });
  const f = h.actor(t, { at: [...OUTSIDE, 0], attributes: {
    'tzhaar-ket-rak:met': true, 'inferno:completions': 1, 'admin:infinite-health': true,
    [Common.completionsAttribute(5)]: 1, [Common.completionsAttribute(6)]: 1,
  } });
  const challenge = Challenge.start(f.player, number);
  assert.equal(challenge?.number, number);
  for (let i = 0; i < 30 && !challenge.jads.length; i++) h.tick(f);
  assert.equal(challenge.jads.length, 6);
  const attacks = challenge.jads.map(({ npc }) => {
    const seen = [];
    const perform = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => {
      if ([7592, 7593].includes(animation?.getId?.())) seen.push(f.tick);
      return perform(animation);
    };
    return seen;
  });
  // The harness's tick leaves out the NPCs' turn, which World.process gives them before the players'.
  for (let i = 0; i < ticks; i++) {
    h.tick(f);
    for (const { npc } of challenge.jads) npc.process();
  }
  Challenge.end(f.player);
  assert.ok(attacks.every((seen) => seen.length >= 3), `each Jad attacks (${attacks.map((seen) => seen.length)})`);
  return [...new Set(attacks.flatMap((seen) => seen.slice(1).map((at, i) => at - seen[i])))];
}

// Leagues V recordings 227/00227, 00229, 00232 and 00233: 6 on every gap of the Infinite Challenge, 8 in the others.
test("the Infinite Challenge's Jads attack every 6 ticks in a league and every 8 elsewhere; the Sixth's keep 8", (t) => {
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  assert.deepEqual(attackGaps(t, 7, 5), [6], 'Infinite, in a league');
  t.mock.restoreAll();
  assert.deepEqual(attackGaps(t, 7, 0), [8], 'Infinite, elsewhere');
  t.mock.restoreAll();
  assert.deepEqual(attackGaps(t, 6, 5), [8], 'the Sixth, in a league');
});
