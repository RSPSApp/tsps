// Run after `yarn build`: node --test tests/tzhaar-cave-escapes.test.cjs
// The Fight Cave lets a player teleport out, so what saves a player by itself has to be kept out of it: the ring of life
// and the Defence and max capes (but for a Hardcore Group Ironman), and the escape crystal's own triggers. Every plugin is
// loaded and World.process() ticks real players.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');

const CENTRE = [2400, 5088], LUMBRIDGE = '3222,3218,0', EXIT = '2438,5168,0', LOW = 5;
const WAVE = 'tzhaar:fight-cave-wave', FIRE_CAPE = 6570, TOKKUL = 6529;
const SAVED = /saves you/;
let core, api, ids;
/** Players on a "Hardcore World", where the crystal works wherever a teleport is allowed. */
const hardcoreWorld = new WeakSet();

before(async () => {
  ({ core, api } = await World.start([CENTRE, [2438, 5168], [3222, 3218]]));
  new NpcDefinitionLoader().load();
  ids = core.ItemIdentifiers;
  api.onCustomEvent('escape-crystal:anywhere', (query) => { if (hardcoreWorld.has(query.player)) query.allowed = true; });
});
after(() => World.stop());

const where = (it) => { const at = it.getLocation(); return [at.getX(), at.getY(), at.getZ()].join(); };
const wearing = (it, name) => it.getEquipment().contains(ids[name]);
const rewards = (it) => [it.getInventory().getAmount(FIRE_CAPE), it.getInventory().getAmount(TOKKUL)];

/** Back in the cave from a save in `wave`. The entry line stays open, so nothing attacks until `begin`. */
function inCave(t, { wave = 30, worn = [], mode } = {}) {
  const it = World.player(t, CENTRE);
  if (mode) api.emitCustomEvent('ironman:set-mode', { player: it, mode });
  for (const name of worn) {
    const slot = name === 'RING_OF_LIFE' ? core.Equipment.RING_SLOT : core.Equipment.CAPE_SLOT;
    it.getEquipment().setItem(slot, new core.Item(ids[name], 1));
  }
  it.setAttribute(WAVE, wave);
  for (const hook of PM.loginHooks.filter((each) => each.pluginName === 'TzhaarFightCaves')) hook.handler({ player: it, username: it.getUsername() });
  PM.emitCustomEvent('player:bootstrap-complete', { player: it });
  World.tick(2);
  const area = it.getPrivateArea();
  assert.equal(area?.pluginName, 'TzhaarFightCaves');
  it.messages.length = 0;
  return { it, area };
}

/** Wave 63 under way; `fall` takes Jad's last hitpoints. */
function withJad(f) {
  f.it.getPacketSender().sendInterfaceRemoval();
  const jad = () => f.area.entities.find((each) => each.isNpc?.() && each.getId() === core.NpcIdentifiers.TZTOK_JAD);
  assert.ok(World.until(jad, 20), 'Jad is there');
  f.fall = () => {
    jad().getCombat().addDamage(f.it, jad().getHitpoints());
    jad().setHitpoints(0);
  };
  return f;
}

/** A hit that leaves the player at LOW Hitpoints. */
function struck(it, from = 30) {
  it.setHitpoints(from);
  it.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(from - LOW, core.HitMask.RED)]);
}

const WORN = [['RING_OF_LIFE'], ['DEFENCE_CAPE'], ['MAX_CAPE'], ['RING_OF_LIFE', 'DEFENCE_CAPE']];

for (const worn of WORN) for (const mode of [undefined, 'hardcore', 'group']) {
  test(`${worn.join(' and ')}, mode ${mode ?? 'none'}: a dangerous hit takes nobody out of the cave`, (t) => {
    const { it, area } = inCave(t, { worn, mode });
    for (let hits = 0; hits < 2; hits++) {
      struck(it);
      World.tick(8);
      assert.ok(it.getHitpoints() <= LOW + 1, 'struck');
      assert.equal(it.getPrivateArea(), area, `still in the cave, not at ${where(it)}`);
      assert.equal(it.isTeleportingReturn(), false);
    }
    assert.equal(it.getAttribute(WAVE), 30);
    assert.deepEqual(worn.map((name) => wearing(it, name)), worn.map(() => true));
    assert.deepEqual(it.messages, [], 'nor is anything said');
  });

  if (!mode) test(`${worn.join(' and ')}, Jad down: the player leaves by the win`, (t) => {
    const f = withJad(inCave(t, { wave: 63, worn })), { it, area } = f;
    f.fall();
    struck(it);
    assert.ok(World.until(() => it.getPrivateArea() !== area, 30), 'paid');
    assert.equal(where(it), EXIT);
    assert.deepEqual(rewards(it), [1, 8032]);
    assert.deepEqual(worn.map((name) => wearing(it, name)), worn.map(() => true));
    assert.ok(!it.messages.some((line) => SAVED.test(line)));
  });
}

for (const worn of WORN) for (const won of [false, true]) {
  test(`${worn.join(' and ')}: a Hardcore Group Ironman is still saved (2 March 2022), Jad down=${won}`, (t) => {
    const f = inCave(t, { wave: won ? 63 : 30, worn, mode: 'group-hardcore' }), { it, area } = f;
    if (won) withJad(f).fall();
    struck(it);
    assert.ok(World.until(() => where(it) === LUMBRIDGE, 8), `out: ${where(it)}`);
    World.tick(2);
    assert.ok(area.isDestroyed());
    assert.equal(it.getAttribute(WAVE), null);
    assert.equal(it.messages.filter((line) => SAVED.test(line)).length, 1);
    // The ring goes first, and alone.
    assert.deepEqual(worn.map((name) => wearing(it, name)), worn.map((name) => name !== 'RING_OF_LIFE'));
    assert.deepEqual(rewards(it), won ? [1, 8032] : [0, 0]);
  });
}

test('outside the cave the ring works as before, also right after a run', (t) => {
  const { it, area } = inCave(t, { worn: ['RING_OF_LIFE'] });
  area.leave(it, false);
  it.moveTo(new core.Location(2438, 5168, 0));
  World.tick();
  struck(it);
  assert.ok(World.until(() => where(it) === LUMBRIDGE, 8), where(it));
  assert.equal(wearing(it, 'RING_OF_LIFE'), false);
});

for (const world of ['Hardcore World', 'ordinary world']) for (const setting of ['afk', 'ring']) {
  test(`${world}: the escape crystal's ${setting} trigger stays silent in the cave, and its Teleport option is a choice`, async (t) => {
    const { it, area } = inCave(t);
    if (world === 'Hardcore World') hardcoreWorld.add(it);
    const crystal = require('../plugins/items/escapecrystal/Common.EscapeCrystal').crystalId();
    it.setAttribute(`tob:crystal-${setting}`, true);
    if (setting === 'ring') it.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(crystal, 1));
    else it.getInventory().adds(crystal, 1);
    it.lastInputCycle = -1000;
    struck(it);
    World.tick(8);
    assert.equal(it.getPrivateArea(), area, `still in the cave, not at ${where(it)}`);
    assert.equal(it.getInventory().contains(crystal) || it.getEquipment().contains(crystal), true);
    assert.deepEqual(it.messages, []);
    if (setting === 'ring') return;
    it.setHitpoints(99);
    it.getPacketSender().sendInterfaceRemoval();
    await World.clickItem(it, crystal, 'Teleport');
    World.tick(3);
    const out = world === 'Hardcore World';
    assert.equal(it.getPrivateArea() !== area, out);
    assert.equal(it.getInventory().contains(crystal), !out);
  });
}
