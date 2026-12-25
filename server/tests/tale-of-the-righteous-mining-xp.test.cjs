// Run after `yarn build`: node --test tests/tale-of-the-righteous-mining-xp.test.cjs
// Wiki (Tale of the Righteous, Rewards): 1,500 Mining experience. Neither the scroll nor the completion had it. Real engine:
// every plugin loaded, a real Player, the quest's own completion.
const assert = require("node:assert/strict");
const path = require("node:path");
const {
  before,
  after,
  test
} = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const {
  CachePipeline
} = require("../dist/game/cache/CachePipeline");
const {
  PluginManager: PM
} = require("../dist/plugins/PluginManager");
const {
  Player
} = require("../dist/game/entity/impl/player/Player");
const {
  PlayerSession
} = require("../dist/net/PlayerSession");
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const at of [[1213, 3560], [1168, 9972], [1200, 9959], [1171, 9950]]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
/** The altar's last line, which the stage comes with; tale-of-the-righteous-stages.test.cjs plays the whole scene. */
function inspectAltar(player) {
  const line = { player, npcId: core.NpcIdentifiers.MYSTERIOUS_VOICE, text: "Oh well, I may as well go and tell Historian Duffy what I've found." };
  PM.emitCustomEvent('npc-dialogue:line', line);
  line.before();
}

test("completing Tale of the Righteous pays its 1,500 Mining XP", t => {
  const channel = {
    kind: "test",
    remoteAddress: "127.0.0.1",
    isOpen: () => true,
    send: () => true,
    close() {},
    onData() {},
    onError() {},
    onClose() {}
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9501);
  p.setUsername("righteous9501");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  const before = p.getSkillManager().getExperience(core.Skill.MINING);
  assert.equal(require("../plugins/quests/QuestRuntime").questNamed("Tale of the Righteous").complete(p), true);
  assert.equal(p.getSkillManager().getExperience(core.Skill.MINING) - before, 1500);
});
const {
  ClientConnection
} = require('../dist/net/NetworkBuilder');
const quest = () => require('../plugins/quests/QuestRuntime').questNamed('Tale of the Righteous');
const pos = p => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const SURFACE = [1214, 3557, 0],
  LANDING = [1169, 9973, 0];
let serial = 0;
function actor(t, stage = 9) {
  const ch = {
    kind: 'test',
    remoteAddress: '127.0.0.1',
    isOpen: () => true,
    send: () => true,
    close() {},
    onData() {},
    onError() {},
    onClose() {}
  };
  const session = new PlayerSession(ch),
    p = new Player(session),
    c = new ClientConnection(ch);
  session.setPlayer(p);
  session.setTurnPacketProcessor(() => c.processTurnPackets());
  c.player = p;
  p.setUsername('gate' + ++serial);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(...SURFACE));
  core.World.getPlayers().add(p);
  p.setRegistered(true);
  p.setNeedsPlacement(false);
  quest().setStage(p, stage);
  for (const [skill, level] of [[core.Skill.MINING, 10], [core.Skill.STRENGTH, 16], [core.Skill.HITPOINTS, 99], [core.Skill.DEFENCE, 99]]) p.getSkillManager().setMaxLevel(skill, level).setCurrentLevel(skill, level);
  t.after(() => {
    PM.emitPlayerLogout({
      player: p,
      username: p.getUsername()
    });
    p.setRegistered(false);
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
  });
  return {
    p,
    c
  };
}
function ticks(n = 1) {
  for (let i = 0; i < n; i++) core.World.process();
}
async function click(f, id, x, y, n = 40) {
  await f.c.dispatch([{
    type: 'object_option',
    id,
    x,
    y,
    clickType: 1
  }]);
  ticks(n);
}
async function enter(f) {
  await click(f, 32502, 1214, 3558, 12);
  await f.c.dispatch([{ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 }]); // "Yes."
  ticks(3);
  assert.deepEqual(pos(f.p), LANDING);
}
async function exit(f) {
  await click(f, 31967, 1168, 9973, 65);
  assert.deepEqual(pos(f.p), SURFACE);
}
const rock = (f, id) => core.MapObjects.get(id, new core.Location(...(id === 32503 ? [1180, 9972, 0] : [1200, 9959, 0])), f.p.getPrivateArea());
const lizard = f => [...core.World.getNpcs()].find(n => n?.getId() === 8000 && n.getOwner() === f.p);
const tool = f => f.p.getInventory().add(new core.Item(1265, 1));
async function mine(f) {
  await click(f, 32503, 1180, 9972);
}
async function push(f) {
  await click(f, 32504, 1200, 9959, 65);
}
async function walk(f, x, y) {
  f.p.getMovementQueue().requestWalk(new core.Location(x, y, 0), false);
  ticks(60);
  assert.deepEqual(pos(f.p), [x, y, 0]);
}
async function drop(f, id) {
  const slot = f.p.getInventory().getItems().findIndex(i => i?.getId() === id);
  await f.c.dispatch([{
    type: 'inventory_action',
    slot,
    itemId: id,
    widgetId: 3214,
    option: 'Drop'
  }]);
  ticks(2);
}
async function take(f, g) {
  const at = g.getPosition();
  await f.c.dispatch([{
    type: 'ground_item_action',
    itemId: g.getItem().getId(),
    x: at.getX(),
    y: at.getY(),
    option: 'Take'
  }]);
  ticks(65);
}
const owned = f => core.ItemOnGroundManager.ownedBy(f.p.getUsername());
function relog(f) {
  PM.emitPlayerLogout({
    player: f.p,
    username: f.p.getUsername()
  });
  core.World.getPlayers().remove(f.p);
  // A login builds a new Player, and the world no longer runs one that has left it (hasLeftWorld); the test keeps this
  // one, so it is made a player of the world again.
  f.p.leftWorld = false;
  f.p.loggingOut = false;
  f.p.getCombat().leftWorld = false;
  core.World.getPlayers().add(f.p);
  f.p.setRegistered(true);
  f.p.setNeedsPlacement(false);
  PM.emitPlayerLogin({
    player: f.p,
    username: f.p.getUsername()
  });
  ticks(2);
}
test('ordinary entry creates both clipped private gates and Mine/Push preserve skills and tool', async t => {
  const f = actor(t);
  tool(f);
  await enter(f);
  const area = f.p.getPrivateArea();
  assert.ok(area);
  assert.equal(lizard(f).getPrivateArea(), area);
  assert.ok(rock(f, 32503));
  assert.ok(rock(f, 32504));
  const xp = f.p.getSkillManager().getExperience(core.Skill.MINING);
  await mine(f);
  assert.equal(rock(f, 32503), null);
  assert.ok(rock(f, 32504));
  await push(f);
  assert.equal(rock(f, 32504), null);
  await walk(f, 1188, 9955);
  assert.equal(f.p.getInventory().getAmount(1265), 1);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.MINING), xp);
  assert.equal(quest().getStage(f.p), 9);
});
// Recordings 243/923028 (ticks 2957-2961, 2983) and 243/923982 (10294-10298, 10357).
test('Mine swings for 4 busy ticks before the blockage goes; Push plays human_push at once', async t => {
  const f = actor(t);
  tool(f);
  await enter(f);
  const log = [];
  let tick = 0;
  const sender = f.p.getPacketSender();
  const busy = core.CacheDefinitions.getVarbitId('busy');
  t.mock.method(sender, 'sendMessage', m => (log.push([tick, 'msg', m]), sender));
  t.mock.method(sender, 'sendSound', id => (log.push([tick, 'sound', id]), sender));
  const sendVarbit = sender.sendVarbit;
  t.mock.method(sender, 'sendVarbit', function (id, value) {
    if (id === busy) log.push([tick, 'busy', value]);
    return sendVarbit.apply(this, arguments);
  });
  t.mock.method(f.p, 'performAnimation', a => log.push([tick, 'anim', a.getId()]));
  const xp = f.p.getSkillManager().getExperience(core.Skill.MINING);
  await f.c.dispatch([{ type: 'object_option', id: 32503, x: 1180, y: 9972, clickType: 1 }]);
  let start = null;
  for (; tick < 40; tick++) {
    core.World.process();
    if (start == null && log.some(e => e[2] === 'You swing your pickaxe at the blockage...')) {
      start = tick;
      assert.ok(rock(f, 32503), 'still there while swinging');
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), true);
    }
  }
  const at = text => log.find(e => e[2] === text)?.[0];
  assert.notEqual(start, null);
  assert.equal(at('...and successfully mine through it.') - start, 4);
  assert.deepEqual(log.filter(e => e[0] === start).map(e => e.slice(1)), [['anim', 625], ['msg', 'You swing your pickaxe at the blockage...'], ['busy', 1]]);
  assert.deepEqual(log.filter(e => e[0] === start + 4).map(e => e.slice(1)), [['busy', 0], ['anim', -1], ['msg', '...and successfully mine through it.'], ['sound', 3600]]);
  assert.equal(log.filter(e => e[0] > start && e[0] < start + 4).length, 0);
  assert.equal(rock(f, 32503), null);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.MINING), xp);
  log.length = 0;
  await push(f);
  assert.deepEqual(log.map(e => e.slice(1)), [['anim', 810], ['msg', 'You push the boulder out of the way.']]);
  assert.equal(rock(f, 32504), null);
});
// 923028 ticks 2983-2991 (also 923982 from 10357, 923341, 921179): the push faces (1201, 9960), adds NPC 8188 on the
// boulder's tile, steps it south one tile a tick for 6 ticks with rumbling (1678) at x+1 of the tile it leaves, and 2
// ticks after the last step removes it and adds loc 32505 at (1200, 9953). The swing faces (1181, 9973).
test('the pushed boulder rolls six tiles south with the rumbling sound and comes to rest as loc 32505', async t => {
  const f = actor(t);
  tool(f);
  await enter(f);
  const faces = [];
  const face = f.p.setPositionToFace.bind(f.p);
  t.mock.method(f.p, 'setPositionToFace', (l, ...r) => { if (l) faces.push([l.getX(), l.getY()]); return face(l, ...r); });
  await mine(f);
  assert.deepEqual(faces.at(-1), [1181, 9973], 'the swing faces one tile in from the origin');
  await walk(f, 1201, 9962);
  const sounds = [];
  const sender = f.p.getPacketSender();
  t.mock.method(sender, 'sendAreaSound', (id, x, y, level, loops, delay, radius) => (sounds.push([id, x, y, radius]), sender));
  await f.c.dispatch([{ type: 'object_option', id: 32504, x: 1200, y: 9959, clickType: 1 }]);
  const boulder = () => [...core.World.getNpcs()].find(n => n?.getId() === 8188 && n.getOwner() === f.p);
  let pushed = -1;
  const path = [];
  for (let tick = 0; tick < 20; tick++) {
    core.World.process();
    if (pushed < 0 && rock(f, 32504) == null) pushed = tick;
    if (pushed >= 0) path.push(boulder() ? boulder().getLocation().getY() : null);
  }
  assert.ok(pushed >= 0, 'pushed');
  assert.deepEqual(faces.at(-1), [1201, 9960], 'the push faces (x+1, y+1) of the origin');
  assert.deepEqual(path.slice(0, 9), [9959, 9958, 9957, 9956, 9955, 9954, 9953, 9953, null]);
  assert.equal(boulder()?.getPrivateArea?.() ?? null, null);
  assert.deepEqual(sounds, [9959, 9958, 9957, 9956, 9955, 9954].map(y => [1678, 1201, y, 6]));
  const rest = core.MapObjects.get(32505, new core.Location(1200, 9953, 0), f.p.getPrivateArea());
  assert.ok(rest, 'loc 32505 rests at (1200, 9953) in the visit');
});
test('a second Mine during the swing is ignored and the player is freed afterwards', async t => {
  const f = actor(t);
  tool(f);
  await enter(f);
  const msgs = [];
  const sender = f.p.getPacketSender();
  t.mock.method(sender, 'sendMessage', m => (msgs.push(m), sender));
  await f.c.dispatch([{ type: 'object_option', id: 32503, x: 1180, y: 9972, clickType: 1 }]);
  for (let i = 0; i < 40 && !msgs.length; i++) core.World.process();
  await f.c.dispatch([{ type: 'object_option', id: 32503, x: 1180, y: 9972, clickType: 1 }]);
  core.TaskManager.cancelTasks(f.p);
  ticks(10);
  assert.deepEqual(msgs, ['You swing your pickaxe at the blockage...', '...and successfully mine through it.']);
  assert.equal(rock(f, 32503), null);
  await walk(f, 1186, 9973);
});
test('base levels and carried or equipped usable pickaxe remain required', async t => {
  const f = actor(t);
  await enter(f);
  await mine(f);
  assert.ok(rock(f, 32503));
  tool(f);
  f.p.getSkillManager().setMaxLevel(core.Skill.MINING, 9).setCurrentLevel(core.Skill.MINING, 10);
  await mine(f);
  assert.ok(rock(f, 32503));
  f.p.getSkillManager().setMaxLevel(core.Skill.MINING, 10);
  f.p.getInventory().delete(1265, 1);
  f.p.getEquipment().setItem(3, new core.Item(1265, 1));
  await mine(f);
  assert.equal(rock(f, 32503), null);
  f.p.getSkillManager().setMaxLevel(core.Skill.STRENGTH, 15).setCurrentLevel(core.Skill.STRENGTH, 16);
  await push(f);
  assert.ok(rock(f, 32504));
  f.p.getSkillManager().setMaxLevel(core.Skill.STRENGTH, 16);
  await push(f);
  assert.equal(rock(f, 32504), null);
});
test('landing relog returns outside and fresh entry retains both required gates', async t => {
  const f = actor(t);
  await enter(f);
  relog(f);
  assert.deepEqual(pos(f.p), SURFACE);
  await enter(f);
  assert.ok(rock(f, 32503));
  assert.ok(rock(f, 32504));
  assert.equal(quest().getStage(f.p), 9);
});
test('landing coin buys shared retrieval only, never a quest actor or progress', async t => {
  const f = actor(t);
  f.p.getInventory().add(new core.Item(995, 1));
  await enter(f);
  await drop(f, 995);
  await exit(f);
  const coin = owned(f).find(g => g.getItem().getId() === 995);
  assert.ok(coin);
  await enter(f);
  assert.equal(f.p.getPrivateArea(), null);
  assert.equal(lizard(f), undefined);
  await click(f, 32507, 1171, 9946, 90);
  assert.equal(lizard(f), undefined);
  assert.equal(quest().getStage(f.p), 9);
  inspectAltar(f.p);
  assert.equal(quest().getStage(f.p), 9);
  await take(f, coin);
  assert.equal(f.p.getInventory().getAmount(995), 1);
  await exit(f);
  await enter(f);
  assert.ok(f.p.getPrivateArea());
  assert.ok(rock(f, 32503));
  assert.ok(rock(f, 32504));
});
test('two active owners and a later visitor cannot clear each other gates', async t => {
  const a = actor(t),
    b = actor(t),
    later = actor(t, 12);
  tool(a);
  await enter(a);
  await enter(b);
  const aa = a.p.getPrivateArea(),
    ba = b.p.getPrivateArea();
  await enter(later);
  assert.ok(rock(a, 32503));
  assert.ok(rock(b, 32503));
  assert.ok(aa);
  assert.ok(ba);
  assert.notEqual(aa, ba);
  assert.equal(later.p.getPrivateArea(), null);
  await mine(a);
  assert.equal(rock(a, 32503), null);
  assert.ok(rock(b, 32503));
  assert.ok(rock(b, 32504));
});
test('private drop drains with owner lifetime and metadata intact and ordinary shared Take works', async t => {
  const f = actor(t);
  tool(f);
  await enter(f);
  await mine(f);
  await walk(f, 1188, 9971);
  await drop(f, 1265);
  const original = owned(f).find(g => g.getItem().getId() === 1265);
  assert.ok(original);
  const age = original.getTick(),
    expiry = original.getDespawnDelay(),
    meta = JSON.stringify(original.getItem().getMeta());
  await exit(f);
  const moved = owned(f).find(g => g.getItem().getId() === 1265);
  assert.ok(moved);
  assert.equal(moved.getPrivateArea(), null);
  assert.deepEqual([moved.getPosition().getX(), moved.getPosition().getY()], [1188, 9971]);
  assert.ok(moved.getTick() >= age);
  assert.equal(moved.getDespawnDelay(), expiry);
  assert.equal(JSON.stringify(moved.getItem().getMeta()), meta);
  await enter(f);
  assert.equal(f.p.getPrivateArea(), null);
  assert.equal(lizard(f), undefined);
  await take(f, moved);
  assert.equal(f.p.getInventory().getAmount(1265), 1);
  await exit(f);
  await enter(f);
  assert.ok(rock(f, 32503));
  assert.ok(rock(f, 32504));
});
test('retrieval walk-past and relog cannot become private quest progress', async t => {
  const f = actor(t);
  f.p.getInventory().add(new core.Item(995, 1));
  await enter(f);
  await drop(f, 995);
  await exit(f);
  await enter(f);
  const g = owned(f).find(g => g.getItem().getId() === 995);
  await take(f, g);
  await walk(f, 1188, 9955);
  relog(f);
  assert.deepEqual(pos(f.p), SURFACE);
  await enter(f);
  assert.ok(rock(f, 32503));
  assert.ok(rock(f, 32504));
});
test('actual NPC death keeps copy and default loot alive until ordinary exit', async t => {
  const f = actor(t);
  tool(f);
  await enter(f);
  await mine(f);
  await push(f);
  const room = f.p.getPrivateArea(),
    npc = lizard(f);
  npc.getCombat().addDamage(f.p, 1000);
  npc.setHitpoints(0);
  ticks(30);
  assert.equal(quest().getStage(f.p), 10);
  assert.equal(f.p.getPrivateArea(), room);
  const loot = owned(f).filter(g => g.getItem().getId() === core.ItemIdentifiers.XERICIAN_FABRIC);
  assert.equal(loot.reduce((sum, g) => sum + g.getItem().getAmount(), 0), 3);
  assert.ok(loot.every(g => g.getPrivateArea() === room));
  inspectAltar(f.p);
  assert.equal(quest().getStage(f.p), 11);
  await exit(f);
  assert.ok(owned(f).some(g => g.getItem().getId() === core.ItemIdentifiers.XERICIAN_FABRIC && g.getPrivateArea() === null));
  assert.equal(room.isDestroyed(), true);
});
for (const mode of ['graves', 'off', 'ultimate']) test(`actual ${mode} death preserves shared drop classification and safe retrieval`, async t => {
  const f = actor(t);
  if (mode === 'ultimate') require('../plugins/modes/ironman/Common.Ironman').setMode(f.p, 'ultimate');
  if (mode === 'off') {
    const api = require('../plugins/world/gravestones/Common.Gravestones').api(),
      original = api.getPluginConfig.bind(api);
    t.mock.method(api, 'getPluginConfig', (key, fallback) => key === 'Gravestones:enabled' ? false : original(key, fallback));
  }
  for (const id of [1265, 1127, 1079, 1163, 385]) f.p.getInventory().add(new core.Item(id, 1));
  await enter(f);
  await mine(f);
  await walk(f, 1188, 9971);
  const room = f.p.getPrivateArea();
  f.p.setHitpoints(0);
  ticks(30);
  assert.equal(room.isDestroyed(), true);
  const state = {
    player: f.p
  };
  PM.emitCustomEvent('gravestones:state', state);
  if (mode === 'graves') {
    assert.ok(state.grave?.items.some(i => i.id === 1265));
    assert.ok(state.grave.location.y < 9000, 'Wiki: new battle grave outside crevice, not an endorsed in-cave tile');
    assert.ok(owned(f).some(g => g.getItem().getId() === 385 && g.getPrivateArea() === null), 'existing supplies stay a shared floor pile');
  } else {
    assert.equal(state.grave, null);
    assert.ok(owned(f).some(g => g.getItem().getId() === 1265 && g.getPrivateArea() === null));
  }
});
test('old interior saves resume outside regardless of which passage was passed', t => {
  for (const at of [[1168, 9972], [1181, 9973], [1188, 9971], [1200, 9962], [1171, 9950]]) {
    const f = actor(t);
    f.p.moveTo(new core.Location(...at, 0));
    PM.emitPlayerLogin({
      player: f.p,
      username: f.p.getUsername()
    });
    ticks(2);
    assert.deepEqual(pos(f.p), SURFACE);
    assert.equal(lizard(f), undefined);
    assert.equal(quest().getStage(f.p), 9);
  }
});
test('legacy shared cave grave remains retrievable without granting a quest visit', async t => {
  const f = actor(t);
  for (const id of [1265, 1127, 1079, 1163]) f.p.getInventory().add(new core.Item(id, 1));
  // A pre-existing shared-world death, not the desired placement for new private battles.
  f.p.moveTo(new core.Location(1188, 9971, 0));
  f.p.setHitpoints(0);
  ticks(30);
  const state = {
    player: f.p
  };
  PM.emitCustomEvent('gravestones:state', state);
  assert.ok(state.grave?.items.some(i => i.id === 1265));
  assert.equal(state.grave.location.y, 9971);
  f.p.moveTo(new core.Location(...SURFACE));
  ticks(2); // Finish ordinary placement before sending the next client action.
  await enter(f);
  assert.equal(f.p.getPrivateArea(), null);
  assert.equal(lizard(f), undefined);
  await walk(f, 1188, 9971);
  const Grave = require('../plugins/world/gravestones/Grave.Gravestones'),
    grave = Grave.npcOf(f.p);
  assert.ok(grave);
  await f.c.dispatch([{
    type: 'npc_option',
    index: grave.getIndex(),
    clickType: 1
  }]);
  ticks(4);
  assert.equal(Grave.isOpen(f.p), true);
  assert.equal(quest().getStage(f.p), 9);
});
test('removed and foreign boulder identities cannot clear another owner gate', async t => {
  const a = actor(t),
    b = actor(t);
  tool(a);
  tool(b);
  await enter(a);
  await enter(b);
  const old = rock(a, 32503),
    foreign = rock(b, 32503);
  await mine(a);
  await mine(a);
  assert.equal(rock(a, 32503), null);
  assert.equal(rock(b, 32503), foreign);
  PM.emitObjectInteraction({
    player: b.p,
    object: old,
    objectId: 32503,
    clickType: 1,
    location: { x: 1180, y: 9972, z: 0 },
    sourceLocation: { x: 1180, y: 9972, z: 0 },
    definition: core.ObjectDefinition.forId(32503),
    option: 'Mine',
    handled: false
  });
  assert.equal(rock(b, 32503), foreign);
  await exit(a);
  assert.ok(rock(b, 32503));
  assert.ok(rock(b, 32504));
});
