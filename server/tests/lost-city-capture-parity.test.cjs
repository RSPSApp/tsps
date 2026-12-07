// Lost City against RSProx captures 105426, 106212, 106217 (full playthroughs) and 3175 (post-quest Shamus).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');

let core, quest, started = false, serial = 0;
const players = [];
const previousBots = process.env.DISABLE_PLAYER_BOTS;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PluginManager.getCoreApi(); core.RegionManager.init();
  new NpcDefinitionLoader().load(); started = true; PluginManager.emitServerStartup({});
  quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().filter((q) => q.key === 'lost_city').at(-1);
  assert.ok(quest);
});

after(() => {
  for (const p of players) {
    try { PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() }); } catch {}
    try { core.TaskManager.cancelTasks(p); } catch {}
    try { if (p.isRegistered()) core.World.getPlayers().remove(p); } catch {}
  }
  if (started) PluginManager.emitServerShutdown({});
  if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = previousBots;
});

function actor(t, at, stage) {
  const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session, new core.Location(at.x, at.y, 0)); session.setPlayer(p);
  p.setUsername(`lostcity${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  t.mock.method(p, 'onAdd', () => {}); t.mock.method(p, 'onRemove', () => {});
  players.push(p); core.World.getPlayers().add(p); p.setAttribute('bot-skip-persistence', true);
  for (const [skill, level] of [[core.Skill.CRAFTING, 40], [core.Skill.WOODCUTTING, 40]]) {
    const sm = p.getSkillManager(); sm.setMaxLevels(skill, level, false);
    sm.setExperience(skill, core.SkillManager.getExperienceForLevel(level)); sm.setCurrentLevel(skill, level, false);
  }
  if (stage) quest.setStage(p, stage);
  const messages = [];
  t.mock.method(p, 'sendMessage', (text) => { messages.push(String(text)); });
  p.getInventory().adds(core.ItemIdentifiers.BRONZE_AXE, 1);
  return { p, messages };
}

function clickLoc(p, id, x, y) {
  const object = core.ObjectManager?.findObject?.(id, new core.Location(x, y, 0))
    ?? new core.GameObject(id, new core.Location(x, y, 0), 10, 0, p.getPrivateArea());
  const event = { player: p, object, objectId: id, location: object.getLocation(), type: 1, clickType: 1, handled: false };
  PluginManager.emitObjectInteraction(event);
  return event;
}

const dialogueTexts = (p) => {
  const current = p.getDialogueManager().getCurrent?.();
  return current ? JSON.stringify(current) : '';
};

test('leprechaun tree: Shamus comes out silently, then "me house" while he is out', (t) => {
  const { p, messages } = actor(t, { x: 3139, y: 3212 }, 1);
  assert.equal(clickLoc(p, 2409, 3138, 3212).handled, true);
  assert.deepEqual(messages, [], 'RSProx 106212: no game message when Shamus appears');
  const shamus = core.World.getNpcs().toArray?.().find?.((n) => n && n.getId?.() === 1162)
    ?? [...core.World.getNpcs()].find((n) => n && n.getId?.() === 1162);
  assert.ok(shamus, 'Shamus spawned');
  assert.equal(shamus.getLocation().getX(), 3139); assert.equal(shamus.getLocation().getY(), 3211);
  clickLoc(p, 2409, 3138, 3212);
  assert.match(dialogueTexts(p), /Don't go choppin' down me/);
});

test('leprechaun tree still brings Shamus out after the quest (RSProx 3175)', (t) => {
  const { p, messages } = actor(t, { x: 3139, y: 3212 }, 6);
  assert.equal(clickLoc(p, 2409, 3138, 3212).handled, true);
  assert.ok(!messages.includes('It looks like an ordinary tree.'));
});

test('Dramen tree before Shamus has the Wiki ominous-aura line', (t) => {
  const { p, messages } = actor(t, { x: 2860, y: 9733 }, 1);
  clickLoc(p, 1292, 2860, 9734);
  assert.deepEqual(messages, ['The tree seems to have an ominous aura to it. You do not feel like chopping it down.']);
});

test('Tree spirit shouts overhead instead of a game message', (t) => {
  const { p, messages } = actor(t, { x: 2860, y: 9733 }, 2);
  clickLoc(p, 1292, 2860, 9734);
  assert.deepEqual(messages, []);
});

test('carving: capture line, no animation, stage 5', (t) => {
  const { p, messages } = actor(t, { x: 3200, y: 3200 }, 4);
  p.getInventory().adds(core.ItemIdentifiers.KNIFE, 1); p.getInventory().adds(core.ItemIdentifiers.DRAMEN_BRANCH, 1);
  const anim = t.mock.method(p, 'performAnimation');
  const event = { player: p, usedItem: new core.Item(core.ItemIdentifiers.KNIFE, 1), usedItemId: core.ItemIdentifiers.KNIFE, usedItemSlot: 1, usedWithItem: new core.Item(core.ItemIdentifiers.DRAMEN_BRANCH, 1), usedWithItemId: core.ItemIdentifiers.DRAMEN_BRANCH, usedWithItemSlot: 2, handled: false };
  PluginManager.emitItemOnItem(event);
  assert.equal(event.handled, true);
  assert.deepEqual(messages, ['You carve the branch into a staff.']);
  assert.equal(anim.mock.callCount(), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.DRAMEN_STAFF), 1);
  assert.equal(quest.getStage(p), 5);
});

const shamusNpcs = () => [...core.World.getNpcs()].filter((n) => n && n.isRegistered?.() && n.getId?.() === 1162);

test('Shamus leaves 100 ticks after he appears; the "me house" line is chatang2 (RSProx 3175)', (t) => {
  const { p } = actor(t, { x: 3139, y: 3212 }, 6);
  const before = new Set(shamusNpcs());
  clickLoc(p, 2409, 3138, 3212);
  const spawned = shamusNpcs().filter((n) => !before.has(n));
  assert.equal(spawned.length, 1);
  clickLoc(p, 2409, 3138, 3212);
  const box = p.getDialogueManager().getCurrent();
  assert.match(JSON.stringify(box), /me house/);
  assert.equal(box.expression ?? box.getExpression?.(), 615);
  p.getDialogueManager().reset();
  for (let i = 0; i < 101; i++) core.World.process();
  assert.equal(spawned[0].isRegistered(), false, 'Shamus removed after his lifetime');
});

test('Shamus comes out before the quest starts (Wiki transcript)', (t) => {
  const { p, messages } = actor(t, { x: 3139, y: 3212 }, 0);
  const before = shamusNpcs().length;
  clickLoc(p, 2409, 3138, 3212);
  assert.equal(shamusNpcs().length, before + 1);
  assert.deepEqual(messages, []);
});

test('leprechaun tree without an axe has the recorded line (RSProx 3174)', (t) => {
  const { p, messages } = actor(t, { x: 3139, y: 3212 }, 1);
  p.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_AXE, 1);
  clickLoc(p, 2409, 3138, 3212);
  assert.deepEqual(messages, ['You do not have an axe which you have the level to use.']);
});

test('Dramen chop at stage 3: one branch, game-message line, no swing line, then stops', (t) => {
  core.RegionManager.loadMapFiles(2860, 9734);
  const { p, messages } = actor(t, { x: 2860, y: 9733 }, 3);
  const spam = [];
  t.mock.method(p.getPacketSender(), 'sendTypedMessage', (type, text) => { spam.push(String(text)); });
  clickLoc(p, 1292, 2860, 9734);
  for (let i = 0; i < 80; i++) core.World.process();
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.DRAMEN_BRANCH), 1);
  assert.deepEqual(messages.filter((m) => /branch/.test(m)), ['You cut a branch from the Dramen tree.']);
  assert.ok(!spam.some((m) => /swing your axe|branch/.test(m)), JSON.stringify(spam));
  assert.equal(quest.getStage(p), 4);
});
