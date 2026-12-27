// Run after `yarn build`: node --test tests/final-dawn-temple-patrol.test.cjs
// The guard of the temple's basement corridor (plugins/quests/quests/TheFinalDawn.Quest.js) against rsprox 3128 (ticks 377-617)
// and 1162 (ticks 8103-8321). Real cache, every plugin loaded, a real Player registered in the World, and World.process() ticks;
// what the player is sent is read from the World's own list of the NPCs in view. The transport is stubbed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');

process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const GUARD = 14266;
const STAGE_SERMON = 4;
const HIDDEN = [1695, 9703, 0]; // a side alcove, out of his sight
const SENT_BACK = [1679, 9698];

let core, quest;
let nextIndex = 9700;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1695, 9706);
  quest = require('../plugins/quests/QuestRuntime').questNamed('The Final Dawn');
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t) {
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex?.(nextIndex);
  player.setUsername(`fdpatrol${nextIndex++}`);
  player.setAttribute('bot-skip-persistence', true);
  for (const skill of core.Skill.values()) player.getSkillManager().setCurrentLevels(skill, 99).setMaxLevel(skill, 99);
  player.setHitpoints(99);
  quest.setStage(player, STAGE_SERMON);
  player.setLocation(new core.Location(...HIDDEN));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    for (const npc of [...core.World.getNpcs()]) if (npc?.getId?.() === GUARD) core.World.getNpcs().remove(npc);
    core.World.process();
  });
  const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
  /** The guard's tile as the player's client has it after each of `n` ticks; null while he is not in view. */
  const watch = (n) => Array.from({ length: n }, () => {
    core.World.process();
    const guard = player.getLocalNpcs().find((npc) => npc.getId() === GUARD);
    return guard ? tileOf(guard) : null;
  });
  return { player, tileOf, watch };
}

test('the player sees him walk the corridor, a tile a tick, with a rest at each end, as captured', (t) => {
  const { player, tileOf, watch } = fixture(t);
  const seen = watch(110);
  const first = seen.findIndex(Boolean);
  assert.ok(first >= 0 && first < 5, `in view from the start, not after ${first}`);
  assert.deepEqual(seen.slice(first).filter((tile) => !tile), [], 'never out of view on the way');
  assert.ok(seen.slice(first).every(([, y]) => y === 9706));
  const xs = seen.slice(first).map(([x]) => x);
  assert.ok(xs.every((x, i) => i === 0 || Math.abs(x - xs[i - 1]) <= 1), 'he walks');
  // 1162: on 1703 at tick 8122, a step west at 8126, on 1684 at 8147, a step east at 8151.
  const reached = xs.indexOf(1703);
  const west = [1703, 1703, 1703, 1703, ...Array.from({ length: 19 }, (_, i) => 1702 - i), 1684, 1684, 1684, 1685];
  assert.deepEqual(xs.slice(reached, reached + west.length), west);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [1684, 1703]);
  assert.deepEqual(tileOf(player), HIDDEN.slice(0, 2), 'nobody in the alcove is thrown out');
});

test('he throws out who he meets, and stands a moment before he goes on (3128 tick 401, 1162 tick 8127)', (t) => {
  const { player, tileOf, watch } = fixture(t);
  const messages = [];
  t.mock.method(player, 'sendMessage', (text) => messages.push(text));
  watch(3);
  player.moveTo(new core.Location(1692, 9706, 0));
  const seen = [];
  for (let i = 0; i < 30 && !messages.length; i++) seen.push(...watch(1));
  assert.deepEqual(messages, ['A guard spots you in a restricted area and kicks you out.']);
  const after = [seen.at(-1), ...watch(4)];
  assert.deepEqual(tileOf(player), SENT_BACK);
  assert.ok(after.every(Boolean), 'still in view from where the player is put');
  const [met] = after[0];
  assert.deepEqual(after.map(([x]) => x - met), [0, 0, 0, 1, 2], 'three ticks on his tile, then on east');
});

test('in robes in the basement, gear stays off with the captured line (1162 ticks 8386-8389)', (t) => {
  const { player } = fixture(t);
  const messages = [];
  t.mock.method(player, 'sendMessage', (text) => messages.push(text));
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  const wear = (id) => {
    player.getInventory().adds(id, 1);
    EquipPacketListener.equip(player, id, player.getInventory().getSlotForItemId(id), core.Inventory.INTERFACE_ID);
    return player.getEquipment().getAmount(id) > 0;
  };
  assert.equal(wear(1153), true, 'no robes, no rule'); // iron full helm
  assert.equal(wear(29870), true); // Emissary robe top
  assert.equal(wear(29872), true); // Emissary robe bottom
  assert.equal(wear(1115), false, 'the platebody stays in the pack'); // iron platebody
  assert.equal(wear(1067), false); // iron platelegs
  assert.deepEqual(messages, Array(2).fill("You should leave your robes on while you're in the temple."));
  assert.equal(player.getEquipment().getAmount(29870), 1, 'the robe top is still worn');

  player.moveTo(new core.Location(1697, 3140, 0)); // 1162 tick 8408: out of the temple the gear goes on (8415-8417)
  assert.equal(wear(1115), true);
  assert.equal(messages.length, 2);
});

test('in robes in the basement, the robe pieces go on and the robes stay on (Wiki: unable to unequip your robes)', (t) => {
  const { player } = fixture(t);
  const messages = [];
  t.mock.method(player, 'sendMessage', (text) => messages.push(text));
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  const wear = (id) => {
    player.getInventory().adds(id, 1);
    EquipPacketListener.equip(player, id, player.getInventory().getSlotForItemId(id), core.Inventory.INTERFACE_ID);
    return player.getEquipment().getAmount(id) > 0;
  };
  const wornSlot = (id) => player.getEquipment().getItems().findIndex((item) => item?.getId() === id);
  assert.equal(wear(29870), true); // Emissary robe top
  assert.equal(wear(29872), true); // Emissary robe bottom
  assert.equal(wear(29868), true, 'the hood goes back on'); // Emissary hood
  assert.equal(wear(1153), false, 'an iron helm is still refused'); // iron full helm
  assert.equal(EquipPacketListener.unequip(player, wornSlot(29870)), false);
  assert.equal(player.getEquipment().getAmount(29870), 1, 'the robe top stays on');
  assert.deepEqual(messages, Array(2).fill("You should leave your robes on while you're in the temple."));
});
