// From server/: node --test tests/grim-tales-beanstalk-multiloc.test.cjs (after yarn build).
// The beanstalk by Taverley is the map's own multiloc 24884 (#8318): clicked and used here with the real
// plugins, map and players. Quest stages are supplied; not a playthrough or a client check.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Runtime = require('../plugins/quests/QuestRuntime');

const STALK = 24884;
const SIGNPOST = 15522;
const STAGE = { BEANS: 7, PLANTED: 8, GROWN: 9, GOBLIN_GIVEN: 11, SHRUNK: 12, CUT: 13, COMPLETE: 14 };
let core, quest, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  core.RegionManager.loadMapFiles(2921, 3424);
  quest = Runtime.getRegisteredQuests().find(entry => entry.key === 'grim_tales');
});

const tick = n => { while (n--) core.TaskManager.process(); };

function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session);
  session.setPlayer(p);
  p.setUsername(`grim${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 99, true);
  quest.setStage(p, stage);
  p.moveTo(new core.Location(2921, 3423, 0));
  p.setNeedsPlacement(false);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.World.getPlayers().remove(p); });
  const location = new core.Location(2921, 3424, 0);
  const object = core.MapObjects.get(STALK, location, null);
  assert.ok(object, 'the map has the beanstalk');
  const shown = () => core.ObjectDefinition.forPlayer(STALK, p);
  return {
    p, shown,
    name: () => shown().getName(),
    options: () => (shown().getInteractions() ?? []).filter(Boolean),
    stage: () => quest.getStage(p),
    at: () => { const l = p.getLocation(); return [l.getX(), l.getY(), l.getZ()]; },
    click(option) {
      const clickType = shown().getInteractions().indexOf(option) + 1;
      assert.ok(clickType > 0, `the beanstalk shows ${option}`);
      PM.emitObjectInteraction({ player: p, object, objectId: STALK, definition: shown(), location, clickType, handled: false });
    },
    use(itemId) {
      PM.emitItemOnObject({ player: p, object, objectId: STALK, definition: shown(), location, itemId, handled: false });
    },
  };
}

test('planting, watering, shrinking and chopping all happen on the map\'s own beanstalk', t => {
  const { MAGIC_BEANS, SEED_DIBBER, WATERING_CAN_8_, SHRINK_ME_QUICK, RUNE_AXE, VIAL } = core.ItemIdentifiers;
  const a = actor(t, STAGE.BEANS);
  for (const id of [MAGIC_BEANS, SEED_DIBBER, WATERING_CAN_8_, SHRINK_ME_QUICK, RUNE_AXE]) a.p.getInventory().adds(id, 1);
  assert.equal(a.name(), 'Earth Mound');

  a.use(MAGIC_BEANS);
  assert.deepEqual([a.stage(), a.name()], [STAGE.PLANTED, 'Bean Mound']);
  a.use(WATERING_CAN_8_);
  assert.deepEqual([a.stage(), a.name(), a.options()], [STAGE.GROWN, 'Beanstalk', ['Climb', 'Chop']]);

  a.click('Climb');
  tick(6);
  assert.equal(a.at()[2], 3, 'up in the clouds');

  quest.setStage(a.p, STAGE.GOBLIN_GIVEN);
  a.use(SHRINK_ME_QUICK);
  assert.deepEqual([a.stage(), a.options()], [STAGE.SHRUNK, ['Chop']]);
  assert.deepEqual([SHRINK_ME_QUICK, VIAL].map(id => a.p.getInventory().getAmount(id)), [0, 1], 'the potion leaves its vial');
  a.click('Chop');
  assert.deepEqual([a.stage(), a.name(), a.options()], [STAGE.CUT, 'Beanstump', []]);
});

test('each player has their own beanstalk, and a login shows it as they left it', t => {
  const first = actor(t, STAGE.GROWN);
  const second = actor(t, STAGE.BEANS);
  const done = actor(t, STAGE.COMPLETE);
  assert.deepEqual([first, second, done].map(a => a.name()), ['Beanstalk', 'Earth Mound', 'Beanstump']);
});

test('no second beanstalk stands beside the map\'s, so the signpost next to it stays clear', t => {
  actor(t, STAGE.GROWN);
  for (const [x, y] of [[2920, 3423], [2920, 3424], [2921, 3423]]) {
    const extra = (core.ObjectManager.objectsAt(new core.Location(x, y, 0)) ?? []).filter(object => object.getId() !== SIGNPOST);
    assert.deepEqual(extra.map(object => object.getId()), [], `${x},${y}`);
  }
});

test('climbing down from the clouds lands beside the beanstalk, not inside it', t => {
  const a = actor(t, STAGE.GROWN);
  const CLOUD_STALK = core.ObjectIdentifiers.BEANSTALK_7;
  const location = new core.Location(2148, 5530, 3);
  PM.emitObjectInteraction({ player: a.p, object: new core.GameObject(CLOUD_STALK, location, 10, 0, null), objectId: CLOUD_STALK,
    definition: core.ObjectDefinition.forId(CLOUD_STALK), location, clickType: 1, handled: false });
  tick(4);
  assert.deepEqual(a.at(), [2920, 3426, 0]);
  assert.equal(core.RegionManager.blocked(a.p.getLocation(), null), false);
});

// World 512, rev 243, fa746e61c0834004a78ca44d04ed3a17. The sounds accompany
// the stalk changes. The quest here does not play the intervening camera scenes.
for (const [action, from, to, item, sound, loops] of [
  ['grow', STAGE.PLANTED, STAGE.GROWN, 'WATERING_CAN_8_', 3677, 4], // t11934
  ['shrink', STAGE.GOBLIN_GIVEN, STAGE.SHRUNK, 'SHRINK_ME_QUICK', 3675, 1], // t12305
  ['chop', STAGE.SHRUNK, STAGE.CUT, 'DRAGON_AXE', 3676, 1], // t12350
]) {
  test(`beanstalk ${action} sends one private sound only on success`, t => {
    const { encodeSound } = require('../dist/net/protocol/ClientProtocol');
    const expected = encodeSound(sound, { loops, delay: 0 });
    const a = actor(t, from);
    const observer = actor(t, from);
    function listen(player) {
      const packets = [];
      player.getSession().sendClientPacket = frame => {
        if (frame[0] === expected[0]) packets.push(frame);
        return true;
      };
      return packets;
    }
    const mine = listen(a.p);
    const nearby = listen(observer.p);
    if (action === 'chop') a.click('Chop'); // no axe
    else if (action === 'shrink') a.click('Chop'); // too large
    else a.use(core.ItemIdentifiers.WATERING_CAN); // empty
    assert.equal(a.stage(), from);
    assert.deepEqual(mine, []);
    const id = core.ItemIdentifiers[item];
    a.p.getInventory().adds(id, 1);
    if (action === 'chop') a.click('Chop');
    else a.use(id);
    assert.equal(a.stage(), to);
    assert.deepEqual(mine, [expected]);
    assert.deepEqual(nearby, []);
  });
}
