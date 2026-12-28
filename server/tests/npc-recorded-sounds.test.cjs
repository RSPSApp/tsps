// Run after `yarn build`, from server/: node --test tests/npc-recorded-sounds.test.cjs
//
// Every row of scripts/npc-recorded-sounds.json on real engine objects with every plugin loaded: the monster
// plays the recorded sound once on that event. Their sounds may be ones a plugin plays for some other NPC, so
// `mine-npc-combat-sounds.mjs --check-table` does not guard these rows; a plugin that starts playing one for
// the same NPC, on the event itself, doubles it here.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
const { rows } = require('../scripts/npc-recorded-sounds.json');

const HOME = [3222, 3218];
let core;
let next = 1500;

before(async () => {
  const root = path.resolve(__dirname, '..');
  await CachePipeline.initialize(root);
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  await PluginManager.loadFromDirectory(path.join(root, 'plugins'));
});
after(() => PluginManager.emitServerShutdown({}));

/** The private sounds a player hears from one hit on the NPC, one attack by it and its death. */
function fight(npcId) {
  const session = new PlayerSession({
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  });
  session.sendClientPacket = () => true;
  const player = new Player(session);
  player.setIndex(next++);
  player.setUsername('recsnd' + player.getIndex());
  player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(...HOME));
  player.needsPlacement = false;
  let heard = [];
  const sender = player.getPacketSender();
  const send = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => {
    heard.push([id, rest[1] ?? 0]);
    return send(id, ...rest);
  };
  const npc = new core.NPC(npcId, new core.Location(HOME[0] + 1, HOME[1], 0));
  npc.setIndex(next++);
  npc.setRegistered(true);
  npc.setHitpoints(5000);
  const during = (event) => { heard = []; event(); return heard; };
  try {
    return {
      hit: during(() => CombatFactory.executeHit(new PendingHit(player, npc, CombatFactory.MELEE_COMBAT, 0))),
      attack: during(() => {
        // An abyssal demon hit may have teleported itself or the player out of reach.
        player.setLocation(new core.Location(...HOME));
        npc.setLocation(new core.Location(HOME[0] + 1, HOME[1], 0));
        player.needsPlacement = npc.needsPlacement = false;
        npc.getCombat().setTarget(player);
        npc.getCombat().performNewAttack(true);
      }),
      death: during(() => {
        npc.getCombat().addDamage(player, 10);
        new NPCDeathTask(npc, true).execute();
      }),
    };
  } finally {
    npc.setRegistered(false);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(npc.getIndex());
  }
}

test('ice spiders, hobgoblins, crocodiles, jellies and cows are no longer silent (#4745)', () => {
  const ice = fight(10722);
  assert.deepEqual([ice.hit, ice.attack, ice.death], [[[539, 0]], [[537, 0]], [[538, 0]]], 'Wilderness ice spider');
  assert.deepEqual(fight(3286).attack, [[469, 0]], 'hobgoblin');
  assert.deepEqual(fight(4184).attack, [[386, 0]], 'crocodile');
  assert.deepEqual(fight(7277).hit, [[550, 0]], 'Catacombs jelly');
  assert.deepEqual(fight(2790).attack, [[369, 0]], 'cow');
});

test('a smoke devil is heard attacking; no hit or death sound of its own is recorded', () => {
  assert.deepEqual(fight(498), { hit: [], attack: [[272, 0]], death: [] });
});

test('every seagull that fights is heard hitting, being hit and dying (#4745)', () => {
  for (const id of [1338, 1339, 14938]) {
    assert.deepEqual(fight(id), { hit: [[311, 0]], attack: [[309, 0]], death: [[310, 0]] }, `seagull ${id}`);
  }
});

test('abyssal demons are heard dying, the Wilderness Slayer Cave\'s too, the Catacombs one also attacking, the greater one attacking once', () => {
  for (const id of [415, 7241, 7410, 11239]) {
    assert.deepEqual(fight(id), { hit: [[278, 0]], attack: [[276, 0]], death: [[277, 0]] }, `abyssal demon ${id}`);
  }
});

test('every recorded row plays once on its own event with all plugins loaded (#4745)', () => {
  const heard = new Map();
  for (const { npc, name, kind, sound, delay } of rows) {
    if (!heard.has(npc)) heard.set(npc, fight(npc));
    assert.deepEqual(heard.get(npc)[kind], [[sound, delay]], `${npc} ${name} ${kind}`);
  }
});
