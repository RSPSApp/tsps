// Run after `yarn build`: node --test tests/enakhras-lament-npcs.test.cjs
//
// Who stands where in Enakhra's temple, as public recordings on normal worlds show them
// (docs/quests/enakhras-lament/README.md lists them). The world's own spawn rows, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const LAZIM = 3580, PENTYN = 3568, BONEGUARD = 3570, BONES = 3571, ICE = 3573, FURNACE = 3574, ENAKHRA = 3575, BIG_BONEGUARD = 3577, AKTHANAKOS = 3578;
const BITS = 'quest.enakhras_lament.bits', ICE_DONE = 1 << 16, SMOKE_DONE = 1 << 13, FREED = 1 << 29;
const at = { pentyn: [PENTYN, 3091, 9324, 1], ice: [ICE, 3091, 9307, 1], furnace: [FURNACE, 3115, 9323, 1], enakhra: [ENAKHRA, 3104, 9286, 1],
  guard: [BONEGUARD, 3104, 9307, 2], bones: [BONES, 3104, 9307, 2], big: [BIG_BONEGUARD, 3104, 9296, 1], freed: [AKTHANAKOS, 3105, 9297, 1] };
const LAZIMS = [[LAZIM, 3191, 2926, 0], [LAZIM, 3127, 9325, 0], [LAZIM, 3102, 9311, 1], [LAZIM, 3108, 9320, 2]];

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3104, 9312], [3128, 9326], [3191, 2925]], { definitions: true });
  temple.spawnTemple();
});
after(() => h.teardown());

const sorted = (list) => [...list].sort((a, b) => a[0] - b[0]);
const actor = (t, stage, bits = 0) => h.actor(t, { stage, at: [3104, 9311, 1], attributes: { [BITS]: bits } });

test('Lazim waits by the statue, beside its wreck, at the pedestal, then on the top floor', (t) => {
  // 545344de: 3435, 3442, 3949, 4147; 7471478c: 4217, 4224, 4866, 5181. The top floor's tile is the world's own row.
  for (const [stage, place] of [[0, 0], [9, 0], [10, 1], [14, 1], [15, 2], [17, 2], [18, 3], [19, 3], [20, 3]]) {
    const f = actor(t, stage);
    assert.deepEqual(temple.seen(f).filter(([id]) => id === LAZIM), [LAZIMS[place]], `stage ${stage}`);
  }
});

test('each of the temple\'s others stands once, on the recorded tile, in the form of the player\'s own quest', (t) => {
  const expected = [
    [14, 0, [at.pentyn, at.guard, at.ice, at.furnace, at.enakhra, at.big]],
    [15, ICE_DONE | SMOKE_DONE, [at.pentyn, at.guard, at.enakhra, at.big]],
    [17, ICE_DONE | SMOKE_DONE, [at.pentyn, at.bones, at.enakhra, at.big]],
    [19, ICE_DONE | SMOKE_DONE | FREED, [at.pentyn, at.bones, at.enakhra, at.freed]],
    [20, ICE_DONE | SMOKE_DONE | FREED, [at.pentyn, at.bones]],
  ];
  const players = expected.map(([stage, bits]) => actor(t, stage, bits));
  expected.forEach(([stage, , list], i) => {
    assert.deepEqual(temple.seen(players[i]).filter(([id]) => id !== LAZIM), sorted(list), `stage ${stage}`);
  });
  assert.equal([...h.core.World.getNpcs()].filter((npc) => npc.getOwner?.()).length, 0, 'the quest spawns none of its own');
});

test('none of them wanders off its tile', () => {
  const rows = require('../data/definitions/npc-spawns.json').filter(({ id }) => [6144, 6145, 6146, 6147, 6148, 6150, 6151, 6152, 6153, 12396].includes(id));
  assert.deepEqual(rows.map(({ id, wanderRadius }) => [id, wanderRadius]).sort(), [6144, 6145, 6146, 6147, 6148, 6150, 6151, 6152, 6153, 12396].map((id) => [id, 0]).sort());
});

test('a talk with the second boneguard and with Lazim at the pedestal starts from the world\'s NPC', async (t) => {
  const guard = h.actor(t, { stage: 17, at: [3103, 9296, 1] });
  await h.talk(guard, temple.shownAs(guard, BIG_BONEGUARD));
  assert.equal(h.shown(guard)?.text, 'Leave this place, before I am forced to attack!');
  const lazim = h.actor(t, { stage: 15, at: [3102, 9310, 1] });
  await h.talk(lazim, temple.shownAs(lazim, LAZIM));
  assert.equal(h.shown(lazim)?.text, 'Well done unlocking those doors, adventurer. Did you have any problems?');
});

/** Casts a spell on the world's NPC that shows this form, by packet. */
async function cast(t, name, form, { stage, at: tile }) {
  const { AccuracyFormulasDpsCalc, CacheDefinitions, CombatSpells, Skill } = h.core;
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => true); // the dice only
  const f = h.actor(t, { stage, at: tile });
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevels(Skill.MAGIC, 99, false);
  const widget = CacheDefinitions.getSpellByName(name);
  for (const rune of CombatSpells.getCombatSpellByName(name).itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: 'spell_on_npc', targetIndex: temple.shownAs(f, form).getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  return f;
}
const tileOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

test('a fire spell reaches the ice from the east, over the fountain it covers (7471478c 5035)', async (t) => {
  const f = await cast(t, 'Fire Bolt', ICE, { stage: 15, at: [3100, 9308, 1] });
  h.ticks(f, 8);
  assert.equal(f.player.getPacketSender().getVarbit(1577), 1);
  assert.deepEqual(tileOf(f), [3100, 9308], 'cast from where they stood');
});

test('from further off the walk ends on the first tile the ice is in reach of, not beside it', async (t) => {
  const f = await cast(t, 'Fire Bolt', ICE, { stage: 15, at: [3103, 9308, 1] });
  for (let i = 0; i < 20 && !f.player.getPacketSender().getVarbit(1577); i++) h.tick(f);
  assert.equal(f.player.getPacketSender().getVarbit(1577), 1);
  assert.deepEqual(tileOf(f), [3101, 9308], 'ten tiles from it');
  h.ticks(f, 4);
  assert.deepEqual(tileOf(f), [3101, 9308]);
});

test('an NPC is as large as the form the player sees', (t) => {
  const f = actor(t, 16);
  const guard = temple.shownAs(f, BONEGUARD);
  assert.deepEqual([guard.getSize(), guard.getCurrentDefinition(f.player).getSize()], [1, 2]);
  assert.equal(guard.getCurrentDefinition(actor(t, 17).player).getSize(), h.core.NpcDefinition.forId(BONES).getSize());
});
