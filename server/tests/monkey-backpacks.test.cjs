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
  ({ core, api } = await World.start([[3222, 3222], [2757, 2733]], { questsDone: false }));
  obj = (name) => core.CacheDefinitions.getObjId(name);
});
after(() => World.stop());

/** A player with these Ape Atoll laps and a monkey in the first slot, and what the client was sent. */
function owner(t, laps, monkey = 'mm2_monkey') {
  const it = World.player(t, [3222, 3222, 0]);
  require('../plugins/quests/QuestRuntime').questNamed('Monkey Madness II').setStage(it, 195);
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

// The final vine tree is the real course entry, using canonical quest progress and gameplay objects.
function lapPlayer(t, completed = false, laps = 0) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const it = new Player(null);
  it.setUsername('monkeylaps');
  it.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  it.getPacketSender = () => sender;
  it.setLocation(new core.Location(2757, 2733, 0));
  it.getSkillManager().setMaxLevels(core.Skill.AGILITY, 99, false).setCurrentLevel(core.Skill.AGILITY, 99, false);
  it.setAttribute('greegrees:form', 'small-ninja-monkey');
  it.setAttribute('agility.laps', { 'ape-atoll': laps, gnome: 7 });
  if (completed) require('../plugins/quests/QuestRuntime').questNamed('Monkey Madness II').setStage(it, 195);
  t.after(() => { core.TaskManager.cancelTasks(it); it.setRegistered(false); });
  return it;
}

function finishLap(it, progress = true) {
  const course = require('../plugins/skills/agility/courses/Courses.Agility').COURSES.find(each => each.key === 'ape-atoll');
  const obstacle = course.obstacles.find(each => each.index === course.finalIndex);
  it.setLocation(new core.Location(...obstacle.route));
  if (progress) it.setAttribute('agility.progress', { course: course.key, index: obstacle.index - 1 });
  const object = core.MapObjects.getObjectsAt(new core.Location(2757, 2734, 0)).find(each => each.getId() === obstacle.object);
  assert.ok(object, 'the cache-placed final vine tree');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  assert.equal(PluginManager.emitObjectInteraction({ player: it, object, objectId: object.getId(), location: { x: 2757, y: 2734, z: 0 }, clickType: 1 }), true);
  assert.equal(World.until(() => !it.getAttribute('agility.obstacle'), 25), true, 'the final obstacle lands');
  assert.ok(it.getMovementQueue().constructor.name === 'MovementQueue', 'real movement queue');
}

test('Ape Atoll tracks laps after canonical Monkey Madness II completion', (t) => {
  const it = lapPlayer(t);
  const before = it.getSkillManager().getExperience(core.Skill.AGILITY);
  finishLap(it);
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 0);
  assert.equal(it.getAttribute('agility.laps').gnome, 7);
  assert.ok(it.getSkillManager().getExperience(core.Skill.AGILITY) > before, 'course XP is still awarded');
  const quest = require('../plugins/quests/QuestRuntime').questNamed('Monkey Madness II');
  quest.setStage(it, 195);
  finishLap(it);
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 1);
  finishLap(it, false);
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 1, 'a repeated final obstacle is not a lap');
});

test('Ape Atoll preserves completed saved counters and owned monkey forms', (t) => {
  const it = lapPlayer(t, true, 1500);
  const monkey = obj('mm2_monkey_kruk');
  it.getInventory().setItem(0, new core.Item(monkey, 1));
  finishLap(it);
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 1501);
  assert.equal(it.getInventory().getAmount(monkey), 1);
  api.emitCustomEvent('quest:completed', { player: it, key: 'monkey_madness_ii' });
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 1501, 'completion notification does not reset history');
});


test('Ape Atoll counts after a canonical automatic quest completion', (t) => {
  const it = lapPlayer(t);
  const quest = require('../plugins/quests/QuestRuntime').questNamed('Monkey Madness II');
  assert.equal(quest.complete(it, { experience: false, scroll: false, announce: false }), true);
  assert.equal(quest.isComplete(it), true);
  finishLap(it);
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 1);
  assert.equal(quest.complete(it, { experience: false, scroll: false, announce: false }), false);
  assert.equal(it.getAttribute('agility.laps')['ape-atoll'], 1);
});

test('Ape Atoll leaves existing totals and owned forms intact while the quest is unfinished', (t) => {
  const it = lapPlayer(t, false, 250);
  const monkey = obj('mm2_monkey_zombie');
  it.getInventory().setItem(0, new core.Item(monkey, 1));
  finishLap(it);
  assert.deepEqual(it.getAttribute('agility.laps'), { 'ape-atoll': 250, gnome: 7 });
  assert.equal(it.getInventory().getAmount(monkey), 1);
});
