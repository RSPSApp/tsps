// From server/: node --test tests/great-brain-robbery-map-objects.test.cjs (after yarn build).
// The statue, the underwater stairs, the library ladder and the ship's locker are the map's own objects: clicked here
// with the real plugins, map and player. Quest stages are supplied; not a playthrough or a client check.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
const Runtime = require('../plugins/quests/QuestRuntime');

const STARTED = 1;
const FIXED = 'quest.great_brain_robbery.stairs-fixed';
const STATUE = [22355, 3795, 2844, 0];
const STAIRS = [22370, 3829, 9254, 1];
const LADDER_UP = [22372, 3831, 9254, 0];
const LADDER_DOWN = [22164, 3819, 2843, 0];
const LOCKER_SHUT = 22298, LOCKER_OPEN = 22299;
const SURGERY_LIST = 15; // Dr Fenkenstrain has asked for the keg, the fuse and the tools
let core, quest, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  for (const [x, y] of [[3795, 2844], [3819, 2843], [3791, 2873], [3785, 9254], [3829, 9254]]) core.RegionManager.loadMapFiles(x, y);
  quest = Runtime.getRegisteredQuests().find(entry => entry.key === 'great_brain_robbery');
});

function actor(t, { stage = STARTED, fixed = false, gear = true } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session);
  session.setPlayer(p);
  p.setUsername(`brain${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  quest.setStage(p, stage);
  if (fixed) p.setAttribute(FIXED, true);
  if (gear) {
    p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.FISHBOWL_HELMET));
    p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(core.ItemIdentifiers.DIVING_APPARATUS));
  }
  p.moveTo(new core.Location(3794, 2844, 0));
  p.setNeedsPlacement(false);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.World.getPlayers().remove(p); });
  const options = ([id]) => core.ObjectDefinition.forPlayer(id, p).getInteractions().filter(Boolean);
  return {
    p, options,
    at: () => { const l = p.getLocation(); return [l.getX(), l.getY(), l.getZ()]; },
    click(spot, option, from) {
      const [id, x, y, z] = spot, location = new core.Location(x, y, z);
      if (from) { p.moveTo(new core.Location(...from)); p.setNeedsPlacement(false); }
      const object = core.MapObjects.get(id, location, null);
      assert.ok(object, `the map has ${id}`);
      const definition = core.ObjectDefinition.forPlayer(id, p);
      const clickType = definition.getInteractions().indexOf(option) + 1;
      assert.ok(clickType > 0, `${id} shows ${option}, not ${definition.getInteractions()}`);
      PM.emitObjectInteraction({ player: p, object, objectId: id, definition, location, clickType, handled: false });
      for (let i = 0; i < 12; i++) core.TaskManager.process();
    },
  };
}
test('pulling the map\'s statue opens the way down, and nothing else stands beside it', t => {
  const a = actor(t);
  assert.deepEqual(a.options(STATUE), ['Pull']);
  const beside = core.ObjectManager.objectsAt(new core.Location(3796, 2845, 0)) ?? [];
  assert.equal(beside.filter(object => object.getOwner?.() === a.p).length, 0, 'the plugin adds no second statue');
  const landing = core.ObjectManager.objectsAt(new core.Location(3785, 9254, 0)) ?? [];
  assert.equal(landing.filter(object => object.getOwner?.() === a.p).length, 0, 'nor stairs at the landing');

  a.click(STATUE, 'Pull', [3794, 2844, 0]);
  assert.deepEqual(a.options(STATUE), ['Climb-down']);
  a.click(STATUE, 'Climb-down');
  assert.deepEqual(a.at(), [3786, 9254, 0]);
});

test('the far stairs need repairing before they can be climbed', t => {
  const a = actor(t);
  assert.deepEqual(a.options(STAIRS), ['Repair', 'Climb']);
  a.click(STAIRS, 'Climb', [3828, 9254, 1]);
  assert.deepEqual(a.at(), [3828, 9254, 1], 'broken stairs lead nowhere');

  const { HAMMER, BRONZE_NAILS, PLANK } = core.ItemIdentifiers;
  a.p.getInventory().adds(HAMMER, 1);
  a.p.getInventory().adds(BRONZE_NAILS, 10);
  a.p.getInventory().adds(PLANK, 4);
  a.click(STAIRS, 'Repair');
  for (let i = 0; i < 20 && a.p.getDialogueManager().isActive(); i++) {
    a.p.getDialogueManager().advance();
    for (let j = 0; j < 5; j++) core.TaskManager.process();
  }
  assert.equal(a.p.getAttribute(FIXED), true);
  assert.equal(a.p.getInventory().getAmount(PLANK), 0);
  assert.deepEqual(a.options(STAIRS), ['Climb']);
  a.click(STAIRS, 'Climb', [3828, 9254, 1]);
  assert.deepEqual(a.at(), [3828, 9254, 0]);
});

test('the ladder at the end of the tunnel leads to the library and back', t => {
  const a = actor(t, { fixed: true });
  a.click(LADDER_UP, 'Climb', [3830, 9254, 0]);
  assert.deepEqual(a.at(), [3818, 2844, 0]);
  a.click(LADDER_DOWN, 'Climb-down');
  assert.deepEqual(a.at(), [3830, 9254, 0]);
});

test('a login shows the statue and stairs as the player left them', t => {
  const later = actor(t, { stage: 10, fixed: true });
  assert.deepEqual(later.options(STATUE), ['Climb-down']);
  assert.deepEqual(later.options(STAIRS), ['Climb']);
  const other = actor(t);
  assert.deepEqual(other.options(STATUE), ['Pull'], 'another player sees their own');
  assert.deepEqual(later.options(STATUE), ['Climb-down']);
});

/** Two players beside the beached ship's locker, sending the client's own click message. */
function atLocker(t) {
  const tile = new core.Location(3791, 2873, 0);
  const visitor = () => {
    const { p } = actor(t, { stage: SURGERY_LIST });
    p.moveTo(new core.Location(3792, 2873, 0));
    p.setNeedsPlacement(false);
    const said = [], sender = p.getPacketSender(), send = sender.sendMessage.bind(sender);
    sender.sendMessage = (text, ...rest) => { said.push(text); return send(text, ...rest); };
    return { p, said, sees: () => [LOCKER_SHUT, LOCKER_OPEN].filter(id => core.MapObjects.getPrivateArea(p, id, tile)) };
  };
  const visitors = [visitor(), visitor()];
  const ticks = count => {
    for (let i = 0; i < count; i++) {
      for (const { p } of visitors) core.TaskManager.processWalkTo(p.getIndex());
      core.TaskManager.process();
    }
  };
  const use = ({ p }, id, option) => { new ObjectActionPacketListener().executeAction(p, id, 3791, 2873, option); ticks(4); };
  const finishTalk = ({ p }) => {
    for (let i = 0; i < 20 && p.getDialogueManager().isActive(); i++) { p.getDialogueManager().advance(); ticks(3); }
  };
  const fuses = ({ p }) => p.getInventory().getAmount(core.ItemIdentifiers.FUSE_2);
  return { visitors, ticks, use, finishTalk, fuses };
}

test('two players each take a fuse from the ship\'s locker, whoever opened it', t => {
  const { visitors: [first, second], use, finishTalk, fuses, ticks } = atLocker(t);
  assert.deepEqual([first.sees(), second.sees()], [[LOCKER_SHUT], [LOCKER_SHUT]]);

  use(first, LOCKER_SHUT, 1);
  assert.deepEqual([first.sees(), second.sees()], [[LOCKER_OPEN], [LOCKER_OPEN]], 'open for both');
  for (const player of [first, second]) {
    use(player, LOCKER_OPEN, 1);
    finishTalk(player);
    assert.equal(fuses(player), 1);
  }

  // rsprox 3032 ticks 6092 and 6098: Close leaves it open.
  use(first, LOCKER_OPEN, 2);
  assert.equal(first.said.at(-1), 'Nothing interesting happens.');
  assert.deepEqual([first.sees(), second.sees()], [[LOCKER_OPEN], [LOCKER_OPEN]]);

  // Ticks 6087 to 6386: it shuts by itself, and the next player can open it again.
  ticks(300);
  assert.deepEqual([first.sees(), second.sees()], [[LOCKER_SHUT], [LOCKER_SHUT]]);
  use(second, LOCKER_SHUT, 1);
  assert.deepEqual([first.sees(), second.sees()], [[LOCKER_OPEN], [LOCKER_OPEN]]);
  ticks(300);
});

for (const [name, carried] of [['the keg taken from the deck', null], ['a deck keg already in the pack', 'KEG']]) {
  test(`${name} blows the monastery door open`, t => {
    const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
    const { ItemOnGround, State } = require('../dist/game/entity/impl/grounditem/ItemOnGround');
    const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
    const { KEG, KEG_2, FUSE_2, TINDERBOX } = core.ItemIdentifiers;
    const { p } = actor(t, { stage: SURGERY_LIST });
    const bag = p.getInventory(), said = [], sender = p.getPacketSender(), send = sender.sendMessage.bind(sender);
    sender.sendMessage = (text, ...rest) => { said.push(text); return send(text, ...rest); };
    const finishTalk = () => {
      for (let i = 0; i < 20; i++) {
        if (p.getDialogueManager().isActive()) p.getDialogueManager().advance();
        for (let j = 0; j < 3; j++) core.TaskManager.process();
      }
    };
    const kegs = () => [bag.getAmount(KEG_2), bag.getAmount(KEG)];
    const tile = new core.Location(3801, 2870, 1);
    const deckKeg = new ItemOnGround(State.SEEN_BY_EVERYONE, undefined, tile, new core.Item(KEG, 1), false, -1, null);
    core.World.getItems().push(deckKeg);
    t.after(() => { const items = core.World.getItems(), at = items.indexOf(deckKeg); if (at >= 0) items.splice(at, 1); });
    const take = () => {
      p.moveTo(tile); p.setNeedsPlacement(false);
      ItemOnGroundManager.pickup(p, deckKeg);
      finishTalk();
    };

    if (carried) bag.adds(core.ItemIdentifiers[carried], 1);
    else take();
    const one = carried ? [0, 1] : [1, 0];
    assert.deepEqual(kegs(), one);
    take();
    assert.deepEqual(kegs(), one, 'no second keg');
    assert.equal(said.at(-1), 'You already have a barrel of gunpowder. You do not need another.');

    bag.adds(FUSE_2, 1); bag.adds(TINDERBOX, 1);
    p.moveTo(new core.Location(3805, 2844, 0)); p.setNeedsPlacement(false);
    UseItemPacketListener.itemOnItem(p, bag.getSlotForItemId(FUSE_2), bag.getSlotForItemId(carried ? KEG : KEG_2));
    finishTalk();
    assert.equal(quest.getStage(p), 16, 'the door is blown open');
    assert.deepEqual([...kegs(), bag.getAmount(FUSE_2)], [0, 0, 0]);
  });
}
