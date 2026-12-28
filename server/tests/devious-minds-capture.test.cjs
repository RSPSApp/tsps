// From server/ after `yarn build`: node --test tests/devious-minds-capture.test.cjs
// Devious Minds against local rsprox recording 1003239 (revision 243; "t" is a tick of it) and the Wiki.
// Real plugins, cache and map; talks, item uses and options are packets (quest-capture-harness.cjs).
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const [MITHRIL_2H, STRING, BLADE, BOW_SWORD, ORB, ORB_POUCH, RELIC] = [1315, 1777, 6817, 6818, 6821, 6819, 6820];
const [SMALL, MEDIUM, LARGE, LARGE_WORN, GIANT] = [5509, 5510, 5512, 5513, 5514];
const [COLOSSAL, COLOSSAL_WORN, COLOSSAL_ORB, SPOOL] = [26784, 26786, 26906, 31052];
const [MAIN, ALTAR, DEAD, MET, ORB_GIVEN, SCENE] = [1465, 1466, 1467, 14784, 14785, 14786];
const [MONK, DEAD_MONK, PRIEST, TIFFY] = [6222, 6223, 4062, 4687];
const REQUIRED = ['enter_the_abyss', 'wanted', 'troll_stronghold', 'dorics_quest', 'recruitment_drive'];
const GIVEN = 'devious-minds:bow-sword-given';
const BY_ALTAR = [2852, 3349, 0], PATERDOMUS = [3406, 3494, 0], BY_WHETSTONE = [2952, 3450, 0], PARK = [2997, 3374, 0];
const LEVELS = { SMITHING: 65, FLETCHING: 50, RUNECRAFTING: 50 };
let core;

before(async () => {
  await h.setup([[2853, 3348], [2810, 3335], [2900, 3335], [2810, 3425], [2900, 3425], [3406, 3494], [2952, 3450], [2997, 3374]]);
  core = h.core;
  h.key = 'devious_minds';
});
after(() => h.teardown());

function actor(t, { levels = {}, done = REQUIRED, ...options }) {
  const f = h.actor(t, { done, ...options });
  for (const [skill, level] of Object.entries({ ...LEVELS, ...levels })) {
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], level);
    f.player.getSkillManager().setCurrentLevel(core.Skill[skill], level, false);
  }
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.messages.length = 0;
  f.calls.length = 0;
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id) ?? 0;
const wires = (f) => [MAIN, ALTAR, DEAD, MET, ORB_GIVEN, SCENE].map((id) => varbit(f, id));
const texts = (f) => f.messages.map((m) => String(m.text));
const spot = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const xp = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);

const useOnItem = (f, a, b) => h.dispatch(f, { type: 'inventory_use_on', slot: slotOf(f, a), itemId: a, target: { kind: 'inventory', slot: slotOf(f, b), id: b } });
const option = (f, id, name) => h.dispatch(f, { type: 'inventory_action', itemId: id, slot: slotOf(f, id), widgetId: 149 << 16, option: name });
const useOnLoc = (f, id, objectId, [x, y]) => h.dispatch(f, { type: 'item_on_object', itemId: id, slot: slotOf(f, id), widgetId: 149 << 16, objectId, x, y });
const WHETSTONE = [10641, [2953, 3451]], CHURCH_ALTAR = [10638, [2853, 3348]];
const talkTo = (f, id, tile, picks) => { const npc = h.spawn(f, id, tile); return h.converse(f, () => h.talk(f, npc), picks); };
/** Plays what is on screen to its end. */
const finish = (f, picks) => h.converse(f, async () => {}, picks);

/** Records the packets and NPC acts the scene is made of, each with its tick. */
function record(f, t) {
  f.log = [];
  f.anims = [];
  const sender = f.player.getPacketSender();
  for (const name of ['sendCameraMoveTo', 'sendCameraLookAt', 'sendCameraReset', 'sendSound', 'sendAreaSound', 'sendSong', 'sendJingle', 'sendGraphic', 'sendProjectile', 'sendObjectAnimation', 'sendClientScript', 'sendInterfaceAnimation']) {
    const original = sender[name];
    if (typeof original !== 'function') continue;
    sender[name] = function (...args) {
      if (name === 'sendInterfaceAnimation') f.anims.push(args[1]);
      else f.log.push([f.tick, name, ...args]);
      return original.apply(this, args);
    };
  }
  const proto = core.NPC.prototype;
  for (const [name, read] of [['performAnimation', (a) => a.getId()], ['performGraphic', (g) => g.getId()], ['forceChat', (text) => text], ['showHitsplat', (damage) => damage]]) {
    const original = proto[name];
    t.mock.method(proto, name, function (...args) {
      if (this.__questSceneOwner === f.player) f.log.push([f.tick, name, this.getId(), read(args[0])]);
      return original.apply(this, args);
    });
  }
}
const sceneNpcs = (f) => [...core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.player);
/** Ticks with the scene's actors walking, as World.process moves them after the player. */
function play(f, ticks) {
  for (let i = 0; i < ticks; i++) {
    h.tick(f);
    for (const npc of sceneNpcs(f)) npc.getMovementQueue().process();
  }
}
/** A mobile's tile on the real map, whichever copy it stands in. */
function source(f, mobile) {
  const area = f.player.getArea?.();
  const at = area?.toSource ? area.toSource(mobile.getLocation()) : mobile.getLocation();
  return [at.getX(), at.getY()];
}

test('the monk: the first talk, the start on his own line, and what each talk leaves', async (t) => {
  const f = actor(t, { at: PATERDOMUS });
  assert.deepEqual(wires(f), [0, 0, 0, 0, 0, 0]);
  record(f, t);
  const said = await talkTo(f, MONK, [3406, 3495, 0], ['Yes.']);
  assert.equal(f.anims.at(-1), 567, 'the player\'s head on the last line (recording t221), not the monk\'s 590 before it');
  assert.equal(said[0], 'Monk: Good day to you, adventurer.');
  const opening = said.slice(0, said.findIndex((line) => line.startsWith('MENU')));
  assert.equal(opening.length, 7, JSON.stringify(opening));
  assert.match(opening.at(-1), /^Monk: Before you depart, adventurer,/, 'the menu follows at once, with no second greeting');
  assert.match(said.find((line) => line.startsWith('MENU')), /Start the Devious Minds quest\?.*Yes\.\|No\./);
  assert.equal(said.at(-1), "PLAYER: Alright, I'll be back once I have this weapon.");
  assert.equal(h.stage(f), 1);
  assert.deepEqual(wires(f), [10, 0, 0, 1, 0, 0]);
  assert.ok(texts(f).some((text) => text.startsWith("You've started a new quest: ")));
  const again = await talkTo(f, MONK, [3406, 3495, 0]);
  assert.equal(again[1], 'PLAYER: Not yet, sorry.');
});

test('the quest starts on "Yes, now pay attention.", not on the menu', async (t) => {
  const f = actor(t, { at: PATERDOMUS, attributes: { 'devious-minds:met-monk': 1 } });
  const npc = h.spawn(f, MONK, [3406, 3495, 0]);
  await h.talk(f, npc);
  while (h.shown(f).who !== 'menu') await h.continueLine(f);
  assert.equal(f.said.some(({ text }) => text === 'Hello again.'), true, 'the second talk');
  await h.choose(f, 'Yes.');
  while (!h.shown(f).text.startsWith('Yes, now pay')) {
    assert.equal(h.stage(f), 0, h.shown(f).text);
    await h.continueLine(f);
  }
  assert.equal(h.stage(f), 1);
});

test('refusing leaves the quest unstarted and the monk met', async (t) => {
  const f = actor(t, { at: PATERDOMUS });
  const said = await talkTo(f, MONK, [3406, 3495, 0], ['No.']);
  assert.equal(said.at(-1), 'Monk: Ah, well do come and see me if you change your mind.');
  assert.equal(h.stage(f), 0);
  assert.deepEqual(wires(f), [0, 0, 0, 1, 0, 0]);
});

test('low Smithing warns before the menu; a missing quest gets the refusal', async (t) => {
  const low = actor(t, { at: PATERDOMUS, levels: { SMITHING: 64 } });
  const said = await talkTo(low, MONK, [3406, 3495, 0], ['No.']);
  assert.ok(said.some((line) => /StatementDialogue: Before starting this quest, be aware/.test(line)), JSON.stringify(said));
  for (const missing of REQUIRED.slice(0, 4)) {
    const f = actor(t, { at: PATERDOMUS, done: REQUIRED.filter((key) => key !== missing) });
    const refusal = await talkTo(f, MONK, [3406, 3495, 0]);
    assert.equal(refusal[0], "Monk: Excuse me... Oh, wait, I thought you were someone else.", missing);
    assert.match(refusal.at(-1), /StatementDialogue: You do not meet all of the requirements/);
    assert.equal(h.stage(f), 0);
  }
});

test('grinding: the animation a tick after the click, the blade and its box on the next', async (t) => {
  const f = actor(t, { stage: 1, at: BY_WHETSTONE, items: [MITHRIL_2H] });
  record(f, t);
  await useOnLoc(f, MITHRIL_2H, ...WHETSTONE);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f).text, /You grind the blade until it's slender and flexible\./);
  assert.deepEqual([count(f, MITHRIL_2H), count(f, BLADE), h.stage(f)], [0, 1, 2]);
  const start = f.animations.find(({ id }) => id === 2999)?.tick;
  assert.ok(start, 'the player grinds');
  const locs = f.log.filter(([, name]) => name === 'sendObjectAnimation').map(([tick, , object, animation]) => [tick - start, object.getId(), animation.getId()]);
  assert.deepEqual(locs, [[0, 10641, 2998], [1, 10641, 2997]]);
  assert.deepEqual(f.log.find(([, name, id]) => name === 'sendSound' && id === 1485)?.[0], start);
});

test('a second use during the grind starts nothing more', async (t) => {
  const f = actor(t, { stage: 1, at: BY_WHETSTONE, items: [MITHRIL_2H, MITHRIL_2H] });
  record(f, t);
  await useOnLoc(f, MITHRIL_2H, ...WHETSTONE);
  for (let i = 0; i < 6 && !f.animations.some(({ id }) => id === 2999); i++) h.tick(f);
  await f.connection.dispatch([{ type: 'item_on_object', itemId: MITHRIL_2H, slot: slotOf(f, MITHRIL_2H), widgetId: 149 << 16, objectId: WHETSTONE[0], x: WHETSTONE[1][0], y: WHETSTONE[1][1] }]);
  h.ticks(f, 6);
  assert.deepEqual([count(f, MITHRIL_2H), count(f, BLADE)], [1, 1]);
  assert.equal(f.animations.filter(({ id }) => id === 2999).length, 1);
});

test('the whetstone: its Use asks first, 65 Smithing is needed, and it is Doric\'s before his quest', async (t) => {
  const f = actor(t, { stage: 1, at: BY_WHETSTONE, items: [MITHRIL_2H] });
  await h.clickObject(f, WHETSTONE[0], WHETSTONE[1]);
  assert.equal(h.shown(f).who, 'menu');
  await finish(f, ['No']);
  assert.equal(count(f, MITHRIL_2H), 1);
  await h.clickObject(f, WHETSTONE[0], WHETSTONE[1]);
  await finish(f, ['Yes']);
  assert.equal(count(f, BLADE), 1);

  const low = actor(t, { stage: 1, at: BY_WHETSTONE, items: [MITHRIL_2H], levels: { SMITHING: 64 } });
  await useOnLoc(low, MITHRIL_2H, ...WHETSTONE);
  for (let i = 0; i < 6 && !h.shown(low); i++) h.tick(low);
  assert.equal(h.shown(low).text, 'You need a Smithing level of 65 to do that.');
  assert.equal(count(low, MITHRIL_2H), 1);

  const early = actor(t, { stage: 0, at: BY_WHETSTONE, items: [MITHRIL_2H] });
  await useOnLoc(early, MITHRIL_2H, ...WHETSTONE);
  h.ticks(early, 4);
  assert.deepEqual([count(early, MITHRIL_2H), count(early, BLADE)], [1, 0]);
});

test('stringing: by bow string or spool, with its sound and 50 Fletching experience', async (t) => {
  const f = actor(t, { stage: 2, at: BY_WHETSTONE, items: [BLADE, STRING] });
  record(f, t);
  const before = xp(f, 'FLETCHING');
  await useOnItem(f, STRING, BLADE);
  assert.match(h.shown(f).text, /You add a string to the slender blade/);
  assert.deepEqual([count(f, BLADE), count(f, STRING), count(f, BOW_SWORD), h.stage(f)], [0, 0, 1, 3]);
  assert.ok(xp(f, 'FLETCHING') > before);
  assert.ok(f.log.some(([, name, id]) => name === 'sendSound' && id === 2606));

  const spool = actor(t, { stage: 2, at: BY_WHETSTONE, items: [BLADE, SPOOL], attributes: { 'fletching:spool-charges': 1 } });
  await useOnItem(spool, SPOOL, BLADE);
  assert.deepEqual([count(spool, BOW_SWORD), spool.player.getAttribute('fletching:spool-charges')], [1, 0]);
  spool.player.getInventory().add(new core.Item(BLADE, 1), false);
  await finish(spool);
  await useOnItem(spool, SPOOL, BLADE);
  assert.equal(count(spool, BLADE), 1, 'an empty spool strings nothing');
});

test('the bow-sword cannot be wielded', async (t) => {
  const f = actor(t, { stage: 3, at: BY_WHETSTONE, items: [BOW_SWORD] });
  await option(f, BOW_SWORD, 'Wield');
  assert.ok(texts(f).includes("It's a bow and a sword...how am I supposed to use this?!"));
  assert.equal(count(f, BOW_SWORD), 1);
});

test('the hand-over: 20 with the sword, 30 on the orb\'s line, the orb with its box', async (t) => {
  const f = actor(t, { stage: 3, at: PATERDOMUS, items: [BOW_SWORD] });
  const npc = h.spawn(f, MONK, [3406, 3495, 0]);
  await h.talk(f, npc);
  const seen = [];
  for (let i = 0; i < 60 && h.shown(f); i++) {
    seen.push([h.shown(f).text.slice(0, 22), varbit(f, MAIN), count(f, BOW_SWORD), count(f, ORB), varbit(f, ORB_GIVEN)]);
    await h.continueLine(f);
  }
  const at = (text) => seen.find(([shown]) => text.startsWith(shown) || shown.startsWith(text));
  assert.deepEqual(at('I have it right here')?.slice(1), [10, 1, 0, 0]);
  assert.deepEqual(at('You give the bow-sword')?.slice(1), [20, 0, 0, 0]);
  assert.deepEqual(at('Wonderful! Here is the')?.slice(1), [30, 0, 0, 0]);
  assert.deepEqual(at('The monk gives you an ')?.slice(1), [30, 0, 1, 1]);
  assert.deepEqual(wires(f), [30, 0, 0, 1, 1, 0]);
});

test('a sword already handed over goes on from the monk\'s thanks', async (t) => {
  const f = actor(t, { stage: 3, at: PATERDOMUS, attributes: { [GIVEN]: 1 } });
  assert.equal(varbit(f, MAIN), 20);
  const said = await talkTo(f, MONK, [3406, 3495, 0]);
  assert.equal(said[0], "Monk: Excellent! Your help won't be forgotten.");
  assert.deepEqual([h.stage(f), count(f, ORB)], [4, 1]);
});

test('a full inventory keeps the orb with the monk; he hands it out on the next talk', async (t) => {
  const f = actor(t, { stage: 3, at: PATERDOMUS, attributes: { [GIVEN]: 1 }, items: Array(28).fill(1925) });
  await talkTo(f, MONK, [3406, 3495, 0]);
  assert.deepEqual([h.stage(f), count(f, ORB)], [4, 0]);
  f.player.getInventory().deleteNumber(1925, 1);
  const said = await talkTo(f, MONK, [3406, 3495, 0]);
  assert.ok(said.includes('PLAYER: Er... I lost the orb...'));
  assert.equal(count(f, ORB), 1);
});

test('pouches: which take the orb, by use and by Fill, and what each says', async (t) => {
  const refused = [[SMALL, "That's far too small to fit the orb in!"], [MEDIUM, "That's too small to fit the orb in!"], [GIANT, "That's too big to safely carry the orb in!"]];
  for (const [pouch, text] of refused) for (const way of ['use', 'Fill']) {
    const f = actor(t, { stage: 4, at: PATERDOMUS, items: [ORB, pouch] });
    if (way === 'use') await useOnItem(f, ORB, pouch); else await option(f, pouch, 'Fill');
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ['StatementDialogue', text], `${pouch} ${way}`);
    assert.equal(count(f, ORB), 1);
  }
  for (const [pouch, filled] of [[LARGE, ORB_POUCH], [COLOSSAL, COLOSSAL_ORB]]) for (const way of ['use', 'Fill']) {
    const f = actor(t, { stage: 4, at: PATERDOMUS, items: [ORB, pouch] });
    if (way === 'use') await useOnItem(f, ORB, pouch); else await option(f, pouch, 'Fill');
    assert.equal(h.shown(f)?.text, 'You hide the orb in the pouch.');
    assert.deepEqual([count(f, ORB), count(f, pouch), count(f, filled), h.stage(f)], [0, 0, 1, 5]);
    await finish(f);
    await option(f, filled, 'Check');
    assert.equal(h.shown(f)?.text, 'There is a glowing orb in the pouch.');
    await finish(f);
    await option(f, filled, 'Empty');
    assert.equal(h.shown(f)?.text, 'You remove the orb from the pouch.');
    assert.deepEqual([count(f, ORB), count(f, pouch), count(f, filled), h.stage(f)], [1, 1, 0, 4]);
  }
  for (const pouch of [LARGE_WORN, COLOSSAL_WORN]) {
    const worn = actor(t, { stage: 4, at: PATERDOMUS, items: [ORB, pouch] });
    await useOnItem(worn, ORB, pouch);
    assert.deepEqual([count(worn, ORB), count(worn, pouch), h.stage(worn)], [1, 1, 4], `degraded ${pouch} takes no orb`);
  }
  // A degraded colossal pouch filled before that rule still comes back as itself.
  const saved = actor(t, { stage: 5, at: PATERDOMUS, items: [COLOSSAL_ORB], attributes: { 'devious-minds:colossal-orb-base-pouch': COLOSSAL_WORN } });
  await option(saved, COLOSSAL_ORB, 'Empty');
  assert.deepEqual([count(saved, ORB), count(saved, COLOSSAL_WORN)], [1, 1]);
});

test('an orb pouch is full; without the orb in hand Fill is Runecraft\'s', async (t) => {
  const f = actor(t, { stage: 5, at: PATERDOMUS, items: [ORB_POUCH, LARGE] });
  await option(f, ORB_POUCH, 'Fill');
  assert.equal(texts(f).at(-1), 'Your pouch is full.');
  await option(f, LARGE, 'Fill');
  assert.equal(texts(f).at(-1), 'You do not have any essence to fill your pouch with.');
});

test('the bow-sword, the orb and its large pouch are lost on death', (t) => {
  const f = actor(t, { stage: 5, at: PATERDOMUS });
  for (const [id, lost] of [[BOW_SWORD, true], [ORB, true], [ORB_POUCH, true], [LARGE, undefined]]) {
    const query = { player: f.player, item: new core.Item(id, 1) };
    h.PM.emitCustomEvent('items:never-kept-on-death', query);
    assert.equal(query.neverKept, lost, String(id));
  }
});

test('Entrana: the bare orb is refused, the High Priest takes no donations', async (t) => {
  const f = actor(t, { stage: 4, at: BY_ALTAR, items: [ORB] });
  await useOnLoc(f, ORB, ...CHURCH_ALTAR);
  assert.equal(h.shown(f)?.text, 'You should probably put that in a pouch or it might get damaged!');
  assert.deepEqual([h.stage(f), count(f, ORB)], [4, 1]);
  await finish(f);
  const priest = h.spawn(f, PRIEST, [2851, 3349, 0]);
  await h.dispatch(f, { type: 'item_on_npc', targetIndex: priest.getIndex(), itemId: ORB, slot: slotOf(f, ORB), widgetId: 149 << 16 });
  assert.match(h.shown(f)?.text ?? '', /not accepting donations for the church/);
});

test('the theft, tick by tick, and the talk after it', async (t) => {
  const f = actor(t, { stage: 5, at: BY_ALTAR, items: [ORB_POUCH] });
  record(f, t);
  await useOnLoc(f, ORB_POUCH, ...CHURCH_ALTAR);
  const zero = f.animations.find(({ id }) => id === 832)?.tick;
  assert.ok(zero !== undefined, 'the pouch goes down');
  assert.deepEqual([h.stage(f), count(f, ORB_POUCH)], [6, 0]);
  assert.deepEqual(wires(f), [40, 1, 2, 1, 1, 0]);
  const to = (tick) => play(f, zero + tick - f.tick);
  const acts = (name) => f.log.filter((entry) => entry[1] === name).map(([tick, , ...rest]) => [tick - zero, ...rest]);

  to(3);
  assert.equal(varbit(f, 542), 1, 'cutscene_status');
  assert.equal(varbit(f, 6719), 2, 'the minimap is off');
  assert.deepEqual(source(f, f.player), [2852, 3349]);
  assert.deepEqual(sceneNpcs(f).map((npc) => npc.getId()).sort(), [4565, 4566, 4566, 4567]);
  const [guards, relic] = [sceneNpcs(f).filter((npc) => npc.getId() === 4566), sceneNpcs(f).find((npc) => npc.getId() === 4567)];
  to(4);
  assert.equal(acts('sendCameraMoveTo').length, 1);
  const file = () => [relic, ...guards].map((npc) => source(f, npc).join());
  to(5);
  assert.deepEqual(file().sort(), ['2839,3348', '2840,3348', '2841,3349'], 'all three set off together');
  to(9);
  assert.deepEqual(source(f, f.player), [2851, 3351], 'the player steps aside');
  to(17);
  assert.deepEqual(source(f, relic), [2852, 3348]);
  to(19);
  assert.deepEqual(guards.map((npc) => source(f, npc)).sort(), [[2853, 3347], [2853, 3350]]);
  to(21);
  const assassin = sceneNpcs(f).find((npc) => npc.getId() === 4568);
  assert.deepEqual(source(f, assassin), [2852, 3350]);
  assert.deepEqual(acts('sendJingle').at(-1)?.slice(0, 2), [21, 298]);
  to(34);
  assert.equal(varbit(f, ALTAR), 2, 'the altar is scorched');
  assert.equal(varbit(f, SCENE), 0);
  to(38);
  assert.equal(varbit(f, SCENE), 1);
  assert.deepEqual(sceneNpcs(f).map((npc) => npc.getId()), [4565], 'only the priest is left');
  assert.deepEqual(acts('forceChat'), [[23, 4565, 'Protect the relic!'], [26, 4566, "You won't have it!"]]);
  assert.deepEqual(acts('showHitsplat'), [[23, 4566, 15], [27, 4567, 15], [30, 4568, 0], [32, 4566, 15]]);
  assert.deepEqual(acts('performGraphic'), [[21, 4568, 504], [24, 4568, 21], [35, 4568, 111]]);
  assert.deepEqual(acts('performAnimation').filter(([, id]) => id === 4568).map(([tick, , seq]) => [tick, seq]),
    [[21, 715], [22, 406], [24, 426], [29, 410], [31, 406], [33, 827], [35, 714]]);
  assert.deepEqual(acts('performAnimation').filter(([, id]) => id !== 4568).map(([tick, , seq]) => [tick, seq]),
    [[22, 425], [24, 836], [26, 425], [28, 836], [29, 414], [31, 425], [33, 836], [34, 424]]);
  assert.deepEqual(acts('sendSound').map(([tick, id]) => [tick, id]).filter(([tick]) => tick > 0),
    [[21, 201], [22, 2503], [24, 2693], [31, 2503], [34, 1487], [34, 2582], [35, 200]]);
  assert.deepEqual(acts('sendAreaSound').map(([tick, id]) => [tick, id]), [[23, 513], [24, 512], [27, 513], [28, 512], [29, 2555], [32, 513], [33, 512]]);
  assert.equal(acts('sendProjectile').length, 1);

  to(45);
  assert.deepEqual(spot(f), [2851, 3351, 0], 'back in the real church');
  assert.deepEqual([varbit(f, 542), varbit(f, 6719), varbit(f, 4606)], [0, 0, 0]);
  assert.ok(acts('sendCameraReset').length >= 1);
  assert.equal(sceneNpcs(f).length, 0);
  to(49);
  assert.equal(h.shown(f)?.text, 'The relic! This is a disaster!');
  assert.deepEqual(acts('sendClientScript').filter(([, id]) => id === 1508).map(([tick, , text]) => [tick, text]), [[1, ''], [41, ''], [48, '0']],
    'the held box is unseen, and the next one is not');
  assert.equal(h.stage(f), 6, 'the stage waits for the priest\'s request');
  const said = await finish(f);
  assert.equal(said.at(-1), "PLAYER: I'll go right away.");
  assert.deepEqual(wires(f), [50, 2, 1, 1, 1, 1]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getAttribute('devious-minds:scene-exit') ?? null, null);
});

test('leaving during the theft: out at the church, no pouch, and the priest still to talk to', async (t) => {
  for (const tick of [2, 10, 30, 45]) {
    const f = actor(t, { stage: 5, at: BY_ALTAR, items: [ORB_POUCH] });
    await useOnLoc(f, ORB_POUCH, ...CHURCH_ALTAR);
    play(f, tick);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.getArea?.()?.leave(f.player, true);
    assert.equal(sceneNpcs(f).length, 0, `tick ${tick}`);
    assert.ok(Math.abs(spot(f)[0] - 2852) <= 1 && Math.abs(spot(f)[1] - 3350) <= 1, `tick ${tick}: ${spot(f)}`);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    play(f, 60);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `tick ${tick}`);
    assert.deepEqual(wires(f), [40, 2, 2, 1, 1, 1], `tick ${tick}`);
    const said = await talkTo(f, PRIEST, [2852, 3350, 0]);
    assert.equal(said[0], 'High Priest: The relic! This is a disaster!', `tick ${tick}`);
    assert.equal(h.stage(f), 7);
  }
});

test('the colossal pouch comes back plain, and says so after the scene', async (t) => {
  const f = actor(t, { stage: 5, at: BY_ALTAR, items: [COLOSSAL_ORB], attributes: { 'devious-minds:colossal-orb-base-pouch': COLOSSAL_WORN } });
  await useOnLoc(f, COLOSSAL_ORB, ...CHURCH_ALTAR);
  const survived = 'The colossal pouch was so strong that it survived the blast from the glowing orb.';
  assert.deepEqual([count(f, COLOSSAL_ORB), count(f, COLOSSAL_WORN)], [0, 1]);
  assert.equal(texts(f).includes(survived), false);
  play(f, 60);
  assert.equal(texts(f).filter((text) => text === survived).length, 1);
});

test('the search and the report, up to the reward', async (t) => {
  const f = actor(t, { stage: 7, at: PATERDOMUS });
  const body = h.spawn(f, DEAD_MONK, [3406, 3495, 0]);
  const search = () => h.converse(f, () => h.dispatch(f, { type: 'npc_option', index: body.getIndex(), clickType: 1 }));
  const found = await search();
  assert.deepEqual(found, ['StatementDialogue: The poor guy appears to have been killed by powerful magic!', "PLAYER: This isn't good. I'd better get back and tell the High Priest."]);
  assert.equal(varbit(f, MAIN), 60);
  assert.equal((await search()).length, 2, 'he can be searched again');

  f.player.setLocation(new core.Location(...BY_ALTAR));
  const told = await talkTo(f, PRIEST, [2851, 3349, 0]);
  assert.equal(told.at(-1), "PLAYER: I'll head there right away.");
  assert.deepEqual(wires(f), [70, 2, 2, 1, 1, 1]);
  const waiting = await talkTo(f, PRIEST, [2851, 3349, 0]);
  assert.deepEqual(waiting, ['High Priest: Adventurer, have you spoken to Sir Tiffy Cashien?', 'PLAYER: Not yet.', "High Priest: You'll find him in Falador Park. Please hurry."]);

  f.player.setLocation(new core.Location(...PARK));
  const levels = ['SMITHING', 'FLETCHING', 'RUNECRAFTING'].map((skill) => xp(f, skill));
  const sent = [];
  for (const name of ['sendJingle', 'sendString', 'sendInterface']) {
    const original = f.player.getPacketSender()[name];
    f.player.getPacketSender()[name] = function (...args) { sent.push([name, ...args]); return original.apply(this, args); };
  }
  const report = await talkTo(f, TIFFY, [2997, 3375, 0], ['Devious Minds.']);
  // "You explain everything that happened." can't be continued: it goes by itself behind the fade.
  assert.equal(report.at(-1), 'PLAYER: Well there was this monk who needed help...');
  h.ticks(f, 6);
  await finish(f);
  assert.ok(f.said.some(({ text }) => text === '... and so I was told to come see you.'));
  assert.match(report[0], /Jolly good show on getting into the White Knights/);
  assert.equal(h.stage(f), 10);
  assert.deepEqual(wires(f), [80, 0, 2, 1, 1, 1]);
  assert.ok(sent.some(([name, id]) => name === 'sendJingle' && id === 154), 'the completion jingle');
  assert.ok(sent.some(([name, id]) => name === 'sendInterface' && id === 153), 'the scroll');
  const scroll = sent.filter(([name, text]) => name === 'sendString' && text).map(([, text]) => text);
  for (const text of ['You have completed Devious Minds!', '1 Quest Point', '6,500 Smithing XP', '5,000 Fletching XP', '5,000 Runecraft XP']) {
    assert.ok(scroll.includes(text), `${text} in ${JSON.stringify(scroll)}`);
  }
  assert.deepEqual(['SMITHING', 'FLETCHING', 'RUNECRAFTING'].map((skill, i) => xp(f, skill) - levels[i]), [6500, 5000, 5000]);
});

test('Sir Tiffy greets a Proselyte as one, and "Something else." opens his menu without a second greeting', async (t) => {
  const f = actor(t, { stage: 9, at: PARK, done: [...REQUIRED, 'the_slug_menace'] });
  const said = await talkTo(f, TIFFY, [2997, 3375, 0], ['Something else.']);
  assert.equal(said[0], 'Sir Tiffy Cashien: Good day, Proselyte. Is there anything I can do for you?');
  assert.match(said[1], /Devious Minds\.\|Something else\./);
  assert.match(said[2], /^MENU.*Can I buy some armour\?/);
  assert.equal(h.stage(f), 9);
});

test('the journal at each stage', (t) => {
  const page = (stage, items = [], attributes = {}) => {
    const f = actor(t, { stage, at: PATERDOMUS, items, attributes });
    return h.quest().buildJournal(f.player, h.quest()).join('\n');
  };
  assert.match(page(0), /I can start this quest by talking to a/);
  assert.match(page(1), /He suggested I use/);
  assert.match(page(3, [BOW_SWORD]), /now take the .*Special Weapon/);
  assert.match(page(4, [ORB]), /I'll first need to store/);
  assert.match(page(5, [ORB_POUCH]), /To do so, I stored the/);
  assert.match(page(6), /I should speak to the .*High Priest/);
  assert.match(page(7), /asked me to return to/);
  assert.match(page(8), /Dead Body.*I should report this/);
  assert.match(page(9), /Sir Tiffy Cashien/);
  assert.match(page(10), /QUEST COMPLETE!/);
});

test('a talk walked away from after any line goes on to the same end', async (t) => {
  const priestAt = [2851, 3349, 0];
  const talks = [
    { name: 'the hand-over', stage: 3, at: PATERDOMUS, items: [BOW_SWORD], npc: MONK, tile: [3406, 3495, 0], ends: (f) => count(f, ORB) === 1 && h.stage(f) === 4 && count(f, BOW_SWORD) === 0 && varbit(f, ORB_GIVEN) === 1 },
    { name: 'the priest after the theft', stage: 6, at: BY_ALTAR, items: [], npc: PRIEST, tile: priestAt, ends: (f) => h.stage(f) === 7 },
    { name: 'the priest after the search', stage: 8, at: BY_ALTAR, items: [], npc: PRIEST, tile: priestAt, ends: (f) => h.stage(f) === 9 },
    { name: 'the report', stage: 9, at: PARK, items: [], npc: TIFFY, tile: [2997, 3375, 0], picks: ['Devious Minds.'], ends: (f) => h.stage(f) === 10 && xp(f, 'SMITHING') - f.smithing === 6500 },
  ];
  for (const { name, npc: id, tile, picks = [], ends, ...options } of talks) {
    for (let lines = 1; lines < 40; lines++) {
      const f = actor(t, options);
      f.smithing = xp(f, 'SMITHING');
      const npc = h.spawn(f, id, tile);
      await h.talk(f, npc);
      let shown = 1;
      const left = [...picks];
      for (; shown < lines && h.shown(f); shown++) {
        if (h.shown(f).who === 'menu') await h.choose(f, left.shift());
        else await h.continueLine(f);
      }
      const over = !h.shown(f);
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.getDialogueManager().reset();
      h.ticks(f, 8);
      for (let again = 0; again < 3 && !ends(f); again++) {
        await h.converse(f, () => h.talk(f, npc), [...picks]);
        h.ticks(f, 8);
        await finish(f, []);
      }
      assert.ok(ends(f), `${name}, left after line ${lines}: stage ${h.stage(f)}`);
      if (over) break;
    }
  }
});

test('the sword gone during the grind: no blade and no box about one', async (t) => {
  const f = actor(t, { stage: 1, at: BY_WHETSTONE, items: [MITHRIL_2H] });
  await useOnLoc(f, MITHRIL_2H, ...WHETSTONE);
  for (let i = 0; i < 6 && !f.animations.some(({ id }) => id === 2999); i++) h.tick(f);
  assert.equal(count(f, MITHRIL_2H), 1, 'still grinding');
  f.player.getInventory().deleteNumber(MITHRIL_2H, 1);
  for (let i = 0; i < 6; i++) {
    h.tick(f);
    assert.doesNotMatch(h.shown(f)?.text ?? '', /slender/);
  }
  assert.deepEqual([count(f, BLADE), h.stage(f)], [0, 1]);
  f.player.getInventory().adds(MITHRIL_2H, 1);
  await useOnLoc(f, MITHRIL_2H, ...WHETSTONE);
  h.ticks(f, 6);
  assert.equal(count(f, BLADE), 1, 'and it can be done again');
});

test('a boost that runs out after "Yes." does not lose the start', async (t) => {
  const f = actor(t, { at: PATERDOMUS, levels: { FLETCHING: 48 } });
  f.player.getSkillManager().setCurrentLevel(core.Skill.FLETCHING, 50, false);
  await h.talk(f, h.spawn(f, MONK, [3406, 3495, 0]));
  while (h.shown(f).who !== 'menu') await h.continueLine(f);
  await h.choose(f, 'Yes.');
  f.player.getSkillManager().setCurrentLevel(core.Skill.FLETCHING, 48, false);
  await finish(f);
  assert.equal(h.stage(f), 1);
});

test('after the theft the player turns to the High Priest; taken elsewhere, he keeps the talk for later', async (t) => {
  const near = actor(t, { stage: 5, at: BY_ALTAR, items: [ORB_POUCH] });
  const priest = h.spawn(near, PRIEST, [2850, 3348, 0]);
  const faced = [];
  const face = near.player.setPositionToFace;
  near.player.setPositionToFace = function (tile, ...rest) { if (tile) faced.push([tile.getX(), tile.getY()]); return face.call(this, tile, ...rest); };
  await useOnLoc(near, ORB_POUCH, ...CHURCH_ALTAR);
  play(near, 60);
  assert.equal(h.shown(near)?.text, 'The relic! This is a disaster!');
  assert.deepEqual(faced.at(-1), [priest.getLocation().getX(), priest.getLocation().getY()]);
  for (const ticks of [2, 46]) {
    const f = actor(t, { stage: 5, at: BY_ALTAR, items: [ORB_POUCH] });
    await useOnLoc(f, ORB_POUCH, ...CHURCH_ALTAR);
    const zero = f.animations.find(({ id }) => id === 832).tick;
    play(f, zero + ticks - f.tick);
    f.player.moveTo(new core.Location(...PATERDOMUS));
    play(f, 60);
    assert.deepEqual(spot(f), PATERDOMUS, `tick ${ticks}: left where they are`);
    assert.equal(h.shown(f), null, `tick ${ticks}: no talk`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.deepEqual(wires(f), [40, 2, 2, 1, 1, 1]);
    assert.equal(sceneNpcs(f).length, 0);
  }
});

test('dying around the scene\'s ends: no talk over the death or the respawn, and the priest keeps it', async (t) => {
  for (const ticks of [2, 43, 44, 45, 46, 47]) {
    const f = actor(t, { stage: 5, at: BY_ALTAR, items: [ORB_POUCH] });
    await useOnLoc(f, ORB_POUCH, ...CHURCH_ALTAR);
    const zero = f.animations.find(({ id }) => id === 832).tick;
    play(f, zero + ticks - f.tick);
    f.player.setHitpoints(0);
    assert.equal(f.player.isDyingReturn(), true, `tick ${ticks}`);
    for (let i = 0; i < 20 && f.player.isDyingReturn(); i++) {
      play(f, 1);
      assert.equal(h.shown(f), null, `tick ${ticks}: no talk while dying`);
      if (i > 0 && f.player.isDyingReturn()) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `tick ${ticks}: held while dying`);
    }
    assert.equal(f.player.isDyingReturn(), false, `tick ${ticks}: respawned`);
    play(f, 60);
    assert.equal(h.shown(f), null, `tick ${ticks}: no talk after the respawn`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `tick ${ticks}`);
    assert.deepEqual([varbit(f, 542), varbit(f, 6719), sceneNpcs(f).length], [0, 0, 0], `tick ${ticks}`);
    assert.deepEqual(wires(f), [40, 2, 2, 1, 1, 1], `tick ${ticks}`);
    const said = await talkTo(f, PRIEST, [spot(f)[0], spot(f)[1] + 1, 0]);
    assert.equal(said[0], 'High Priest: The relic! This is a disaster!', `tick ${ticks}`);
    assert.equal(h.stage(f), 7);
  }
});
