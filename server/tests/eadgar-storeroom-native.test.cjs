// From server/: node --test tests/eadgar-storeroom-native.test.cjs
// Eadgar's Ruse: the storeroom guards, the kitchen drawers, the troll thistle and the hatch,
// on the real map, plugins and packets. Ids and timing: RSProx recording 105679 (rev 241, a live
// run); loops, sight and damage: LostCityRS/Content quest_eadgar.
const assert = require('node:assert/strict');
const { before, after, test, mock } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const spawns = require('../data/definitions/npc-spawns.json');
const storeroom = require('../plugins/quests/eadgarsruse/Storeroom.EadgarsRuse')._test;

const GOUTWEED = 3261;
const STOREROOM_KEY = 3269;
const CRATE = [2857, 10074];
const NEXT_TO_CRATE = [2858, 10074];
const DRAWERS = [2852, 10049]; // level 1, as recorded

before(async () => {
  h.key = 'eadgars_ruse';
  const wc = require('../dist/game/definition/WorldDefinition');
  const read = wc.readWorldConfig;
  const patch = mock.method(wc, 'readWorldConfig', (...args) => {
    const c = read(...args);
    return { ...c, plugins: { ...c.plugins, WorldAdmin: false } };
  });
  try {
    await h.setup([[2857, 10074], [2852, 10049], [2891, 3676], [2611, 3287]]);
  } finally {
    patch.mock.restore();
  }
});
after(() => h.teardown());

const tile = (x, y, z = 0) => new h.core.Location(x, y, z);
const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

test('each patrolling guard spawns on its LostCity loop, and every leg is walkable on the real map', () => {
  for (const [id, tiles] of Object.entries(storeroom.PATROLS)) {
    const placed = spawns.filter((spawn) => spawn.id === Number(id));
    assert.equal(placed.length, 1, `${id}: one spawn`);
    assert.ok(tiles.some(([x, y]) => x === placed[0].x && y === placed[0].y), `${id}: spawn on its loop`);
    tiles.forEach(([x, y], index) => {
      const [nx, ny] = tiles[(index + 1) % tiles.length];
      let [cx, cy] = [x, y];
      while (cx !== nx || cy !== ny) {
        const step = [Math.sign(nx - cx), Math.sign(ny - cy)];
        assert.equal(h.core.RegionManager.canMovestart(tile(cx, cy), tile(cx + step[0], cy + step[1]), 1, 1, null), true,
          `${id}: ${cx},${cy} toward ${nx},${ny}`);
        cx += step[0];
        cy += step[1];
      }
      assert.ok(storeroom.inStoreroom(tile(x, y)), `${id}: ${x},${y} in the storeroom area`);
    });
  }
  assert.ok(storeroom.inStoreroom(tile(...storeroom.WAKE_TILE)), 'the wake-up tile');
});

test('a patrolling guard sees its own tile and up to two tiles toward its next corner', () => {
  assert.deepEqual(storeroom.sightTiles([2850, 10092], [2859, 10092]), [[2850, 10092], [2851, 10092], [2852, 10092]]);
  assert.deepEqual(storeroom.sightTiles([2858, 10092], [2859, 10092]), [[2858, 10092], [2859, 10092]], 'one short of the corner');
  assert.deepEqual(storeroom.sightTiles([2863, 10080], [2860, 10077]), [[2863, 10080], [2862, 10079], [2861, 10078]], 'diagonal leg');
});

function actor(t, stage, at, items = [], z = 0) {
  const f = h.actor(t, { at: [...at, z], stage, done: [], items });
  return f;
}

test('goutweed comes in an item box; once it is closed the sleeping guard knocks the player out to the door', async (t) => {
  const f = actor(t, 100, NEXT_TO_CRATE);
  const guard = h.spawn(f, 4156, [2857, 10075, 0]);
  t.after(() => guard.getArea?.()?.leave?.(guard, false));
  const hp = f.player.getSkillManager().getCurrentLevel(h.core.Skill.HITPOINTS);
  await h.clickObject(f, 3822, CRATE);
  assert.equal(f.player.getInventory().getAmount(GOUTWEED), 1);
  assert.deepEqual(h.shown(f), { who: 'ItemStatementDialogue', text: "You've found some goutweed!", npcId: undefined });
  h.ticks(f, 5);
  assert.deepEqual(where(f.player), NEXT_TO_CRATE, 'the guard waits while the box is open');
  await h.continueLine(f);
  h.ticks(f, 8);
  assert.deepEqual(where(f.player), storeroom.WAKE_TILE, 'woken by the storeroom door');
  const lost = hp - f.player.getSkillManager().getCurrentLevel(h.core.Skill.HITPOINTS);
  assert.ok(lost >= 0 && lost <= 6, `0-6 damage, took ${lost}`);
  assert.equal(f.player.getInventory().getAmount(GOUTWEED), 1, 'the goutweed is kept');
});

test('with the sleeping guard gone the goutweed is taken unseen', async (t) => {
  const f = actor(t, 100, NEXT_TO_CRATE);
  await h.clickObject(f, 3822, CRATE);
  await h.continueLine(f);
  h.ticks(f, 8);
  assert.deepEqual(where(f.player), NEXT_TO_CRATE);
});

test('the kitchen drawers open, and only the open drawers\' Search finds the key, at stage 90 only', async (t) => {
  for (const [stage, keys] of [[87, 0], [90, 1], [100, 0]]) {
    const f = actor(t, stage, [2852, 10050], [], 1);
    const before = h.core.MapObjects.get(3816, tile(...DRAWERS, 1), null);
    assert.ok(before, 'fixture: the closed drawers');
    await h.clickObject(f, 3816, DRAWERS, 1);
    h.ticks(f, 4);
    assert.equal(f.player.getInventory().getAmount(STOREROOM_KEY), 0, `stage ${stage}: opening finds nothing`);
    assert.ok(h.core.MapObjects.get(3817, tile(...DRAWERS, 1), null), `stage ${stage}: drawers open`);
    await h.clickObject(f, 3817, DRAWERS, 2);
    h.ticks(f, 2);
    assert.equal(f.player.getInventory().getAmount(STOREROOM_KEY), keys, `stage ${stage}`);
    await h.clickObject(f, 3817, DRAWERS, 1);
    h.ticks(f, 4);
    assert.ok(h.core.MapObjects.get(3816, tile(...DRAWERS, 1), null), `stage ${stage}: drawers shut again`);
  }
});

test('picking the troll thistle moves it to another grass patch', async (t) => {
  const f = actor(t, 80, [2890, 3676]);
  const thistle = h.spawn(f, 4767, [2891, 3676, 0]);
  await h.talk(f, thistle);
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(3262), 1);
  assert.notDeepEqual(where(thistle), [2891, 3676]);
  const patches = [[2883, 3670], [2887, 3675], [2892, 3686], [2902, 3674]];
  assert.ok(patches.some(([x, y]) => x === where(thistle)[0] && y === where(thistle)[1]), JSON.stringify(where(thistle)));
});

test('alco-chunks are kept when the parrot has already been to Eadgar', async (t) => {
  const ALCO = 3270;
  const f = actor(t, 60, [2610, 3287], [ALCO]); // the recorded tile
  await h.dispatch(f, { type: 'item_on_object', objectId: 4043, x: 2611, y: 3287, itemId: ALCO, slot: 0, widgetId: (149 << 16) });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? '', /flew off/, 'the hatch answered');
  assert.equal(f.player.getInventory().getAmount(ALCO), 1);
  assert.equal(f.player.getInventory().getAmount(3266), 0, 'no second parrot');
});

test('the storeroom door stays locked without the key, and the key opens it at stage 90', async (t) => {
  const DOOR = [2869, 10085];
  const locked = actor(t, 90, [2869, 10084]);
  const messages = [];
  const send = locked.player.sendMessage.bind(locked.player);
  locked.player.sendMessage = (m) => { messages.push(m); return send(m); };
  await h.clickObject(locked, 3810, DOOR);
  h.ticks(locked, 3);
  assert.ok(messages.includes('You need to find the right key to open this door.'), JSON.stringify(messages));
  assert.equal(h.stage(locked), 90);

  const f = actor(t, 90, [2869, 10084], [STOREROOM_KEY]);
  const said = [];
  const sendF = f.player.sendMessage.bind(f.player);
  f.player.sendMessage = (m) => { said.push(m); return sendF(m); };
  await h.clickObject(f, 3810, DOOR);
  h.ticks(f, 3);
  assert.ok(said.includes('You unlock the door.'), JSON.stringify(said));
  assert.equal(h.stage(f), 100);
  assert.equal(f.player.getInventory().getAmount(STOREROOM_KEY), 0, 'the key is used up');
  assert.equal(f.player.getLocation().getY(), 10085, 'the opener was walked through the doorway');
  h.ticks(f, 4);
  assert.notEqual(h.core.MapObjects.get(3810, tile(...DOOR), null), null, 'the door shut again behind them');

  // From inside the lock never applies: a player below stage 100 is let out.
  const inside = actor(t, 0, [2869, 10085]);
  const heard = [];
  const sendI = inside.player.sendMessage.bind(inside.player);
  inside.player.sendMessage = (m) => { heard.push(m); return sendI(m); };
  await h.clickObject(inside, 3810, DOOR);
  h.ticks(inside, 3);
  assert.ok(!heard.includes('You need to find the right key to open this door.'), JSON.stringify(heard));
  assert.equal(inside.player.getLocation().getY(), 10084, 'the player inside walked out');
});
