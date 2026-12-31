// Run after `yarn build`: node --test tests/woodcutting-infected-roots.test.cjs
// Infected roots (OSRS Wiki "Infected root"): Woodcutting 80 in the Ruins of Mokhaiotl after
// The Final Dawn, never depleting. A successful chop rolls demon tears (15/17, 10 XP) and
// logs (2/17, 25 XP) independently, 35 XP when both come; the Kandarin headgear does not
// double the logs, felling axes spend no rations on them, and the level is checked only
// when chopping starts. No live recording of the roots exists, so rates are the Wiki's.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const Woodcutting = require('../plugins/skills/Woodcutting.plugin');
const { QUEST_REFUSAL } = require('../plugins/skills/woodcutting/InfectedRoots.Woodcutting')._test;

const ROOT_TILE = [1289, 9515, 1];
const MULTILOC_ID = 56780;
const OP_ID = 56781;
const SWING = 'You swing your axe at the tree.';
const LEVEL_LINE = 'You need a Woodcutting level of 80 to chop down this tree.';

before(async () => {
  h.key = 'the_final_dawn';
  await h.setup([[1290, 9515], [1332, 9508]], { definitions: true });
});
after(() => h.teardown());

function actor(t, { stage = 68, level = 80, yieldRolls = [], items = [] } = {}) {
  const f = h.actor(t, {
    stage,
    // East of the root at (1289,9515): the loc is 3x3, so x 1291 is still on it.
    at: [1292, 9515, 1],
    items: [h.core.ItemIdentifiers.DRAGON_AXE, ...items],
    done: [],
  });
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(h.core.Skill.WOODCUTTING, level);
  skills.setCurrentLevel(h.core.Skill.WOODCUTTING, level, false);
  t.mock.method(h.core.WorldDefinition, 'isMembersWorld', () => true);
  // The log roll wins, the tear/log sub-rolls take `yieldRolls` in order, and every other
  // roll (pet, nests, depletion) misses.
  const queue = [...yieldRolls];
  t.mock.method(Math, 'random', () => {
    const stack = new Error().stack;
    if (/rollYield/.test(stack)) return queue.length ? queue.shift() : 0.999;
    if (/rollLog/.test(stack)) return 0;
    if (/tryBurnLog/.test(stack)) return 0;
    return 0.999;
  });
  return f;
}

const xp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.WOODCUTTING);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const tear = (f) => amount(f, h.core.ItemIdentifiers.DEMON_TEAR);
const logs = (f) => amount(f, h.core.ItemIdentifiers.LOGS);
const said = (f, text) => f.messages.some((m) => m.text === text);

async function clickRoots(f, id = MULTILOC_ID) {
  // A click from a busy actor (one still arriving) is dropped, as for any loc.
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  assert.ok(!f.player.busy(), 'the actor is free to click');
  await f.connection.dispatch([{ type: 'object_option', id, x: ROOT_TILE[0], y: ROOT_TILE[1], clickType: 1 }]);
}

function until(f, done, max = 60) {
  for (let i = 0; i < max && !done(); i++) h.tick(f);
}

// The roots are a map loc, which ObjectManager.objectsAt never lists (it holds spawned
// objects): ask MapObjects for the placed multiloc instead, and treat a same-slot
// replacement (a stump after a fell) as the roots being gone.
const rootStillThere = (f) => {
  const location = new h.core.Location(...ROOT_TILE);
  const root = h.core.MapObjects.find(f.player, MULTILOC_ID, location);
  if (!root) return false;
  return !h.core.MapObjects.getObjectsAt(location, f.player.getPrivateArea())
    .some((o) => o.getType() === root.getType() && o.getLocation().equals(location)
      && o.getId() !== MULTILOC_ID && o.getId() !== OP_ID);
};

test('a tear comes alone for 10 XP, the roots stay, and chopping carries on below 80 once started', async (t) => {
  const f = actor(t, { yieldRolls: [0, 0.999, 0, 0.999] });
  const before = xp(f);
  await clickRoots(f);
  until(f, () => tear(f) >= 1);
  assert.equal(tear(f), 1);
  assert.equal(logs(f), 0);
  assert.equal(xp(f) - before, 10);
  assert.ok(said(f, SWING));
  assert.ok(rootStillThere(f), 'the roots do not deplete');
  assert.ok(Woodcutting._test.sessions().has(f.player), 'one click keeps chopping');

  // Dropping below 80 mid-chop does not stop the roots (Wiki: level checked at the start).
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.WOODCUTTING, 79, false);
  until(f, () => tear(f) >= 2);
  assert.equal(tear(f), 2);
});

test('a log comes alone for 25 XP with the log line, and counts as a log', async (t) => {
  const f = actor(t, { yieldRolls: [0.999, 0] });
  const before = xp(f);
  await clickRoots(f);
  until(f, () => logs(f) >= 1);
  assert.equal(logs(f), 1);
  assert.equal(tear(f), 0);
  assert.equal(xp(f) - before, 25);
  assert.ok(said(f, 'You get some logs.'));
  assert.equal(f.player.getAttribute('woodcutting:logs-chopped'), 1);
});

test('both together give the log and the tear for 35 XP', async (t) => {
  const f = actor(t, { yieldRolls: [0, 0] });
  const before = xp(f);
  await clickRoots(f);
  until(f, () => logs(f) >= 1 && tear(f) >= 1);
  assert.equal(logs(f), 1);
  assert.equal(tear(f), 1);
  assert.equal(xp(f) - before, 35);
});

test('the Kandarin headgear does not double these logs', async (t) => {
  const f = actor(t, { yieldRolls: [0.999, 0] });
  f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(h.core.ItemIdentifiers.KANDARIN_HEADGEAR_4, 1));
  await clickRoots(f);
  until(f, () => logs(f) >= 1);
  h.ticks(f, 6);
  assert.equal(logs(f), 1);
});

test('a felling axe spends no ration and loses no yield on the roots', async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, { yieldRolls: [0.999, 0], items: [I.DRAGON_FELLING_AXE, I.FORESTERS_RATION] });
  // The felling axe beside the dragon axe is only chosen with a ration to spend.
  const before = xp(f);
  await clickRoots(f);
  until(f, () => logs(f) >= 1);
  assert.equal(logs(f), 1);
  assert.equal(amount(f, I.FORESTERS_RATION), 1, 'no ration spent');
  assert.equal(xp(f) - before, 25, 'no felling bonus either');
});

test('level 79 is refused with the level line after The Final Dawn', async (t) => {
  const f = actor(t, { level: 79, yieldRolls: [0, 0] });
  const before = xp(f);
  await clickRoots(f);
  h.ticks(f, 8);
  assert.ok(said(f, LEVEL_LINE));
  assert.equal(tear(f) + logs(f), 0);
  assert.equal(xp(f) - before, 0);
  assert.ok(!Woodcutting._test.sessions().has(f.player));
});

// Production credit as a consumer of "woodcutting:success" sees it (the league tasks' chopped):
// only what the cut actually made, never a cut that made nothing.
function creditObserver(f) {
  const credits = [];
  h.PM.createApi(`RootsCredit${f.player.getIndex()}`).onCustomEvent('woodcutting:success', (e) => {
    if (e.player === f.player) credits.push({ logId: e.logId, itemId: e.itemId, logAmount: e.logAmount });
  });
  return credits;
}

test('a cut that makes nothing supplies no production credit', async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, { yieldRolls: [0.999, 0.999] });
  const credits = creditObserver(f);
  await clickRoots(f);
  until(f, () => said(f, SWING));
  h.ticks(f, 10);
  assert.equal(tear(f) + logs(f), 0);
  assert.ok(credits.length >= 1, 'the attempt still reports');
  assert.ok(credits.every((c) => c.itemId === null && c.logAmount === 0), 'no item made, no production credit');
  assert.ok(Woodcutting._test.sessions().has(f.player), 'the attempt itself carries on');
});

test('a tear alone reports only the tear as produced', async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, { yieldRolls: [0, 0.999] });
  const credits = creditObserver(f);
  await clickRoots(f);
  until(f, () => tear(f) >= 1);
  h.ticks(f, 6);
  assert.deepEqual(credits.filter((c) => c.itemId !== null), [{ logId: I.DEMON_TEAR, itemId: I.DEMON_TEAR, logAmount: 1 }]);
});

test('both together report the log and the tear', async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, { yieldRolls: [0, 0] });
  const credits = creditObserver(f);
  await clickRoots(f);
  until(f, () => logs(f) >= 1 && tear(f) >= 1);
  h.ticks(f, 6);
  assert.deepEqual(credits.filter((c) => c.itemId !== null), [
    { logId: I.LOGS, itemId: I.LOGS, logAmount: 1 },
    { logId: I.DEMON_TEAR, itemId: I.DEMON_TEAR, logAmount: 1 },
  ]);
});

test('an infernal axe burning the log reports only the tear it kept', async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, { yieldRolls: [0, 0], items: [I.INFERNAL_AXE] });
  // The infernal axe (which cuts like a dragon axe) must be the one in hand, not the dragon axe beside it.
  const inv = f.player.getInventory();
  const dragonSlot = inv.getItems().findIndex((i) => i?.getId() === I.DRAGON_AXE);
  if (dragonSlot >= 0) inv.setItem(dragonSlot, null);
  const fm = f.player.getSkillManager();
  fm.setMaxLevel(h.core.Skill.FIREMAKING, 85);
  fm.setCurrentLevel(h.core.Skill.FIREMAKING, 85, false);
  const credits = creditObserver(f);
  await clickRoots(f);
  until(f, () => tear(f) >= 1);
  h.ticks(f, 6);
  assert.equal(logs(f), 0, 'the log burnt');
  assert.deepEqual(credits.filter((c) => c.itemId !== null), [{ logId: I.DEMON_TEAR, itemId: I.DEMON_TEAR, logAmount: 1 }]);
});

test('before The Final Dawn is complete the roots refuse the chop', async (t) => {
  const f = actor(t, { stage: 67, yieldRolls: [0, 0] });
  // The placed multiloc shows the option-less Strange root before completion; a direct
  // click on the choppable variant meets the server-side gate. The wording is ours.
  const root = new h.core.GameObject(OP_ID, new h.core.Location(...ROOT_TILE), 10, 0, null);
  h.core.ObjectManager.register(root, true);
  t.after(() => h.core.ObjectManager.deregister(root, true));
  const before = xp(f);
  await clickRoots(f, OP_ID);
  h.ticks(f, 8);
  assert.ok(said(f, QUEST_REFUSAL));
  assert.equal(tear(f) + logs(f), 0);
  assert.equal(xp(f) - before, 0);
  assert.ok(!Woodcutting._test.sessions().has(f.player));
});
