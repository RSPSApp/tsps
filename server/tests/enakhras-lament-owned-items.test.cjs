// Run after `yarn build`: node --test tests/enakhras-lament-owned-items.test.cjs
//
// Whatever Enakhra's Lament hands out again for a lost one: once when it is nowhere, and never while the player still has it
// in the pack, the bank, on the ground or in their gravestone. Ours, no public recording shows it. Real drops, a real
// death, real talks, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const { h, LUMBRIDGE, send, moveTo, die, each } = require('./helpers/enakhras-lament-exits.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const Q = 'quest.enakhras_lament.', FREED = 1 << 29;
const SURFACE = [3190, 2926, 0], IN_TEMPLE = [3127, 9324, 0];
const WHERE = "Do you know where the statue's head is?", PEDESTAL = "Can you help me with this pedestal I've found?";
const HEAD = { [`${Q}head-choice`]: 1, [`${Q}head-made`]: 1, [`${Q}head-handed`]: 1 };
let I;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3190, 2925], [3128, 9326], [3104, 9312], [3104, 9292], LUMBRIDGE], { definitions: true });
  temple.spawnTemple();
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const lazim = (id) => (f) => h.talk(f, temple.spawned.find((npc) => npc.getId() === id));
const limb = (bit) => ({ stage: 11, at: IN_TEMPLE, attributes: { ...HEAD, [`${Q}bits`]: bit }, talk: lazim(6151), others: ['STONE_HEAD'] });
const base = { stage: 1, at: SURFACE, attributes: { [`${Q}base-kg`]: 32 }, talk: lazim(6150) };
const body = { stage: 4, at: SURFACE, attributes: { [`${Q}body-kg`]: 20 }, talk: lazim(6150) };
const head = { stage: 11, at: IN_TEMPLE, attributes: HEAD, talk: lazim(6151), picks: [WHERE] };
const upstairs = { ...head, stage: 14 };

/** What is lost -> [what is handed out for it, the state it is handed out in]. Two forms of a thing are one thing. */
const LOST = {
  "the statue's left arm": ['STONE_LEFT_ARM', limb(1)],
  "the statue's right arm": ['STONE_RIGHT_ARM', limb(2)],
  "the statue's left leg": ['STONE_LEFT_LEG', limb(4)],
  "the statue's right leg": ['STONE_RIGHT_LEG', limb(8)],
  'the 32 kg block': ['SANDSTONE_32KG_', base],
  'the base cut from it': ['SANDSTONE_32KG_', { ...base, stage: 2 }, 'SANDSTONE_BASE'],
  'the 20 kg block': ['SANDSTONE_20KG_', body],
  'the body cut from it': ['SANDSTONE_20KG_', { ...body, stage: 5 }, 'SANDSTONE_BODY'],
  "the statue's head": ['STONE_HEAD', head],
  "the statue's head, asked for upstairs": ['STONE_HEAD', { ...upstairs, picks: [PEDESTAL] }],
  'the head carved for the pedestal': ['STONE_HEAD', upstairs, 'STONE_HEAD_5'],
  'the Camulet, from Akthanakos': ['CAMULET', { stage: 19, at: [3105, 9296, 1], attributes: { [`${Q}bits`]: FREED, [`${Q}wall-taken`]: 3, [`${Q}boneguard-heard`]: 1 },
    talk: (f) => h.talk(f, temple.shownAs(f, 3578)) }],
  'the Camulet, from Lazim': ['CAMULET', { stage: 20, at: [3108, 9318, 2], attributes: { [`${Q}post-quest`]: 1 }, talk: lazim(6153) }],
};

const graveOf = (f) => {
  const state = { player: f.player, grave: null, office: [] };
  h.PM.emitCustomEvent('gravestones:state', state);
  return [...(state.grave?.items ?? []), ...(state.office ?? [])];
};
const onGround = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === id);
/** Where the player has it: [pack, bank, ground, grave]. */
const places = (f, id) => [f.player.getInventory().getAmount(id), f.player.getBank(0).getAmount(id), onGround(f, id).length, graveOf(f).filter((entry) => entry.id === id && entry.amount > 0).length];

/** Where the one they have is kept -> how it gets there, from the pack. */
const KEPT = {
  'in the pack': () => {},
  banked(f, id) {
    f.player.getInventory().deleteNumber(id, 1);
    f.player.getBank(0).add(new h.core.Item(id, 1), false);
  },
  async 'on the ground'(f, id) {
    await send(f, { type: 'inventory_action', widgetId: 3214, option: 'Drop', optionIndex: 5, itemId: id, slot: f.player.getInventory().getSlotForItemId(id) });
    h.tick(f);
    if (!f.player.getInventory().getAmount(id)) return;
    // One the game has the player destroy: only a death leaves it on the ground.
    f.player.getInventory().deleteNumber(id, 1);
    h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(id, 1), f.player.getLocation());
  },
  'in a gravestone'(f) {
    const at = [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
    for (let i = 0; i < 3; i++) f.player.getInventory().add(new h.core.Item(I.ABYSSAL_WHIP, 1), false); // the three kept on death
    die(f);
    for (let i = 0; i < 12 && (i === 0 || f.player.isDyingReturn()); i++) h.tick(f);
    h.ticks(f, 2);
    moveTo(f, at);
    h.ticks(f, 2);
  },
};
const EXPECTED = { 'in the pack': [1, 0, 0, 0], banked: [0, 1, 0, 0], 'on the ground': [0, 0, 1, 0], 'in a gravestone': [0, 0, 0, 1] };

function start(t, { stage, at, attributes, others = [] }, items) {
  for (const name of [...others, ...items]) assert.ok(I[name], name);
  return h.actor(t, { stage, at, items: [...others, ...items].map((name) => I[name]), attributes: { 'account:onboarded': true, ...attributes } });
}
/** The whole talk, up to its end or the scene it starts. */
async function hear(f, { talk, picks = [] }) {
  const left = [...picks];
  await talk(f);
  for (let i = 0; i < 30 && h.shown(f) && !f.player.getMovementQueue().isMovementBlocked(); i++) {
    if (h.shown(f).who !== 'menu') await h.continueLine(f);
    else if (left.length) await h.choose(f, left.shift());
    else break;
  }
  h.ticks(f, 2);
}

for (const [name, [handed, setup, kept = handed]] of Object.entries(LOST)) {
  test(`${name}: handed out again once it is nowhere, and not while it is in the pack, banked, dropped or in a gravestone`, async () => {
    await each(async (t) => {
      const f = start(t, setup, []);
      await hear(f, setup);
      assert.deepEqual(places(f, I[handed]), [1, 0, 0, 0], 'lost');
    });
    for (const [where, put] of Object.entries(KEPT)) await each(async (t) => {
      const f = start(t, setup, [kept]);
      await put(f, I[kept]);
      assert.deepEqual(places(f, I[kept]), EXPECTED[where], `${where}, to begin with`);
      await hear(f, setup);
      assert.deepEqual(places(f, I[kept]), EXPECTED[where], where);
      if (kept !== handed) assert.deepEqual(places(f, I[handed]), [0, 0, 0, 0], `${where}: no other`);
    });
  });
}
