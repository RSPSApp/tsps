// Run after `yarn build`: node --test tests/enakhras-lament-other-chats.test.cjs
//
// A scene of Enakhra's Lament knows its own chat. When any other (a talk, a lone box, a menu, an item box) takes its place, or
// has opened on the way to it, nothing of the scene happens and that chat stays: ours, no public recording shows it. But a
// scene in its own copy moves the player back as it ends, and a move closes an open menu (live: dialogue-click-close.md).
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { after, before, test } = require('node:test');
const { h, LUMBRIDGE, where, moveTo, each, logout } = require('./helpers/enakhras-lament-exits.cjs');
const { Q, FREED, BUSY, WALL_PLACED, I, SCENES, setup, started, castCrumble, sent, held, amount, chat, items, useOn, assertFree } = require('./helpers/enakhras-lament-scenes.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const HEAD_PLACED = 1 << 12, ARRIVAL = [3128, 9326, 0];
const LOOPING = new Set([1252, 3094, 3103]);

before(setup);
after(() => h.teardown());

const chain = (f, entry) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(entry));
/** Every kind of chatbox there is: how it opens, and its group. */
const CHATS = {
  'a talk': [(f) => chain(f, new h.core.StatementDialogue(0, 'Another matter.')), 229],
  'a lone box': [(f) => h.core.StatementDialogue.send(f.player, 'Another matter.'), 229],
  'a menu': [(f) => h.MultiChatboxPrompt.showPrompt('test', f.player, 'Another matter?', ['Yes.', () => {}, 'No.', () => {}]), 219],
  'an item box': [(f) => chain(f, new h.core.ItemStatementDialogue(0, I.BREAD, 'Another matter.')), 193],
};
const up = (f) => [chat(f), f.player.getDialogueManager().getCurrent() ?? null, h.MultiChatboxPrompt.getPending(f.player)?.title ?? null];
/**
 * Opens this over what is up, as any feature does: nothing is closed for it first. What must be up from then on: a lone box
 * and a menu have no chain, though the one they came over is still running until its scene ends.
 */
function replaceChat(f, kind) {
  CHATS[kind][0](f);
  const [group, current, title] = up(f);
  const opened = [group, ['a lone box', 'a menu'].includes(kind) ? null : current, title];
  assert.equal(opened[0], CHATS[kind][1], kind);
  f.said.push({ who: 'test', text: 'from here on' });
  return opened;
}
/** The chat that took the scene's place still answers: its continue, or its first option, closes it, and nothing else is closed. */
async function answer(f, kind, label) {
  const sender = f.player.getPacketSender(), removal = sender.sendInterfaceRemoval;
  let removals = 0;
  sender.sendInterfaceRemoval = function (...args) { removals++; return removal.apply(this, args); };
  try { await (kind === 'a menu' ? h.choose(f, 'Yes.') : h.continueLine(f)); } finally { delete sender.sendInterfaceRemoval; }
  assert.deepEqual([up(f), f.player.getDialogueManager().isActive()], [[-1, null, null], false], `${label}: answered`);
  if (kind === 'a lone box') assert.equal(removals, 0, `${label}: only the box closes`);
}
/** What was said since, but for the chat that took the scene's place. */
const saidSince = (f) => f.said.slice(f.said.findLastIndex(({ who }) => who === 'test') + 1).map(({ text }) => text).filter((text) => !/Another matter|^Yes\.\|No\.$/.test(text));

const kinds = Object.keys(CHATS);
/** Each tick with one of the kinds, in turn; ALL_CHATS=1 tries all four on each. */
const kindsAt = (tick) => (process.env.ALL_CHATS ? kinds : [kinds[tick % kinds.length]]);

for (const [name, scene] of Object.entries(SCENES)) {
  test(`${name}: another chat on any tick of it ends it, and stays`, async (t) => {
    t.mock.method(h.core.AccuracyFormulasDpsCalc, 'rollAccuracy', () => true); // the dice only
    for (let tick = 0; tick < scene.ticks; tick++) for (const kind of kindsAt(tick)) await each(async (own) => {
      const label = `${kind} on tick ${tick}`;
      const f = await started({ ...own, mock: { method() {} } }, scene), from = where(f);
      h.ticks(f, tick);
      const over = scene.seen(f) || (scene.over?.(f) ?? false);
      const was = [h.stage(f), items(f)], at = where(f), moving = held(f);
      const opened = replaceChat(f, kind);
      let resets = 0;
      const sender = f.player.getPacketSender(), reset = sender.sendCameraReset;
      sender.sendCameraReset = function (...args) { resets++; return reset.apply(this, args); };
      const inCopy = f.player.getPrivateArea() !== null;
      h.ticks(f, 25);
      // The way back out of the copy is a move, and no menu stays up over one.
      const closed = inCopy && kind === 'a menu';
      assert.deepEqual(up(f), closed ? [-1, null, null] : opened, `${label}: ${closed ? 'closed by the move out' : 'left as it is'}`);
      assert.deepEqual(saidSince(f), [], `${label}: no line of the scene`);
      // The head has gone with the first tick of the fall: its stage comes, and nothing else.
      assert.deepEqual([h.stage(f), items(f)], over || !scene.takes ? was : [scene.ends, was[1]], label);
      if (inCopy) assert.deepEqual([where(f), resets > 0], [f.exit ?? where(f), true], `${label}: the camera`);
      else if (!over || moving) assert.deepEqual(where(f), at, `${label}: nobody is moved`);
      if (!over && moving) {
        const played = f.animations.filter(({ id }) => LOOPING.has(id) || id === -1);
        assert.ok(played.length === 0 || played.at(-1).id === -1, `${label}: ${JSON.stringify(played)}`);
      }
      assert.equal(f.player.getPrivateArea(), null, `${label}: out of the scene`);
      if (inCopy) assert.deepEqual(where(f), from, `${label}: back where it began`);
      if (!closed) await answer(f, kind, label);
      h.ticks(f, 3);
      await assertFree(f, label);
    });
  });
}

/** The scenes that end as their last line is continued: scene -> ticks until that line. */
const LAST_LINES = { 'the fall': 19, 'the first boneguard': 6 };
for (const [name, ticks] of Object.entries(LAST_LINES)) {
  test(`${name}: its last continue closes its own line, and no window that is open`, async (t) => {
    const MAP = 595;
    const f = await started(t, SCENES[name]);
    h.ticks(f, ticks);
    assert.ok(h.shown(f) && held(f), 'the last line is up');
    f.player.getPacketSender().sendInterface(MAP);
    await h.continueLine(f);
    assert.deepEqual([up(f), f.player.getDialogueManager().isActive(), held(f)], [[-1, null, null], false, false]);
    assert.deepEqual([f.player.getInterfaceId(), f.player.getPacketSender().isSubInterfaceOpen(MAP)], [MAP, true]);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 3);
    await assertFree(f, name);
  });
}

/** What one walks to: [setup, tile from afar, the click, what must not have happened]. */
const ARRIVALS = {
  'the head on the statue': [{ stage: 9, at: [3190, 2918, 0], items: ['STONE_HEAD'], attributes: { [`${Q}head-choice`]: 1, [`${Q}head-made`]: 1, [`${Q}bits`]: 1 << 4 } }, (f) => useOn(f, 10952, [3189, 2925], I.STONE_HEAD)],
  'a limb in its door': [{ stage: 12, at: [3128, 9326, 0], items: ['STONE_RIGHT_ARM'] }, (f) => clickFar(f, 11066, [3126, 9337])],
  'a sigil in its door': [{ stage: 13, at: [3104, 9300, 0], items: ['Z_SIGIL'] }, (f) => clickFar(f, 11051, [3104, 9305])],
  'the clay on the pedestal': [{ stage: 14, at: [3103, 9318, 1], items: ['SOFT_CLAY'] }, (f) => useOn(f, 10987, [3104, 9312], I.SOFT_CLAY)],
  'the head on the pedestal': [{ stage: 14, at: [3103, 9318, 1], items: ['STONE_HEAD_5'] }, (f) => useOn(f, 10987, [3104, 9312], I.STONE_HEAD_5)],
  'fuel in a brazier': [{ stage: 15, at: [3109, 9309, 1], items: ['LOGS'] }, (f) => useOn(f, 11011, [3114, 9306], I.LOGS)],
  'a stone from the rubble': [{ stage: 18, at: [3103, 9294, 1] }, (f) => clickFar(f, 11040, [3108, 9295])],
  'a stone on the wall': [{ stage: 18, at: [3105, 9297, 1], items: ['SANDSTONE_5KG_'] }, (f) => useOn(f, 11027, [3105, 9291], I.SANDSTONE_5KG_)],
  'the wall trimmed': [{ stage: 18, at: [3105, 9297, 1], items: ['CHISEL'], attributes: { [`${Q}bits`]: WALL_PLACED } }, (f) => useOn(f, 11027, [3105, 9291], I.CHISEL)],
  'the climb over the bones': [{ stage: 17, at: [3104, 9312, 2] }, (f) => h.dispatch(f, { type: 'npc_option', index: temple.shownAs(f, 3571).getIndex(), clickType: 1 })],
};
const clickFar = (f, id, [x, y]) => h.dispatch(f, { type: 'object_option', id, x, y, clickType: 1 });

for (const [name, [scene, click]] of Object.entries(ARRIVALS)) {
  test(`${name}: a chat that opens on the way there stays, and nothing happens behind it`, async () => {
    for (const kind of [...kinds, null]) await each(async (t) => {
      const { items: names = [], ...rest } = scene;
      const f = h.actor(t, { ...rest, items: names.map((item) => I[item]) });
      h.ticks(f, 2);
      const from = where(f), was = [h.stage(f), items(f), ...['bits', 'rubble-taken', 'wall-taken'].map((key) => Number(f.player.getAttribute(Q + key)) || 0)];
      const now = () => [h.stage(f), items(f), ...['bits', 'rubble-taken', 'wall-taken'].map((key) => Number(f.player.getAttribute(Q + key)) || 0)];
      await click(f);
      assert.deepEqual(now(), was, `${kind}: not there yet`);
      if (kind === null) {
        h.ticks(f, 20);
        assert.ok(h.shown(f) || held(f) || now().join() !== was.join() || f.animations.length, 'undisturbed, it happens');
        return;
      }
      const opened = replaceChat(f, kind);
      for (let i = 0; i < 25; i++) { h.tick(f); assert.equal(held(f), false, `${kind}: held`); }
      assert.notDeepEqual(where(f), from, `${kind}: they got there`);
      assert.deepEqual([up(f), saidSince(f), now(), f.animations], [opened, [], was, []], kind);
    });
  });
}

test('Crumble Undead with a chat opened on the way costs no runes', async (t) => {
  const f = h.actor(t, { stage: 16, at: [3104, 9322, 2] });
  await castCrumble(f); // it is out of reach yet
  assert.equal(held(f), false);
  const was = items(f), opened = replaceChat(f, 'a lone box');
  h.ticks(f, 25);
  assert.deepEqual([up(f), items(f), h.stage(f), held(f)], [opened, was, 16, false]);
});

/** What comes a tick after its click. */
const NEXT_TICK = {
  'a stone from the rubble': [{ stage: 18, at: [3108, 9294, 1] }, (f) => clickFar(f, 11040, [3108, 9295]), (f) => [amount(f, I.SANDSTONE_5KG_), sent(f, BUSY), Number(f.player.getAttribute(`${Q}rubble-taken`)) || 0]],
  "Enakhra's cry": [{ stage: 18, at: [3105, 9292, 1], items: () => [I.CHISEL], attributes: { [`${Q}bits`]: WALL_PLACED, [`${Q}wall-taken`]: 2 } },
    (f) => useOn(f, 11027, [3105, 9291], I.CHISEL), (f) => [f.said.filter(({ who }) => who === 'Enakhra').length]],
};
for (const [name, [scene, click, come]] of Object.entries(NEXT_TICK)) {
  test(`${name} does not come over another chat`, async (t) => {
    for (const kind of kinds) {
      const f = await started(t, { ...scene, start: click });
      const opened = replaceChat(f, kind);
      h.ticks(f, 25);
      assert.deepEqual([up(f), come(f).some(Boolean)], [opened, false], kind);
      if (name.includes('stone')) assert.equal(f.animations.at(-1).id, -1, `${kind}: they stand up`);
    }
  });
}

test('the completion waits behind a chat opened after the last scene, and comes as it closes', async (t) => {
  for (const kind of kinds) {
    const scene = SCENES['the last scene'], f = await started(t, scene);
    for (let i = 0; i < 80 && held(f); i++) h.tick(f);
    const opened = replaceChat(f, kind);
    h.ticks(f, 25);
    assert.deepEqual([up(f), h.stage(f)], [opened, 19], kind);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 2);
    assert.deepEqual([h.stage(f), f.player.getInterfaceId()], [20, 153], `${kind}: the scroll`);
  }
});

test('a login moves only one who still stands where they fell from', async (t) => {
  const { at, attributes } = SCENES['the fall'];
  for (const [label, tile] of [['where they fell from', null], ['the tile beside it', [at[0] + 1, at[1], at[2]]], ['Lumbridge', LUMBRIDGE]]) {
    const f = await started(t, SCENES['the fall']);
    const fell = where(f);
    h.ticks(f, 5);
    logout(f);
    if (tile) moveTo(f, tile);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([h.stage(f), where(f)], [10, tile ?? ARRIVAL], `${label}: from ${fell}`);
    h.ticks(f, 3);
    assert.deepEqual(where(f), tile ?? ARRIVAL, label);
    // And once: a later login leaves them alone.
    moveTo(f, at);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(where(f), at, label);
  }
  const old = h.actor(t, { stage: 9, at, attributes: { ...attributes, [`${Q}bits`]: HEAD_PLACED } });
  h.PM.emitPlayerLogin({ player: old.player, username: old.player.getUsername() });
  assert.deepEqual([h.stage(old), where(old)], [10, at], 'a save older than the scene: the temple is open, and they walk');
  assert.equal(sent(old, 1599), 1, 'by its east entrance');
});

test('Akthanakos can still be read to the end when he, or the boneguard he was, has left the world', async (t) => {
  const TALKS = [
    [{ stage: 19, at: [3105, 9296, 1], attributes: { [`${Q}bits`]: FREED, [`${Q}wall-taken`]: 3 } }, 3578],
    [{ stage: 19, at: [3103, 9296, 1], attributes: { [`${Q}wall-taken`]: 3, [`${Q}boneguard-heard`]: 1 } }, 3577],
    [{ stage: 11, at: [3127, 9324, 0] }, 3580, ['How do I get further into the temple?']],
  ];
  for (const [scene, form, picks = []] of TALKS) {
    const read = async (leaves) => {
      const f = h.actor(t, scene);
      const npc = temple.shownAs(f, form);
      await h.talk(f, npc);
      const registered = npc.isRegistered;
      if (leaves) npc.isRegistered = () => false;
      const queue = [...picks];
      try {
        for (let i = 0; i < 14 && h.shown(f) && !held(f); i++) {
          if (h.shown(f).who !== 'menu') await h.continueLine(f);
          else if (queue.length) await h.choose(f, queue.shift());
          else break;
        }
      } finally { npc.isRegistered = registered; }
      return [f.said.map(({ text }) => text), held(f)];
    };
    const there = await read(false);
    assert.ok(there[0].length > 1, `${form}: a talk`);
    assert.deepEqual(await read(true), there, `${form}`);
  }
});
