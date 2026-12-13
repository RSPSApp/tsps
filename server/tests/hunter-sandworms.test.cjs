// Run after yarn build: node --test tests/hunter-sandworms.test.cjs
// Wiki (Sandworm castings): Dig with spade and bucket, 15 Hunter; a bucket of sandworms (10 XP) about 59% of the time, else sand.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { H } = require('../plugins/skills/hunter/Context.Hunter');
const Sandworms = require('../plugins/skills/hunter/Sandworms.Hunter');
let core, I, events = [], index = 8970;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  H.core = core;
  H.api = { emitCustomEvent: (name, e) => events.push([name, e]) };
});
function digger(level, tools = [I.SPADE, I.BUCKET]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername('sandw' + p.getIndex()); p.setRegistered(true);
  p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, level).setMaxLevel(core.Skill.HUNTER, level);
  for (const id of tools) p.getInventory().adds(id, 1);
  return p;
}
function dig(p, roll) {
  const random = Math.random; events = [];
  try { Math.random = () => roll; Sandworms.dig({ player: p }); } finally { Math.random = random; }
}
test('a good roll fills the bucket with sandworms and gives 10 Hunter XP', () => {
  const p = digger(15, [I.COINS, I.SPADE, I.BUCKET]);
  p.getInventory().setItem(0, new core.Item(-1, 0));
  const slot = p.getInventory().getSlotForItemId(I.BUCKET), before = p.getSkillManager().getExperience(core.Skill.HUNTER);
  dig(p, 0);
  assert.equal(p.getInventory().getItems()[slot].getId(), I.BUCKET_OF_SANDWORMS, 'filled in the bucket\'s own slot');
  assert.equal(p.getSkillManager().getExperience(core.Skill.HUNTER) - before, 10, '10 Hunter XP');
  assert.equal(p.getInventory().getAmount(I.BUCKET_OF_SANDWORMS), 1);
  assert.equal(p.getInventory().getAmount(I.BUCKET), 0);
  assert.equal(events.find(([n]) => n === 'hunter:success')[1].method, 'sandworms');
});
test('a bad roll gives sand and no capture', () => {
  const p = digger(15);
  dig(p, 0.99);
  assert.equal(p.getInventory().getAmount(I.BUCKET_OF_SAND), 1);
  assert.equal(events.some(([n]) => n === 'hunter:success'), false);
});
test('15 Hunter, a spade and a bucket are needed', () => {
  const boosted = digger(14);
  boosted.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 25);
  for (const p of [digger(14), boosted, digger(15, [I.BUCKET]), digger(15, [I.SPADE])]) {
    dig(p, 0);
    assert.equal(p.getInventory().getAmount(I.BUCKET_OF_SANDWORMS) + p.getInventory().getAmount(I.BUCKET_OF_SAND), 0);
  }
});
