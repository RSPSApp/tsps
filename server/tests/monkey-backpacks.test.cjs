// Run after `yarn build`: node --test tests/monkey-backpacks.test.cjs
// The Monkey Madness II monkey's own options (plugins/items/MonkeyBackpacks.plugin.js): the lines, laps and forms are the Wiki's,
// Monkey (Monkey Madness II) oldid 15419191 and its transcript, oldid 15004494. Real players and client packets; no client ran.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const MENU_ROWS = (187 << 16) | 3;
const FORMS = ['karamja', 'zombie', 'maniacal', 'skeleton', 'kruk', 'awowogei'];
const LAPS = [100, 250, 500, 1000, 1500, 2000];

let core, api, obj;

before(async () => {
  ({ core, api } = await World.start([[3222, 3222]]));
  obj = (name) => core.CacheDefinitions.getObjId(name);
});
after(() => World.stop());

/** A player with these Ape Atoll laps and a monkey in the first slot, and what the client was sent. */
function owner(t, laps, monkey = 'mm2_monkey') {
  const it = World.player(t, [3222, 3222, 0]);
  it.setAttribute('agility.laps', { 'ape-atoll': laps });
  it.getInventory().setItem(0, new core.Item(obj(monkey), 1));
  it.scripts = [];
  const sender = it.getPacketSender(), script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (...args) => { it.scripts.push(args); return script(...args); };
  return it;
}
const carried = (it) => it.getInventory().getItems()[0]?.getId() ?? -1;
const option = async (it, name) => { await World.clickItem(it, carried(it), name); World.tick(); };
const pick = async (it, row) => { await World.click(it, 187, 3, row); World.tick(); };

test('Lap-count tells the laps, and Transform turns away a player with fewer than 100', async (t) => {
  const it = owner(t, 99);
  await option(it, 'Lap-count');
  assert.equal(it.messages.at(-1), "<col=ff0000>You've completed 99 laps of the Ape Atoll Agility Course.</col>");
  await option(it, 'Transform');
  assert.equal(it.getDialogueManager().getCurrent().getText().replace(/<br>/g, ' '),
    "You need to complete 100 laps of the Ape Atoll agility course to transform your monkey, so far you've completed <col=ef1020>99</col>");
  assert.notEqual(it.getInterfaceId(), 187);
});

test('Transform makes each form from its own laps on, and only that fills the collection log', async (t) => {
  const logged = [];
  api.onCustomEvent('collection-log:obtain', ({ player, itemId }) => logged.push([player.getUsername(), itemId]));
  for (const [row, laps] of LAPS.entries()) {
    const it = owner(t, laps - 1 + (row === 0 ? 1 : 0)), wanted = obj(`mm2_monkey_${FORMS[row]}`);
    await option(it, 'Transform');
    assert.equal(it.getInterfaceId(), 187);
    const menu = it.scripts.findLast(([id]) => id === 217);
    assert.deepEqual(menu.slice(1, 3), ['Select a Monkey Transformation', 'Karamjan monkey|Zombie monkey|Maniacal monkey|Skeleton monkey|Kruk jr|Princely monkey']);
    await pick(it, row);
    if (row > 0) {
      assert.equal(it.messages.at(-1), '<col=ff0000>You need to complete 1 more laps to use this transformation.</col>');
      assert.equal(carried(it), obj('mm2_monkey'));
      it.setAttribute('agility.laps', { 'ape-atoll': laps });
      await option(it, 'Transform');
      await pick(it, row);
    }
    assert.equal(carried(it), wanted, FORMS[row]);
    assert.deepEqual(logged.splice(0), [[it.getUsername(), wanted]]);
  }
});

test('a transformed monkey changes again, and a menu whose monkey is gone changes nothing', async (t) => {
  const it = owner(t, 250, 'mm2_monkey_karamja');
  await option(it, 'Transform');
  await pick(it, 1);
  assert.equal(carried(it), obj('mm2_monkey_zombie'));
  await option(it, 'Transform');
  it.getInventory().setItem(0, new core.Item(core.ItemIdentifiers.COINS, 5));
  await pick(it, 0);
  assert.deepEqual([carried(it), it.getInventory().getAmount(core.ItemIdentifiers.COINS)], [core.ItemIdentifiers.COINS, 5]);
});

test("Release asks with the Wiki's note, and Yes lets it go", async (t) => {
  for (const monkey of ['mm2_monkey', 'mm2_monkey_awowogei']) {
    const it = owner(t, 0, monkey);
    await option(it, 'Release');
    assert.equal(it.scripts.findLast(([id]) => id === 814).at(-1), 'The monkey scampers back to the warmth of its crate.');
    assert.equal(carried(it), obj(monkey), 'not before the answer');
    await World.send(it, { type: 'dialogue_continue', widgetId: 584 << 16, childIndex: 1 });
    World.tick();
    assert.equal(it.getInventory().getFreeSlots(), 28);
  }
});
